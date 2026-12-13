/**
 * Clock interface for time operations (Ruling R7)
 * Used by scheduler and other time-dependent code
 */

import type { Settings } from '../../../shared/src/types.ts';

const zoneValidity = new Map<string, boolean>();
const warnedZones = new Set<string>();

function isValidTimeZone(zone: string | null | undefined): zone is string {
  if (!zone) return false;
  let valid = zoneValidity.get(zone);
  if (valid === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      valid = true;
    } catch {
      valid = false;
    }
    zoneValidity.set(zone, valid);
  }
  return valid;
}

function warnOnce(zone: string, message: string): void {
  if (warnedZones.has(zone)) return;
  warnedZones.add(zone);
  console.warn(message);
}

/**
 * The server zone: `configured` (TZ) when it is a valid IANA name, else the
 * system zone, else UTC. Values such as `:/etc/localtime` or POSIX rules
 * (`CET-1CEST`) are not IANA names and are replaced, with one warning each.
 */
export function serverTimeZone(configured: string | null): string {
  if (isValidTimeZone(configured)) return configured;
  const system = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const fallback = isValidTimeZone(system) ? system : 'UTC';
  if (configured) {
    warnOnce(configured, `TZ "${configured}" is not an IANA time zone name; using ${fallback}.`);
  }
  return fallback;
}

/**
 * The zone for wall-clock maths: the user's display setting, else the
 * server zone. Invalid names fall through to the next valid zone.
 */
export function effectiveTimeZone(settings: Settings, serverZone: string): string {
  const zone = settings.display.timeZone;
  if (isValidTimeZone(zone)) return zone;
  if (zone) {
    warnOnce(zone, `Settings time zone "${zone}" is not an IANA time zone name; using the server zone.`);
  }
  return serverTimeZone(serverZone);
}

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

export function fakeClock(start: number): Clock & { advance(ms: number): void; set(ms: number): void } {
  let currentTime = start;
  let nextHandle = 1;
  const timers = new Map<number, { fn: () => void; dueAt: number }>();

  function runDueTimers(): void {
    const due: Array<{ handle: number; fn: () => void }> = [];

    for (const [handle, timer] of timers.entries()) {
      if (timer.dueAt <= currentTime) {
        due.push({ handle, fn: timer.fn });
      }
    }

    // Sort by due time (oldest first)
    due.sort((a, b) => {
      const aTimer = timers.get(a.handle);
      const bTimer = timers.get(b.handle);
      if (!aTimer || !bTimer) return 0;
      return aTimer.dueAt - bTimer.dueAt;
    });

    // Run and remove
    for (const { handle, fn } of due) {
      timers.delete(handle);
      fn();
    }
  }

  return {
    now: () => currentTime,

    setTimeout: (fn, ms) => {
      const handle = nextHandle++;
      timers.set(handle, { fn, dueAt: currentTime + ms });
      return handle;
    },

    clearTimeout: (h) => {
      timers.delete(h as number);
    },

    advance: (ms) => {
      currentTime += ms;
      runDueTimers();
    },

    set: (ms) => {
      currentTime = ms;
      runDueTimers();
    },
  };
}
