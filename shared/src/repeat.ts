import { TZDate } from '@date-fns/tz';
import { addDays, addWeeks, addMonths, getDaysInMonth, getDay } from 'date-fns';
import type { ISO, RepeatRule } from './types.ts';

interface RepeatContext {
  prevEta: number | null;
  landedAt: number;
  tz: string;
}

export function nextOccurrence(rule: RepeatRule, ctx: RepeatContext): ISO {
  // Determine the anchor timestamp
  const anchorMs =
    rule.anchor === 'eta' && ctx.prevEta !== null ? ctx.prevEta : ctx.landedAt;

  // Convert anchor to TZDate in the target timezone
  let current = new TZDate(anchorMs, ctx.tz);

  // Step forward by the rule
  current = stepForward(current, rule, ctx.tz);

  // Keep stepping until result is after landedAt
  while (current.getTime() <= ctx.landedAt) {
    current = stepForward(current, rule, ctx.tz);
  }

  // Convert to UTC ISO string
  return new Date(current.getTime()).toISOString();
}

function stepForward(date: TZDate, rule: RepeatRule, tz: string): TZDate {
  let next: TZDate;

  if (rule.freq === 'day') {
    next = addDays(date, rule.interval);
  } else if (rule.freq === 'week') {
    if (rule.weekdays && rule.weekdays.length > 0) {
      // Find the next matching weekday
      next = findNextWeekday(date, rule.weekdays, rule.interval);
    } else {
      next = addWeeks(date, rule.interval);
    }
  } else if (rule.freq === 'month') {
    next = addMonths(date, rule.interval);

    // Handle monthDay
    if (rule.monthDay !== undefined) {
      const year = next.getFullYear();
      const month = next.getMonth();
      let targetDay: number;

      if (rule.monthDay === 'last') {
        targetDay = getDaysInMonth(new Date(year, month));
      } else {
        const daysInMonth = getDaysInMonth(new Date(year, month));
        targetDay = Math.min(rule.monthDay, daysInMonth);
      }

      next = new TZDate(year, month, targetDay, next.getHours(), next.getMinutes(), 0, 0, tz);
    }
  } else {
    throw new Error(`Unsupported frequency: ${rule.freq}`);
  }

  // Apply time override if specified
  if (rule.time) {
    const [hour, minute] = rule.time.split(':').map((s) => parseInt(s, 10));
    next = new TZDate(
      next.getFullYear(),
      next.getMonth(),
      next.getDate(),
      hour,
      minute,
      0,
      0,
      tz
    );
  }

  return next;
}

/** A weekday's place in a week that runs Monday (0) to Sunday (6). */
const mondayFirst = (day: number) => (day + 6) % 7;

/**
 * The next chosen weekday after `date`: later in the same week (Monday to
 * Sunday), else the first chosen day `interval` weeks on, so "every 2 weeks on
 * Monday and Thursday" skips the week between. Weeks count from the anchor's.
 */
function findNextWeekday(date: TZDate, weekdays: number[], interval: number): TZDate {
  const days = [...new Set(weekdays)].map(mondayFirst).sort((a, b) => a - b);
  const current = mondayFirst(getDay(date));

  const laterThisWeek = days.find((day) => day > current);
  if (laterThisWeek !== undefined) return addDays(date, laterThisWeek - current);

  // Back to this week's Monday, on by `interval` weeks, then to the first chosen day
  return addDays(date, -current + 7 * interval + days[0]);
}
