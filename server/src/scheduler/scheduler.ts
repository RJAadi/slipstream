/**
 * Scheduler: fires alarms and at-ETA notifications, re-notifies unacknowledged
 * alarms, wakes holds and archives landed tasks.
 *
 * Every trigger is derived from the current rows and deduplicated by a
 * notification `dedupe_key`, so a run is idempotent and the first run after a
 * restart catches up on anything missed while the server was down: each missed
 * trigger fires once, marked late, with no burst of repeats.
 */

import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Alarm, Board, Id, Notification, RunReport, Settings, Task } from '../../../shared/src/types.ts';
import { tx } from '../db/db.ts';
import { effective, alarmFireAt } from '../../../shared/src/attention.ts';
import { formatClock } from '../../../shared/src/time.ts';
import * as tasksRepo from '../repo/tasks.ts';
import * as alarmsRepo from '../repo/alarms.ts';
import * as boardsRepo from '../repo/boards.ts';
import * as notificationsRepo from '../repo/notifications.ts';
import * as settingsRepo from '../repo/settings.ts';
import type { Dispatcher } from '../notify/dispatcher.ts';
import { effectiveTimeZone, type Clock } from './clock.ts';

export interface SchedulerDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
  dispatcher: Dispatcher;
  /** Server time zone, used when settings.display.timeZone is unset. */
  tz: string;
}

export interface Scheduler {
  /** Runs the catch-up immediately; resolves once it has finished. */
  start(): Promise<void>;
  /** Stops timers; resolves once any in-flight run has finished. */
  stop(): Promise<void>;
  /** Re-evaluates soon, after a mutation that may change what is due. */
  poke(): void;
  runDue(now: number): Promise<RunReport>;
}

export const TICK_MS = 15_000;
export const LATE_AFTER_MS = 60_000;
export const LATE_PREFIX = 'Missed while offline: ';

const ALARM_LEVEL = 2;
const ETA_LEVEL = 3;

interface RunContext {
  now: number;
  iso: string;
  settings: Settings;
  tz: string;
  boards: Map<Id, Board>;
  outbox: Array<{ notification: Notification; task: Task }>;
}

const isLanded = (task: Task) => task.status === 'landed' || task.landedAt !== null;
const isHolding = (task: Task, now: number) =>
  task.holdUntil !== null && Date.parse(task.holdUntil) > now;

/**
 * A trigger is late when it was due more than a minute before this run.
 * It can't have been due before the rows last changed or a hold ended, so a
 * past ETA typed in just now, or an alarm deferred by a hold, is not late.
 */
function isLate(now: number, fireAt: number, task: Task, alarm?: Alarm): boolean {
  const dueSince = Math.max(
    fireAt,
    Date.parse(task.updatedAt),
    alarm ? Date.parse(alarm.updatedAt) : -Infinity,
    task.holdUntil ? Date.parse(task.holdUntil) : -Infinity
  );
  return now - dueSince > LATE_AFTER_MS;
}

/** The alarm's own repeat interval, else the global one; null when off. */
function repeatInterval(settings: Settings, alarm: Alarm): number | null {
  const interval = alarm.repeatEveryMs ?? settings.attention.alarmRepeatMs;
  return interval && interval > 0 ? interval : null;
}

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const { db, bus, clock, dispatcher } = deps;

  // ---- One run ----------------------------------------------------------

  function context(now: number): RunContext {
    const settings = settingsRepo.get(db);
    return {
      now,
      iso: new Date(now).toISOString(),
      settings,
      tz: effectiveTimeZone(settings, deps.tz),
      boards: new Map(boardsRepo.list(db).map((b) => [b.id, b])),
      outbox: [],
    };
  }

  /** Board-scope tasks: not archived and not trashed. */
  function activeTasks(): Map<Id, Task> {
    return new Map(tasksRepo.list(db, { scope: 'board' }).map((t) => [t.id, t]));
  }

  const hhmm = (ctx: RunContext, ms: number) =>
    formatClock(ms, { tz: ctx.tz, hour12: ctx.settings.display.clock.hour12 });

  const alarmMessage = (ctx: RunContext, task: Task) =>
    task.eta ? `${task.title} — ETA ${hhmm(ctx, Date.parse(task.eta))}` : `${task.title} — alarm`;

  const etaMessage = (ctx: RunContext, task: Task) =>
    `${task.title} is overdue (ETA ${hhmm(ctx, Date.parse(task.eta!))})`;

  const withLate = (message: string, late: boolean) => (late ? LATE_PREFIX + message : message);

  /** Step 1: alarms whose fire time has come; sets alarm.firedAt. */
  function fireAlarms(ctx: RunContext): number {
    const tasks = activeTasks();
    let fired = 0;

    for (const alarm of alarmsRepo.list(db)) {
      if (alarm.firedAt) continue;
      const task = tasks.get(alarm.taskId);
      if (!task || isLanded(task) || isHolding(task, ctx.now)) continue;
      const fireAt = alarmFireAt(alarm, task);
      if (fireAt === null || fireAt > ctx.now) continue;

      const late = isLate(ctx.now, fireAt, task, alarm);
      const { notification, updated } = tx(db, () => ({
        notification: notificationsRepo.insertDeduped(
          db,
          {
            taskId: task.id,
            alarmId: alarm.id,
            level: ALARM_LEVEL,
            message: withLate(alarmMessage(ctx, task), late),
            late,
            dedupeKey: `alarm:${alarm.id}:${fireAt}`,
          },
          ctx.iso
        ),
        updated: alarmsRepo.update(db, alarm.id, { firedAt: ctx.iso }, alarm.version, ctx.iso),
      }));

      bus.emit({ type: 'upsert', entity: 'alarm', data: updated });
      if (notification) {
        ctx.outbox.push({ notification, task });
        fired++;
      }
    }
    return fired;
  }

  /** Step 2: the automatic notification when a task becomes overdue. */
  function fireEtaNotifications(ctx: RunContext): number {
    let fired = 0;

    for (const task of activeTasks().values()) {
      if (!task.eta || isLanded(task) || isHolding(task, ctx.now)) continue;
      const board = ctx.boards.get(task.boardId);
      if (!board || !effective(task, board, ctx.settings).notifyAtEta) continue;

      const etaMs = Date.parse(task.eta);
      if (etaMs > ctx.now) continue;
      // Older than the notification retention: its row may have been cleaned up,
      // and re-firing it would announce a stale overdue as new.
      if (ctx.now - etaMs > ctx.settings.cleanup.notificationRetentionMs) continue;

      const dedupeKey = `eta:${task.id}:${etaMs}`;
      if (notificationsRepo.hasDedupeKey(db, dedupeKey)) continue;

      const late = isLate(ctx.now, etaMs, task);
      const notification = tx(db, () =>
        notificationsRepo.insertDeduped(
          db,
          {
            taskId: task.id,
            level: ETA_LEVEL,
            message: withLate(etaMessage(ctx, task), late),
            late,
            dedupeKey,
          },
          ctx.iso
        )
      );
      if (notification) {
        ctx.outbox.push({ notification, task });
        fired++;
      }
    }
    return fired;
  }

  /**
   * Step 3: repeat an unacknowledged alarm every interval after it fired.
   * Only the current repeat is sent, so downtime yields one, not a burst.
   * The key carries the firing instant, so a re-armed alarm repeats afresh.
   */
  function reNotifyAlarms(ctx: RunContext): number {
    const tasks = activeTasks();
    let reNotified = 0;

    for (const alarm of alarmsRepo.list(db)) {
      if (!alarm.firedAt || alarm.acknowledgedAt) continue;
      const interval = repeatInterval(ctx.settings, alarm);
      if (interval === null) continue;
      const task = tasks.get(alarm.taskId);
      if (!task || isLanded(task) || isHolding(task, ctx.now)) continue;

      const firedMs = Date.parse(alarm.firedAt);
      const n = Math.floor((ctx.now - firedMs) / interval);
      if (n < 1) continue;

      const dedupeKey = `alarm-repeat:${alarm.id}:${firedMs}:${n}`;
      if (notificationsRepo.hasDedupeKey(db, dedupeKey)) continue;

      const notification = tx(db, () =>
        notificationsRepo.insertDeduped(
          db,
          {
            taskId: task.id,
            alarmId: alarm.id,
            level: ALARM_LEVEL,
            message: alarmMessage(ctx, task),
            late: false,
            dedupeKey,
          },
          ctx.iso
        )
      );
      if (notification) {
        ctx.outbox.push({ notification, task });
        reNotified++;
      }
    }
    return reNotified;
  }

  /** Step 4: holds that have ended; clears holdUntil and resets ackLevel. */
  function wakeHolds(ctx: RunContext): number {
    let woke = 0;
    for (const task of activeTasks().values()) {
      if (!task.holdUntil || Date.parse(task.holdUntil) > ctx.now) continue;
      const updated = tx(db, () =>
        tasksRepo.update(db, task.id, { holdUntil: null, ackLevel: 0 }, task.version, ctx.iso)
      );
      bus.emit({ type: 'upsert', entity: 'task', data: updated });
      woke++;
    }
    return woke;
  }

  /** Step 5: landed tasks past their linger move to the archive. */
  function archiveLanded(ctx: RunContext): number {
    let archived = 0;
    for (const task of activeTasks().values()) {
      if (!task.landedAt) continue;
      const board = ctx.boards.get(task.boardId);
      if (!board) continue;
      const lingerEnds = Date.parse(task.landedAt) + effective(task, board, ctx.settings).landedLingerMs;
      if (lingerEnds > ctx.now) continue;

      const updated = tx(db, () =>
        tasksRepo.update(db, task.id, { archivedAt: ctx.iso }, task.version, ctx.iso)
      );
      bus.emit({ type: 'upsert', entity: 'task', data: updated });
      archived++;
    }
    return archived;
  }

  async function deliverAll(ctx: RunContext): Promise<void> {
    await Promise.all(
      ctx.outbox.map(({ notification, task }) =>
        dispatcher.deliver(notification, task).catch((error) => {
          console.error('Notification delivery failed:', error);
        })
      )
    );
  }

  async function runDue(now: number): Promise<RunReport> {
    const ctx = context(now);
    const report: RunReport = {
      fired: 0,
      reNotified: 0,
      woke: 0,
      archived: 0,
      cleanedUp: false,
      backedUp: false,
    };

    // Alarms and ETAs come before wakeHolds so a hold that ends in this run
    // still informs their late flag.
    report.fired += fireAlarms(ctx);
    report.fired += fireEtaNotifications(ctx);
    report.reNotified = reNotifyAlarms(ctx);
    report.woke = wakeHolds(ctx);
    report.archived = archiveLanded(ctx);

    await deliverAll(ctx);
    return report;
  }

  // ---- Next due instant ---------------------------------------------------

  /** The earliest future instant at which runDue would do something. */
  function nextDueAt(now: number): number | null {
    const settings = settingsRepo.get(db);
    const boards = new Map(boardsRepo.list(db).map((b) => [b.id, b]));
    const tasks = activeTasks();
    let next = Infinity;
    const consider = (ms: number | null) => {
      if (ms !== null && ms > now && ms < next) next = ms;
    };

    for (const task of tasks.values()) {
      const board = boards.get(task.boardId);
      if (isHolding(task, now)) {
        consider(Date.parse(task.holdUntil!)); // everything else waits for the wake
      } else if (task.landedAt) {
        if (board) consider(Date.parse(task.landedAt) + effective(task, board, settings).landedLingerMs);
      } else if (task.eta && board && effective(task, board, settings).notifyAtEta) {
        consider(Date.parse(task.eta));
      }
    }

    for (const alarm of alarmsRepo.list(db)) {
      const task = tasks.get(alarm.taskId);
      if (!task || isLanded(task) || isHolding(task, now)) continue;
      if (!alarm.firedAt) {
        consider(alarmFireAt(alarm, task));
      } else if (!alarm.acknowledgedAt) {
        const interval = repeatInterval(settings, alarm);
        if (interval !== null) {
          const firedMs = Date.parse(alarm.firedAt);
          consider(firedMs + (Math.floor((now - firedMs) / interval) + 1) * interval);
        }
      }
    }

    return next === Infinity ? null : next;
  }

  // ---- Loop ---------------------------------------------------------------

  let stopped = true;
  let timer: unknown = null;
  let running: Promise<void> | null = null;
  let rerun = false;

  function arm(delayMs: number): void {
    if (stopped) return;
    if (timer !== null) clock.clearTimeout(timer);
    timer = clock.setTimeout(() => {
      timer = null;
      void tick();
    }, delayMs);
  }

  function scheduleNext(): void {
    if (stopped) return;
    const now = clock.now();
    let next: number | null = null;
    try {
      next = nextDueAt(now);
    } catch (error) {
      console.error('Scheduler could not compute the next due time:', error);
    }
    arm(next === null ? TICK_MS : Math.min(TICK_MS, Math.max(0, next - now)));
  }

  function tick(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (running) {
      rerun = true;
      return running;
    }
    running = (async () => {
      do {
        rerun = false;
        try {
          await runDue(clock.now());
        } catch (error) {
          console.error('Scheduler run failed:', error);
        }
      } while (rerun && !stopped);
      running = null;
      scheduleNext();
    })();
    return running;
  }

  return {
    start() {
      if (!stopped) return running ?? Promise.resolve();
      stopped = false;
      return tick();
    },

    async stop() {
      stopped = true;
      if (timer !== null) {
        clock.clearTimeout(timer);
        timer = null;
      }
      await running;
    },

    poke() {
      if (stopped) return;
      if (running) {
        rerun = true;
        return;
      }
      arm(0);
    },

    runDue,
  };
}
