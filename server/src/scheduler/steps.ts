/**
 * The scheduler's steps. Each one derives its triggers from the current rows,
 * writes each trigger in its own transaction, emits after commit, and queues
 * new notifications in `ctx.outbox` for delivery after all steps have run.
 *
 * A trigger that throws (a malformed row, a storage error) is logged and
 * skipped, so it can't block the other rows of its step.
 *
 * The periodic steps (scheduled backup, daily cleanup) are the exception: each
 * runs once per period at a wall-clock time, as a whole (see periodic.ts).
 */

import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Alarm, Board, Id, Notification, RunReport, Settings, Task } from '../../../shared/src/types.ts';
import { tx } from '../db/db.ts';
import { effective, alarmFireAt } from '../../../shared/src/attention.ts';
import { alarmMessage, etaMessage, type ClockFormat } from '../notify/messages.ts';
import * as tasksRepo from '../repo/tasks.ts';
import * as alarmsRepo from '../repo/alarms.ts';
import * as boardsRepo from '../repo/boards.ts';
import * as notificationsRepo from '../repo/notifications.ts';
import * as settingsRepo from '../repo/settings.ts';
import { DEFAULT_SETTINGS } from '../../../shared/src/defaults.ts';
import { exportAll, pruneBackups, writeBackup } from '../backup/backup.ts';
import { runCleanup } from '../backup/cleanup.ts';
import { effectiveTimeZone } from './clock.ts';
import { isDue, latestSlot, runOnce } from './periodic.ts';

export const LATE_AFTER_MS = 60_000;
export const LATE_PREFIX = 'Missed while offline: ';

const ALARM_LEVEL = 2;
const ETA_LEVEL = 3;

export interface StepEnv {
  db: DatabaseSync;
  bus: EventBus;
  /** Where scheduled backups go; without it they don't run. */
  backupDir?: string;
}

export interface RunContext {
  now: number;
  iso: string;
  settings: Settings;
  tz: string;
  boards: Map<Id, Board>;
  /** When the ETA notification rules last changed, or null (settingsRepo.getEtaRulesChangedAt). */
  etaRulesChangedAt: number | null;
  report: RunReport;
  outbox: Array<{ notification: Notification; task: Task }>;
}

export type Step = (env: StepEnv, ctx: RunContext) => void;

export function createRunContext(db: DatabaseSync, now: number, serverZone: string): RunContext {
  const settings = settingsRepo.get(db);
  return {
    now,
    iso: new Date(now).toISOString(),
    settings,
    tz: effectiveTimeZone(settings, serverZone),
    boards: new Map(boardsRepo.list(db).map((b) => [b.id, b])),
    etaRulesChangedAt: settingsRepo.getEtaRulesChangedAt(db),
    report: { fired: 0, reNotified: 0, woke: 0, archived: 0, cleanedUp: false, backedUp: false },
    outbox: [],
  };
}

// ---- Shared rules ---------------------------------------------------------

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

/** Board-scope tasks: not archived and not trashed. */
function activeTasks(db: DatabaseSync): Map<Id, Task> {
  return new Map(tasksRepo.list(db, { scope: 'board' }).map((t) => [t.id, t]));
}

const clockOf = (ctx: RunContext): ClockFormat => ({ tz: ctx.tz, hour12: ctx.settings.display.clock.hour12 });

const withLate = (message: string, late: boolean) => (late ? LATE_PREFIX + message : message);

/** Runs one trigger; returns whether it acted. A failure skips only this row. */
function trigger(step: string, rowId: Id, fn: () => boolean): boolean {
  try {
    return fn();
  } catch (error) {
    console.error(`Scheduler ${step}: skipped ${rowId}:`, error);
    return false;
  }
}

// ---- Steps ----------------------------------------------------------------

/** Step 1: alarms whose fire time has come; sets alarm.firedAt. */
export const fireAlarms: Step = ({ db, bus }, ctx) => {
  const tasks = activeTasks(db);

  for (const alarm of alarmsRepo.list(db)) {
    const acted = trigger('fireAlarms', alarm.id, () => {
      if (alarm.firedAt) return false;
      const task = tasks.get(alarm.taskId);
      if (!task || isLanded(task) || isHolding(task, ctx.now)) return false;
      const fireAt = alarmFireAt(alarm, task);
      // Not yet, or never: a time that doesn't parse (NaN) fails the comparison
      if (fireAt === null || !(fireAt <= ctx.now)) return false;

      const late = isLate(ctx.now, fireAt, task, alarm);
      const { notification, updated } = tx(db, () => ({
        notification: notificationsRepo.insertDeduped(
          db,
          {
            taskId: task.id,
            alarmId: alarm.id,
            level: ALARM_LEVEL,
            message: withLate(alarmMessage(task, clockOf(ctx)), late),
            late,
            dedupeKey: `alarm:${alarm.id}:${fireAt}`,
          },
          ctx.iso
        ),
        updated: alarmsRepo.update(db, alarm.id, { firedAt: ctx.iso }, alarm.version, ctx.iso),
      }));

      bus.emit({ type: 'upsert', entity: 'alarm', data: updated });
      if (!notification) return false;
      ctx.outbox.push({ notification, task });
      return true;
    });
    if (acted) ctx.report.fired++;
  }
};

/** Step 2: the automatic notification when a task becomes overdue. */
export const fireEtaNotifications: Step = ({ db }, ctx) => {
  for (const task of activeTasks(db).values()) {
    const acted = trigger('fireEtaNotifications', task.id, () => {
      if (!task.eta || isLanded(task) || isHolding(task, ctx.now)) return false;
      const board = ctx.boards.get(task.boardId);
      if (!board || !effective(task, board, ctx.settings).notifyAtEta) return false;

      const etaMs = Date.parse(task.eta);
      if (etaMs > ctx.now) return false;
      // Older than the notification retention: its row may have been cleaned up,
      // and re-firing it would announce a stale overdue as new.
      if (ctx.now - etaMs > ctx.settings.cleanup.notificationRetentionMs) return false;
      // Overdue before Notify at ETA or the retention last changed (or a restore):
      // turning the rule on or keeping notifications longer would otherwise announce
      // every such task at once. A hold that ends after the change still announces its
      // task, and so does a task added after it with an ETA already past.
      const dueSince = Math.max(
        etaMs,
        task.holdUntil ? Date.parse(task.holdUntil) : -Infinity,
        Date.parse(task.createdAt)
      );
      if (ctx.etaRulesChangedAt !== null && dueSince < ctx.etaRulesChangedAt) return false;

      const dedupeKey = `eta:${task.id}:${etaMs}`;
      if (notificationsRepo.hasDedupeKey(db, dedupeKey)) return false;

      const late = isLate(ctx.now, etaMs, task);
      const notification = tx(db, () =>
        notificationsRepo.insertDeduped(
          db,
          {
            taskId: task.id,
            level: ETA_LEVEL,
            message: withLate(etaMessage(task, clockOf(ctx)), late),
            late,
            dedupeKey,
          },
          ctx.iso
        )
      );
      if (!notification) return false;
      ctx.outbox.push({ notification, task });
      return true;
    });
    if (acted) ctx.report.fired++;
  }
};

/**
 * Step 3: repeat an unacknowledged alarm every interval after it fired.
 * Only the current repeat is sent, so downtime yields one, not a burst.
 * The key carries the firing instant and the interval, so a re-armed alarm or
 * a changed interval starts a fresh count instead of colliding with old keys.
 */
export const reNotifyAlarms: Step = ({ db }, ctx) => {
  const tasks = activeTasks(db);

  for (const alarm of alarmsRepo.list(db)) {
    const acted = trigger('reNotifyAlarms', alarm.id, () => {
      if (!alarm.firedAt || alarm.acknowledgedAt) return false;
      const interval = repeatInterval(ctx.settings, alarm);
      if (interval === null) return false;
      const task = tasks.get(alarm.taskId);
      if (!task || isLanded(task) || isHolding(task, ctx.now)) return false;

      const firedMs = Date.parse(alarm.firedAt);
      const n = Math.floor((ctx.now - firedMs) / interval);
      if (n < 1) return false;

      const dedupeKey = `alarm-repeat:${alarm.id}:${firedMs}:${interval}:${n}`;
      if (notificationsRepo.hasDedupeKey(db, dedupeKey)) return false;

      const notification = tx(db, () =>
        notificationsRepo.insertDeduped(
          db,
          {
            taskId: task.id,
            alarmId: alarm.id,
            level: ALARM_LEVEL,
            message: alarmMessage(task, clockOf(ctx)),
            late: false,
            dedupeKey,
          },
          ctx.iso
        )
      );
      if (!notification) return false;
      ctx.outbox.push({ notification, task });
      return true;
    });
    if (acted) ctx.report.reNotified++;
  }
};

/** Step 4: holds that have ended; clears holdUntil and resets ackLevel. */
export const wakeHolds: Step = ({ db, bus }, ctx) => {
  for (const task of activeTasks(db).values()) {
    const acted = trigger('wakeHolds', task.id, () => {
      if (!task.holdUntil || Date.parse(task.holdUntil) > ctx.now) return false;
      const updated = tx(db, () =>
        tasksRepo.update(db, task.id, { holdUntil: null, ackLevel: 0 }, task.version, ctx.iso)
      );
      bus.emit({ type: 'upsert', entity: 'task', data: updated });
      return true;
    });
    if (acted) ctx.report.woke++;
  }
};

/** Step 5: landed tasks past their linger move to the archive. */
export const archiveLanded: Step = ({ db, bus }, ctx) => {
  for (const task of activeTasks(db).values()) {
    const acted = trigger('archiveLanded', task.id, () => {
      if (!task.landedAt) return false;
      const board = ctx.boards.get(task.boardId);
      if (!board) return false;
      const lingerEnds = Date.parse(task.landedAt) + effective(task, board, ctx.settings).landedLingerMs;
      if (lingerEnds > ctx.now) return false;

      const updated = tx(db, () =>
        tasksRepo.update(db, task.id, { archivedAt: ctx.iso }, task.version, ctx.iso)
      );
      bus.emit({ type: 'upsert', entity: 'task', data: updated });
      return true;
    });
    if (acted) ctx.report.archived++;
  }
};

/**
 * Step 6: the scheduled backup, once a day or once a week (on the first day
 * of the week) at backup.at, then pruning to the newest `retention` backups.
 */
export const scheduledBackup: Step = ({ db, backupDir }, ctx) => {
  const { schedule, at, retention, includeSecrets } = ctx.settings.backup;
  if (schedule === 'off' || !backupDir) return;
  const weekday = schedule === 'weekly' ? ctx.settings.display.weekStart : null;
  const slot = latestSlot(ctx.now, ctx.tz, at, DEFAULT_SETTINGS.backup.at, weekday);
  if (!isDue(db, 'backup', slot)) return;

  runOnce(db, 'backup', ctx.now, () => {
    writeBackup(backupDir, exportAll(db, { includeSecrets, now: ctx.now }));
    pruneBackups(backupDir, retention);
    ctx.report.backedUp = true;
  });
};

/** Step 7: the daily cleanup at cleanup.dailyAt. */
export const dailyCleanup: Step = ({ db, bus }, ctx) => {
  const slot = latestSlot(ctx.now, ctx.tz, ctx.settings.cleanup.dailyAt, DEFAULT_SETTINGS.cleanup.dailyAt);
  if (!isDue(db, 'cleanup', slot)) return;

  runOnce(db, 'cleanup', ctx.now, () => {
    runCleanup(db, ctx.settings, ctx.now, { dryRun: false, bus });
    ctx.report.cleanedUp = true;
  });
};

// ---- Next due instant -----------------------------------------------------

/** The earliest future instant at which a step would do something. */
export function nextDueAt(db: DatabaseSync, now: number): number | null {
  const settings = settingsRepo.get(db);
  const boards = new Map(boardsRepo.list(db).map((b) => [b.id, b]));
  const tasks = activeTasks(db);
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
