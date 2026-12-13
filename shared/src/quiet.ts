/**
 * Quiet hours: a daily wall-clock window that mutes push channels. The server
 * sets a notification event's `quiet` flag with `notificationQuiet`; a tab
 * works the flag out the same way for notifications that come without one
 * (those a reload brings).
 */

import { TZDate } from '@date-fns/tz';
import type { Priority, Settings } from './types.ts';

const URGENT: Priority = 3;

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

/**
 * Whether a notification is quiet: inside the window, unless its task is
 * Urgent and quiet hours let Urgent through. `priority` is the task's (null or
 * undefined when there is no task).
 */
export function notificationQuiet(
  now: number,
  quietHours: Settings['quietHours'],
  tz: string,
  priority: Priority | null | undefined
): boolean {
  const urgentAllowed = quietHours.allowUrgent && priority === URGENT;
  return isQuiet(now, quietHours, tz) && !urgentAllowed;
}
