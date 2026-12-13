import { describe, test, expect } from 'vitest';
import { formatCountdown, formatClock } from '../src/time.ts';

describe('formatCountdown', () => {
  test('formats time under 1 hour as "Mm SSs"', () => {
    expect(formatCountdown(11 * 60e3)).toBe('11m 00s');
  });

  test('formats time under 24 hours as "Hh MMm"', () => {
    expect(formatCountdown(100 * 60e3)).toBe('1h 40m');
  });

  test('pads minutes to two digits under 24 hours', () => {
    expect(formatCountdown(125 * 60e3)).toBe('2h 05m');
    expect(formatCountdown(120 * 60e3)).toBe('2h 00m');
  });

  test('formats time over 24 hours as "Dd HHh"', () => {
    expect(formatCountdown((5 * 24 + 18) * 3600e3)).toBe('5d 18h');
  });

  test('formats overdue time (negative) with "+" prefix, coarse', () => {
    expect(formatCountdown(-12 * 60e3)).toBe('+12m');
  });

  test('pads overdue minutes the same way under 24 hours', () => {
    expect(formatCountdown(-(125 * 60e3))).toBe('+2h 05m');
  });

  test('formats overdue time over 1 day with "+" prefix', () => {
    expect(formatCountdown(-(26 * 3600e3))).toBe('+1d 2h');
  });
});

describe('formatClock', () => {
  test('formats time in 24-hour format for Europe/Amsterdam', () => {
    // 2026-12-13 15:30:00 UTC = 2026-12-13 16:30:00 Europe/Amsterdam (CET)
    const epochMs = Date.UTC(2026, 11, 13, 15, 30, 0);
    expect(formatClock(epochMs, { tz: 'Europe/Amsterdam', hour12: false })).toBe('16:30');
  });

  test('formats time in 12-hour format for Europe/Amsterdam', () => {
    // 2026-12-13 15:30:00 UTC = 2026-12-13 16:30:00 Europe/Amsterdam (CET)
    const epochMs = Date.UTC(2026, 11, 13, 15, 30, 0);
    expect(formatClock(epochMs, { tz: 'Europe/Amsterdam', hour12: true })).toBe('4:30 PM');
  });
});
