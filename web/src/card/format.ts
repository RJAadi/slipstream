/**
 * Words and figures the task card shows: days, durations, stopwatch time, alarms.
 */

import type { Alarm } from '@slipstream/shared';
import { formatClock } from '@slipstream/shared';
import type { ClockOpts } from '../board/when.ts';
import { fromWallClock, wallClock } from '../lib/zoned.ts';

const DAY = 86_400_000;
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** A short date such as "Mon 15 Dec". */
export function shortDate(epochMs: number, tz: string): string {
  let f = dateFormats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
    dateFormats.set(tz, f);
  }
  return f.format(epochMs).replace(',', '');
}

/** Whole days from `now`'s date to `epochMs`'s date, on the clock in `tz`. */
export function dayDiff(epochMs: number, now: number, tz: string): number {
  const a = fromWallClock(wallClock(epochMs, tz).date, '12:00', 'UTC')!;
  const b = fromWallClock(wallClock(now, tz).date, '12:00', 'UTC')!;
  return Math.round((a - b) / DAY);
}

/** "Today", "Yesterday", "Tomorrow", or a short date such as "Mon 15 Dec". */
export function dayWord(epochMs: number, now: number, tz: string): string {
  const d = dayDiff(epochMs, now, tz);
  if (d === 0) return 'Today';
  if (d === -1) return 'Yesterday';
  if (d === 1) return 'Tomorrow';
  return shortDate(epochMs, tz);
}

/** "Today 14:20", "Tomorrow 09:00", "Mon 15 Dec 09:00". */
export function dayAndTime(epochMs: number, now: number, clock: ClockOpts): string {
  return `${dayWord(epochMs, now, clock.tz)} ${formatClock(epochMs, clock)}`;
}

/** A duration in words: "45 min", "1 h", "1 h 30 min", "2 d 3 h". */
export function durationWords(ms: number): string {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}

/** Stopwatch time, "01:12:00". */
export function stopwatch(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** What an alarm is: "30 min before ETA", "At ETA", "At 14:20 Tomorrow". */
export function alarmWhat(alarm: Pick<Alarm, 'kind' | 'offsetMs' | 'at'>, now: number, clock: ClockOpts): string {
  if (alarm.kind === 'before_eta') {
    return alarm.offsetMs ? `${durationWords(alarm.offsetMs)} before ETA` : 'At ETA';
  }
  if (!alarm.at) return 'At a set time';
  const at = Date.parse(alarm.at);
  const day = dayWord(at, now, clock.tz);
  return `At ${formatClock(at, clock)}${day === 'Today' ? '' : ` ${day}`}`;
}

/**
 * A link as entered, made safe: http, https or mailto only. A bare domain
 * ("example.com/x") gets https://. Returns null when it cannot be a link.
 */
export function cleanLink(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[^\s/]+\.[^\s/]+/.test(s)) s = `https://${s}`;
  if (!/^(https?:\/\/|mailto:)/i.test(s)) return null;
  try {
    const url = new URL(s);
    if (url.protocol === 'mailto:') return url.pathname ? s : null;
    return url.host ? s : null;
  } catch {
    return null;
  }
}

/** A link split for display: the host in bold, the rest underneath. */
export function linkParts(href: string): { host: string; rest: string } {
  try {
    const url = new URL(href);
    if (url.protocol === 'mailto:') return { host: decodeURIComponent(url.pathname), rest: '' };
    const rest = `${url.pathname}${url.search}${url.hash}`.replace(/^\/$/, '');
    return { host: url.host, rest };
  } catch {
    return { host: href, rest: '' };
  }
}
