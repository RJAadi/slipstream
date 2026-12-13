/**
 * Quiet hours as the server applies them to a notification event's `quiet`
 * flag: inside the daily window, unless the task is Urgent and quiet hours let
 * Urgent through. Notifications a reload brings carry no flag, so the tab
 * works it out the same way, on the effective time zone's clock.
 */

import type { Priority, Settings } from '@slipstream/shared';
import { wallClock } from '../lib/zoned.ts';

const URGENT: Priority = 3;

function minutesOfDay(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * Whether a notification of a task with `priority` (null: no task) is quiet at
 * `now` in `tz`. The window includes its start and excludes its end; a start
 * later than the end crosses midnight; equal ones are an empty window.
 */
export function isQuiet(now: number, priority: Priority | null, quietHours: Settings['quietHours'], tz: string): boolean {
  if (!quietHours.enabled) return false;
  if (quietHours.allowUrgent && priority === URGENT) return false;
  const start = minutesOfDay(quietHours.start);
  const end = minutesOfDay(quietHours.end);
  if (start === null || end === null || start === end) return false;
  const minute = minutesOfDay(wallClock(now, tz).time)!;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}
