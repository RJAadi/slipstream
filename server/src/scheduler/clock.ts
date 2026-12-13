/**
 * Clock interface for time operations (Ruling R7)
 * Used by scheduler and other time-dependent code
 */

import type { Settings } from '../../../shared/src/types.ts';

/**
 * The zone for wall-clock maths: the user's display setting, else the
 * server zone. An unknown zone name in settings falls back to the server zone.
 */
export function effectiveTimeZone(settings: Settings, serverZone: string): string {
  const zone = settings.display.timeZone;
  if (!zone) return serverZone;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return serverZone;
  }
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
