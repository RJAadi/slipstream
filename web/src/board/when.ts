/**
 * Time labels for boards and strips.
 */

import type { Settings, Task } from '@slipstream/shared';
import { formatClock } from '@slipstream/shared';

export interface ClockOpts {
  tz: string;
  hour12: boolean;
}

/** The browser's own time zone. */
export function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** How times show: the display zone from settings, else the browser's, and the 12/24 h choice. */
export function clockOpts(settings: Settings): ClockOpts {
  return { tz: settings.display.timeZone ?? browserZone(), hour12: settings.display.clock.hour12 };
}

const dayKeyFormats = new Map<string, Intl.DateTimeFormat>();
const weekdayFormats = new Map<string, Intl.DateTimeFormat>();

function dayKey(epochMs: number, tz: string): string {
  let f = dayKeyFormats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    dayKeyFormats.set(tz, f);
  }
  return f.format(epochMs);
}

function weekday(epochMs: number, tz: string): string {
  let f = weekdayFormats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short' });
    weekdayFormats.set(tz, f);
  }
  return f.format(epochMs);
}

/**
 * A compact time: today's times stay bare ("14:43"); any other day gets its
 * weekday ("Sun 10:00"). "Today" is decided in the effective time zone.
 */
export function whenShort(epochMs: number, now: number, opts: ClockOpts): string {
  const clock = formatClock(epochMs, opts);
  return dayKey(epochMs, opts.tz) === dayKey(now, opts.tz) ? clock : `${weekday(epochMs, opts.tz)} ${clock}`;
}

/** A coarse duration such as "45m", "1h 05m" or "1d 2h" (never negative). */
export function formatLinger(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export interface BoardSummary {
  /** Active tasks on the board (holding and landed ones excluded). */
  count: number;
  /** How far past its ETA the oldest overdue task is, or null when none is. */
  overdueMs: number | null;
  /** The next ETA when nothing is overdue, and whether it is inside its due-soon window. */
  next: { eta: number; dueSoon: boolean } | null;
}

/** How many tasks a board counts as its own ("5 tasks"): the active ones, not holding or landed. */
export function boardTaskCount(view: { active: Task[] }): number {
  return view.active.length;
}

/** The board subtitle facts: "5 tasks · overdue +12m" or "3 tasks · next Tue 20:00". */
export function boardSummary(
  active: Task[],
  now: number,
  dueSoonWindowMs: (task: Task) => number
): BoardSummary {
  let oldestOverdue: number | null = null;
  let next: { eta: number; task: Task } | null = null;

  for (const task of active) {
    if (!task.eta) continue;
    const eta = Date.parse(task.eta);
    if (eta < now) {
      if (oldestOverdue === null || eta < oldestOverdue) oldestOverdue = eta;
    } else if (!next || eta < next.eta) {
      next = { eta, task };
    }
  }

  return {
    count: boardTaskCount({ active }),
    overdueMs: oldestOverdue === null ? null : now - oldestOverdue,
    next:
      oldestOverdue !== null || !next
        ? null
        : { eta: next.eta, dueSoon: next.eta - now <= dueSoonWindowMs(next.task) },
  };
}
