/**
 * The wording of the notifications the scheduler sends, also used for the
 * notification the demo content starts with, so the two always match.
 */

import type { Task } from '../../../shared/src/types.ts';
import { formatClock } from '../../../shared/src/time.ts';

/** How to show a wall-clock time: the effective zone and the 12/24-hour setting. */
export interface ClockFormat {
  tz: string;
  hour12: boolean;
}

/** "<title> — ETA HH:MM" when an alarm fires; "<title> — alarm" without an ETA. */
export function alarmMessage(task: Pick<Task, 'title' | 'eta'>, clock: ClockFormat): string {
  return task.eta ? `${task.title} — ETA ${formatClock(Date.parse(task.eta), clock)}` : `${task.title} — alarm`;
}

/** "<title> is overdue (ETA HH:MM)" when the ETA passes. */
export function etaMessage(task: Pick<Task, 'title' | 'eta'>, clock: ClockFormat): string {
  return `${task.title} is overdue (ETA ${formatClock(Date.parse(task.eta!), clock)})`;
}
