import { describe, expect, it } from 'vitest';
import { isQuiet } from '../src/notify/quiet.ts';

const at = (iso: string) => Date.parse(iso);
const hours = (start: string, end: string, over: { enabled?: boolean; allowUrgent?: boolean } = {}) => ({
  enabled: true, start, end, allowUrgent: true, ...over,
});

describe('quiet hours for notifications that come without the server’s flag', () => {
  it('a window that crosses midnight, on the zone’s clock: the start is in, the end is out', () => {
    const night = hours('22:00', '07:00');
    expect(isQuiet(at('2026-12-13T21:00:00Z'), 1, night, 'Europe/Amsterdam')).toBe(true); // 22:00 there
    expect(isQuiet(at('2026-12-13T20:59:00Z'), 1, night, 'Europe/Amsterdam')).toBe(false);
    expect(isQuiet(at('2026-12-14T05:59:00Z'), 1, night, 'Europe/Amsterdam')).toBe(true); // 06:59
    expect(isQuiet(at('2026-12-14T06:00:00Z'), 1, night, 'Europe/Amsterdam')).toBe(false); // 07:00
  });

  it('Urgent goes through only when quiet hours allow it; off or an empty window is never quiet', () => {
    const now = at('2026-12-13T23:30:00Z');
    expect(isQuiet(now, 3, hours('22:00', '07:00'), 'UTC')).toBe(false);
    expect(isQuiet(now, 3, hours('22:00', '07:00', { allowUrgent: false }), 'UTC')).toBe(true);
    expect(isQuiet(now, null, hours('22:00', '07:00'), 'UTC')).toBe(true);
    expect(isQuiet(now, 1, hours('22:00', '07:00', { enabled: false }), 'UTC')).toBe(false);
    expect(isQuiet(now, 1, hours('09:00', '09:00'), 'UTC')).toBe(false);
  });
});
