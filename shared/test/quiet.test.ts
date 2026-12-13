import { describe, expect, it } from 'vitest';
import { isQuiet, notificationQuiet } from '../src/quiet.ts';

const window = { enabled: true, start: '22:00', end: '07:00', allowUrgent: true };
const utc = (h: number, m: number) => Date.UTC(2026, 11, 14, h, m);

describe('isQuiet', () => {
  it('treats a window that crosses midnight as quiet on both sides', () => {
    expect(isQuiet(utc(21, 59), window, 'UTC')).toBe(false);
    expect(isQuiet(utc(22, 0), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(23, 30), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(3, 0), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(6, 59), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(7, 0), window, 'UTC')).toBe(false);
  });

  it('handles same-day windows, disabled windows and empty windows', () => {
    const lunch = { ...window, start: '12:00', end: '13:30' };
    expect(isQuiet(utc(11, 59), lunch, 'UTC')).toBe(false);
    expect(isQuiet(utc(12, 45), lunch, 'UTC')).toBe(true);
    expect(isQuiet(utc(13, 30), lunch, 'UTC')).toBe(false);
    expect(isQuiet(utc(23, 30), { ...window, enabled: false }, 'UTC')).toBe(false);
    expect(isQuiet(utc(23, 30), { ...window, start: '22:00', end: '22:00' }, 'UTC')).toBe(false);
  });

  it('reads the wall clock in the given time zone', () => {
    // 21:30 UTC is 22:30 in Amsterdam (CET, UTC+1 in December).
    expect(isQuiet(utc(21, 30), window, 'UTC')).toBe(false);
    expect(isQuiet(utc(21, 30), window, 'Europe/Amsterdam')).toBe(true);
    // 05:59 UTC is 06:59 there, still in; 06:00 UTC is 07:00, out.
    expect(isQuiet(utc(5, 59), window, 'Europe/Amsterdam')).toBe(true);
    expect(isQuiet(utc(6, 0), window, 'Europe/Amsterdam')).toBe(false);
  });
});

describe('notificationQuiet (R14: the quiet flag of a notification)', () => {
  const night = utc(23, 30);

  it('is quiet inside the window, for any task that isn’t Urgent and for no task at all', () => {
    expect(notificationQuiet(night, window, 'UTC', 0)).toBe(true);
    expect(notificationQuiet(night, window, 'UTC', 2)).toBe(true);
    expect(notificationQuiet(night, window, 'UTC', null)).toBe(true);
    expect(notificationQuiet(night, window, 'UTC', undefined)).toBe(true);
  });

  it('lets Urgent through only when quiet hours allow it', () => {
    expect(notificationQuiet(night, window, 'UTC', 3)).toBe(false);
    expect(notificationQuiet(night, { ...window, allowUrgent: false }, 'UTC', 3)).toBe(true);
  });

  it('is never quiet outside the window, with quiet hours off, or for an empty window', () => {
    expect(notificationQuiet(utc(12, 0), window, 'UTC', 1)).toBe(false);
    expect(notificationQuiet(night, { ...window, enabled: false }, 'UTC', 1)).toBe(false);
    expect(notificationQuiet(night, { ...window, start: '09:00', end: '09:00' }, 'UTC', 1)).toBe(false);
  });
});
