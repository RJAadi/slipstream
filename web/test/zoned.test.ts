import { describe, expect, it } from 'vitest';
import { fromWallClock, wallClock } from '../src/lib/zoned.ts';

describe('zoned wall-clock time', () => {
  it('reads the wall clock in a time zone', () => {
    // 2026-12-13 13:32 UTC is 14:32 in Amsterdam (CET, +1)
    expect(wallClock(Date.UTC(2026, 11, 13, 13, 32), 'Europe/Amsterdam')).toEqual({
      date: '2026-12-13',
      time: '14:32',
      weekday: 0,
    });
    expect(wallClock(Date.UTC(2026, 11, 13, 23, 30), 'Asia/Tokyo').date).toBe('2026-12-14');
  });

  it('turns a wall-clock date and time back into an instant', () => {
    expect(fromWallClock('2026-12-13', '14:32', 'Europe/Amsterdam')).toBe(Date.UTC(2026, 11, 13, 13, 32));
    // Summer time (CEST, +2)
    expect(fromWallClock('2026-07-01', '09:00', 'Europe/Amsterdam')).toBe(Date.UTC(2026, 6, 1, 7, 0));
    expect(fromWallClock('2026-12-14', '08:30', 'Asia/Tokyo')).toBe(Date.UTC(2026, 11, 13, 23, 30));
    expect(fromWallClock('2026-12-13', '09:00', 'UTC')).toBe(Date.UTC(2026, 11, 13, 9, 0));
  });

  it('round-trips across a DST change', () => {
    const tz = 'Europe/Amsterdam';
    for (const iso of ['2026-03-29T00:30:00Z', '2026-03-29T01:30:00Z', '2026-10-24T23:30:00Z', '2026-10-25T02:30:00Z']) {
      const at = Date.parse(iso);
      const w = wallClock(at, tz);
      expect(fromWallClock(w.date, w.time, tz)).toBe(at);
    }
  });

  it('rejects malformed input', () => {
    expect(fromWallClock('', '09:00', 'UTC')).toBeNull();
    expect(fromWallClock('2026-13-01', '09:00', 'UTC')).toBeNull();
    expect(fromWallClock('2026-12-01', '25:00', 'UTC')).toBeNull();
  });
});
