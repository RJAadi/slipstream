import { describe, test, expect } from 'vitest';
import { nextOccurrence } from '../src/repeat.ts';
import type { RepeatRule } from '../src/types.ts';

describe('nextOccurrence', () => {
  test('keeps 09:00 across DST', () => {
    // Weekly, interval 1, anchor eta
    // prevEta: 2026-03-23T08:00Z (09:00 CET in Amsterdam)
    // Next week: 2026-03-30 09:00 CEST = 2026-03-30T07:00Z (DST starts)
    const rule: RepeatRule = {
      freq: 'week',
      interval: 1,
      anchor: 'eta',
    };

    const prevEta = Date.UTC(2026, 2, 23, 8, 0, 0); // 2026-03-23T08:00Z
    const landedAt = Date.UTC(2026, 2, 23, 9, 0, 0);

    const result = nextOccurrence(rule, {
      prevEta,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    expect(result).toBe('2026-03-30T07:00:00.000Z');
  });

  test('keeps 09:00 across fall-back DST', () => {
    // Daily, interval 1, anchor eta
    // prevEta: 2026-10-24T07:00Z (09:00 CEST in Amsterdam)
    // Next day: 2026-10-25 09:00 CET = 2026-10-25T08:00Z (DST ends)
    const rule: RepeatRule = {
      freq: 'day',
      interval: 1,
      anchor: 'eta',
    };

    const prevEta = Date.UTC(2026, 9, 24, 7, 0, 0); // 2026-10-24T07:00Z
    const landedAt = Date.UTC(2026, 9, 24, 7, 1, 0); // Just after prevEta

    const result = nextOccurrence(rule, {
      prevEta,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    expect(result).toBe('2026-10-25T08:00:00.000Z');
  });

  test('every weekday skips weekend', () => {
    // Weekly with weekdays [1, 2, 3, 4, 5] (Mon-Fri)
    // Starting from Friday 2026-12-19, next should be Monday 2026-12-22
    const rule: RepeatRule = {
      freq: 'week',
      interval: 1,
      weekdays: [1, 2, 3, 4, 5], // Mon-Fri
      anchor: 'eta',
    };

    const prevEta = Date.UTC(2026, 11, 18, 8, 0, 0); // Friday 2026-12-18 09:00 CET
    const landedAt = Date.UTC(2026, 11, 18, 9, 0, 0);

    const result = nextOccurrence(rule, {
      prevEta,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    // Next weekday is Monday 2026-12-21
    expect(result).toBe('2026-12-21T08:00:00.000Z');
  });

  test('monthly on 31 clamps to Feb 28', () => {
    // Monthly on day 31, starting from Jan 31
    // Next occurrence should be Feb 28 (2026 is not a leap year)
    const rule: RepeatRule = {
      freq: 'month',
      interval: 1,
      monthDay: 31,
      anchor: 'eta',
    };

    const prevEta = Date.UTC(2026, 0, 31, 8, 0, 0); // 2026-01-31 09:00 CET
    const landedAt = Date.UTC(2026, 0, 31, 9, 0, 0);

    const result = nextOccurrence(rule, {
      prevEta,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    // 2026-02-28 09:00 CET = 2026-02-28T08:00Z
    expect(result).toBe('2026-02-28T08:00:00.000Z');
  });

  test('last day of month', () => {
    // Monthly on 'last' day
    // Starting from Jan 31, next should be Feb 28
    const rule: RepeatRule = {
      freq: 'month',
      interval: 1,
      monthDay: 'last',
      anchor: 'eta',
    };

    const prevEta = Date.UTC(2026, 0, 31, 8, 0, 0); // 2026-01-31 09:00 CET
    const landedAt = Date.UTC(2026, 0, 31, 9, 0, 0);

    const result = nextOccurrence(rule, {
      prevEta,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    // 2026-02-28 09:00 CET = 2026-02-28T08:00Z
    expect(result).toBe('2026-02-28T08:00:00.000Z');
  });

  test('anchor landed', () => {
    // Daily from landedAt (no prevEta)
    // landedAt: 2026-12-13 10:00 CET
    // Next day: 2026-12-14 10:00 CET
    const rule: RepeatRule = {
      freq: 'day',
      interval: 1,
      anchor: 'landed',
    };

    const landedAt = Date.UTC(2026, 11, 13, 9, 0, 0); // 2026-12-13 10:00 CET

    const result = nextOccurrence(rule, {
      prevEta: null,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    // 2026-12-14 10:00 CET = 2026-12-14T09:00Z
    expect(result).toBe('2026-12-14T09:00:00.000Z');
  });

  test('result is after landedAt', () => {
    // Daily, but prevEta is 10 days ago
    // Should keep stepping until result is after landedAt
    const rule: RepeatRule = {
      freq: 'day',
      interval: 1,
      anchor: 'eta',
    };

    const prevEta = Date.UTC(2026, 11, 3, 8, 0, 0); // 2026-12-03 09:00 CET
    const landedAt = Date.UTC(2026, 11, 13, 9, 0, 0); // 2026-12-13 10:00 CET

    const result = nextOccurrence(rule, {
      prevEta,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    const resultMs = new Date(result).getTime();
    expect(resultMs).toBeGreaterThan(landedAt);
    // Should be 2026-12-14 09:00 CET = 2026-12-14T08:00Z
    expect(result).toBe('2026-12-14T08:00:00.000Z');
  });

  test('time override in repeat rule', () => {
    // Weekly with time override to 14:30
    const rule: RepeatRule = {
      freq: 'week',
      interval: 1,
      anchor: 'eta',
      time: '14:30',
    };

    const prevEta = Date.UTC(2026, 11, 13, 8, 0, 0); // 2026-12-13 09:00 CET
    const landedAt = Date.UTC(2026, 11, 13, 9, 0, 0);

    const result = nextOccurrence(rule, {
      prevEta,
      landedAt,
      tz: 'Europe/Amsterdam',
    });

    // 2026-12-20 14:30 CET = 2026-12-20T13:30Z
    expect(result).toBe('2026-12-20T13:30:00.000Z');
  });

  describe('weekly on chosen days, every n weeks', () => {
    const AMS = 'Europe/Amsterdam';
    // 09:00 in Amsterdam on a winter day, as UTC
    const nine = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 8, 0, 0);
    const next = (rule: RepeatRule, prevEta: number, landedAt = prevEta + 30 * 60_000) =>
      nextOccurrence(rule, { prevEta, landedAt, tz: AMS });
    const weekly = (interval: number, weekdays: number[]): RepeatRule => ({ freq: 'week', interval, weekdays, anchor: 'eta' });

    test('every 2 weeks on Monday skips a week', () => {
      // Mon 2026-12-14 → Mon 2026-12-28
      expect(next(weekly(2, [1]), nine(2026, 12, 14))).toBe('2026-12-28T08:00:00.000Z');
    });

    test('every 2 weeks on Mon and Thu: Thu that week, then Mon two weeks on', () => {
      const rule = weekly(2, [4, 1]);
      expect(next(rule, nine(2026, 12, 14))).toBe('2026-12-17T08:00:00.000Z');
      expect(next(rule, nine(2026, 12, 17))).toBe('2026-12-28T08:00:00.000Z');
    });

    test('every 3 weeks on Wednesday', () => {
      expect(next(weekly(3, [3]), nine(2026, 12, 16))).toBe('2027-01-06T08:00:00.000Z');
    });

    test('every 3 weeks on Tue and Fri: from Friday to the Tuesday three weeks on', () => {
      const rule = weekly(3, [2, 5]);
      expect(next(rule, Date.UTC(2026, 11, 15, 8))).toBe('2026-12-18T08:00:00.000Z');
      expect(next(rule, nine(2026, 12, 18))).toBe('2027-01-05T08:00:00.000Z');
    });

    test('every 2 weeks on Monday keeps 09:00 across the spring DST change', () => {
      // Mon 2026-03-23 09:00 CET → Mon 2026-04-06 09:00 CEST
      expect(next(weekly(2, [1]), Date.UTC(2026, 2, 23, 8, 0, 0))).toBe('2026-04-06T07:00:00.000Z');
    });

    test('counts from the anchor week when the anchor is on another day', () => {
      // Wed 2026-12-16: that week's Monday has passed, so the Monday two weeks on
      expect(next(weekly(2, [1]), nine(2026, 12, 16))).toBe('2026-12-28T08:00:00.000Z');
    });

    test('weeks run Monday to Sunday', () => {
      const rule = weekly(2, [0, 1]);
      // Mon 2026-12-14 → Sun 2026-12-20, the same week → Mon 2026-12-28
      expect(next(rule, nine(2026, 12, 14))).toBe('2026-12-20T08:00:00.000Z');
      expect(next(rule, nine(2026, 12, 20))).toBe('2026-12-28T08:00:00.000Z');
    });

    test('a late landing keeps the fortnightly rhythm', () => {
      // Due Mon 2026-11-30, landed Tue 2026-12-15: 12-14 has passed, so 12-28
      expect(next(weekly(2, [1]), nine(2026, 11, 30), Date.UTC(2026, 11, 15, 12))).toBe('2026-12-28T08:00:00.000Z');
    });
  });
});
