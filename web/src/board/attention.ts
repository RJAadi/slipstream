/**
 * A board's attention, as the tucked standby header and the board switcher
 * show it: the highest level among its active tasks (holding and landed ones
 * don't count), pulsing while any task at that level is above what was
 * acknowledged.
 */

import type { Level, Task } from '@slipstream/shared';

/** What each level adds to a board's accessible name. */
export const ATTENTION_WORDS = ['', 'something is due soon', 'something needs attention', 'something is overdue'] as const;

export function boardAttention(
  tasks: readonly Task[],
  attentionOf: (task: Task) => { level: Level; pulsing: boolean }
): { level: Level; pulsing: boolean } {
  let level: Level = 0;
  let pulsing = false;
  for (const task of tasks) {
    const att = attentionOf(task);
    if (att.level > level) {
      level = att.level;
      pulsing = att.pulsing;
    } else if (att.level === level && level > 0) {
      pulsing ||= att.pulsing;
    }
  }
  return { level, pulsing };
}
