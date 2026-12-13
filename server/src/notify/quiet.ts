/**
 * Quiet hours: a daily wall-clock window that mutes push channels.
 */

import { TZDate } from '@date-fns/tz';
import type { Settings } from '../../../shared/src/types.ts';

function minutesOfDay(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * True when `now` falls inside the quiet window in time zone `tz`.
 * The window includes `start` and excludes `end`; when `start` is later than
 * `end` it crosses midnight (22:00–07:00). An equal start and end is an empty
 * window.
 */
export function isQuiet(now: number, quietHours: Settings['quietHours'], tz: string): boolean {
  if (!quietHours.enabled) return false;

  const start = minutesOfDay(quietHours.start);
  const end = minutesOfDay(quietHours.end);
  if (start === null || end === null || start === end) return false;

  const local = new TZDate(now, tz);
  const minute = local.getHours() * 60 + local.getMinutes();

  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}
