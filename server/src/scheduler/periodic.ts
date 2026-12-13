/**
 * Wall-clock slots for the scheduler's periodic jobs (daily cleanup, scheduled
 * backups). A job is due when its last run is older than the latest slot, so
 * it runs once per period, a restart doesn't repeat it, and the first run
 * after downtime catches up once. A job that has never run is due.
 */

import { TZDate } from '@date-fns/tz';
import type { DatabaseSync } from '../db/db.ts';
import * as settingsRepo from '../repo/settings.ts';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * The latest `hhmm` in zone `tz` at or before `now`: today's, else the day
 * before; with `weekday` (0 = Sunday), the latest one on that weekday.
 * An invalid `hhmm` uses `fallback`.
 */
export function latestSlot(
  now: number,
  tz: string,
  hhmm: string,
  fallback: string,
  weekday: number | null = null
): number {
  const [, h, m] = (HHMM.exec(hhmm) ?? HHMM.exec(fallback)!).map(Number);
  const local = new TZDate(now, tz);
  const daysBack = weekday === null ? 0 : (local.getDay() - weekday + 7) % 7;
  const at = (back: number) =>
    new TZDate(local.getFullYear(), local.getMonth(), local.getDate() - back, h, m, 0, 0, tz).getTime();

  const slot = at(daysBack);
  return slot <= now ? slot : at(daysBack + (weekday === null ? 1 : 7));
}

/** Whether `job` hasn't run since `slot`. */
export function isDue(db: DatabaseSync, job: settingsRepo.Job, slot: number): boolean {
  const last = settingsRepo.getLastRun(db, job);
  return last === null || last < slot;
}

/**
 * Runs `fn` and records the run even when it throws: a failure is logged by
 * the step and retried at the next slot, not on every tick.
 */
export function runOnce(db: DatabaseSync, job: settingsRepo.Job, now: number, fn: () => void): void {
  try {
    fn();
  } finally {
    settingsRepo.putLastRun(db, job, now);
  }
}
