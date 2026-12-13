/**
 * Scheduler: fires alarms and at-ETA notifications, re-notifies unacknowledged
 * alarms, wakes holds, archives landed tasks, and runs the scheduled backup
 * and the daily cleanup (the steps live in steps.ts).
 *
 * Every trigger is derived from the current rows and deduplicated by a
 * notification `dedupe_key`, so a run is idempotent and the first run after a
 * restart catches up on anything missed while the server was down: each missed
 * trigger fires once, marked late, with no burst of repeats. The backup and
 * the cleanup record their last run, so each runs once per period, and once
 * on catching up.
 */

import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { RunReport } from '../../../shared/src/types.ts';
import type { Dispatcher } from '../notify/dispatcher.ts';
import type { Clock } from './clock.ts';
import {
  archiveLanded,
  createRunContext,
  dailyCleanup,
  fireAlarms,
  fireEtaNotifications,
  nextDueAt,
  reNotifyAlarms,
  scheduledBackup,
  wakeHolds,
  type RunContext,
  type Step,
} from './steps.ts';

export interface SchedulerDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
  dispatcher: Dispatcher;
  /** Server time zone, used when settings.display.timeZone is unset. */
  tz: string;
  /** Where scheduled backups go ($DATA_DIR/backups); without it they don't run. */
  backupDir?: string;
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

/**
 * Run order. Alarms and ETAs come before wakeHolds so a hold that ends in
 * this run still informs their late flag. The backup comes before the
 * cleanup, so it still holds what the cleanup removes.
 */
const STEPS: ReadonlyArray<{ name: string; run: Step }> = [
  { name: 'fireAlarms', run: fireAlarms },
  { name: 'fireEtaNotifications', run: fireEtaNotifications },
  { name: 'reNotifyAlarms', run: reNotifyAlarms },
  { name: 'wakeHolds', run: wakeHolds },
  { name: 'archiveLanded', run: archiveLanded },
  { name: 'scheduledBackup', run: scheduledBackup },
  { name: 'dailyCleanup', run: dailyCleanup },
];

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const { db, bus, clock, dispatcher, backupDir } = deps;

  async function deliverAll(ctx: RunContext): Promise<void> {
    await Promise.all(
      ctx.outbox.map(({ notification, task }) =>
        dispatcher.deliver(notification, task).catch((error) => {
          console.error('Notification delivery failed:', error);
        })
      )
    );
  }

  /**
   * One pass over all steps. A step that fails is logged and the next one
   * still runs; notifications already committed are always delivered, since
   * their dedupe keys mean no later run would send them.
   */
  async function runDue(now: number): Promise<RunReport> {
    const ctx = createRunContext(db, now, deps.tz);
    try {
      for (const step of STEPS) {
        try {
          step.run({ db, bus, backupDir }, ctx);
        } catch (error) {
          console.error(`Scheduler step ${step.name} failed:`, error);
        }
      }
    } finally {
      await deliverAll(ctx);
    }
    return ctx.report;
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
      next = nextDueAt(db, now);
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
