import { describe, test, expect } from 'vitest';
import { parseQuickAdd } from '../src/quickadd.ts';
import type { Sector, Board } from '../src/types.ts';

describe('parseQuickAdd', () => {
  const baseSectors: Pick<Sector, 'id' | 'name'>[] = [
    { id: 'sector-fin', name: 'Finance' },
    { id: 'sector-home', name: 'Home Tasks' },
  ];

  const baseBoards: Pick<Board, 'id' | 'name' | 'code'>[] = [
    { id: 'board-home', name: 'Home', code: 'HOM' },
    { id: 'board-work', name: 'Work', code: 'WRK' },
  ];

  test('resolves @09:00 in the given zone', () => {
    // 2026-12-13T07:00Z, in Europe/Amsterdam this is 08:00 CET
    // @09:00 should resolve to 2026-12-13 09:00 Amsterdam = 2026-12-13T08:00Z
    const now = Date.UTC(2026, 11, 13, 7, 0, 0);
    const result = parseQuickAdd('Task @09:00', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('Task');
    expect(result.eta).toBe('2026-12-13T08:00:00.000Z');
    expect(result.etaMode).toBe('eta');
    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0].kind).toBe('eta');
  });

  test('past time rolls to tomorrow', () => {
    // 2026-12-13T10:00Z = 11:00 CET in Amsterdam
    // @09:00 is in the past, should roll to tomorrow: 2026-12-14 09:00 Amsterdam = 2026-12-14T08:00Z
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);
    const result = parseQuickAdd('Morning task @09:00', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('Morning task');
    expect(result.eta).toBe('2026-12-14T08:00:00.000Z');
    expect(result.etaMode).toBe('eta');
  });

  test('parses all token kinds', () => {
    // Pay rent @fri 15:30 !! #fin >HOM
    // Friday 2026-12-19 at 15:30 (from 2026-12-13)
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);
    const result = parseQuickAdd('Pay rent @fri 15:30 !! #fin >HOM', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('Pay rent');
    expect(result.priority).toBe(3); // !! = Urgent
    expect(result.sectorId).toBe('sector-fin'); // #fin matches Finance
    expect(result.boardId).toBe('board-home'); // >HOM matches code HOM
    expect(result.tokens).toHaveLength(4);

    const tokenKinds = result.tokens.map((t) => t.kind);
    expect(tokenKinds).toContain('eta');
    expect(tokenKinds).toContain('priority');
    expect(tokenKinds).toContain('sector');
    expect(tokenKinds).toContain('board');
  });

  test('timer +1h30m', () => {
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);
    const result = parseQuickAdd('Quick task +1h30m', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('Quick task');
    expect(result.etaMode).toBe('timer');
    expect(result.timerDurationMs).toBe(5_400_000); // 1h30m = 90 * 60 * 1000
    expect(result.eta).toBe(new Date(now + 5_400_000).toISOString());
    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0].kind).toBe('timer');
  });

  test('unknown #word stays in title', () => {
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);
    const result = parseQuickAdd('Task with #unknown-sector', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('Task with #unknown-sector');
    expect(result.sectorId).toBeNull();
    expect(result.tokens).toHaveLength(0);
  });

  test('@tomorrow without time means 09:00', () => {
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);
    const result = parseQuickAdd('Task @tomorrow', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('Task');
    // 2026-12-14 09:00 Amsterdam = 2026-12-14T08:00Z
    expect(result.eta).toBe('2026-12-14T08:00:00.000Z');
  });

  test('collapses whitespace after token removal', () => {
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);
    const result = parseQuickAdd('Task   with   @09:00   spaces', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('Task with spaces');
  });

  test('empty title after token removal', () => {
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);
    const result = parseQuickAdd('@09:00 !!', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });

    expect(result.title).toBe('');
    expect(result.priority).toBe(3);
  });

  test('a timer too long to be an ETA is not a token, and does not throw', () => {
    const ctx = { now: Date.UTC(2026, 11, 13, 7, 0, 0), tz: 'Europe/Amsterdam', sectors: baseSectors, boards: baseBoards };
    for (const input of ['Wait +99999999d', 'Wait +36501d', 'Wait +876001h']) {
      const result = parseQuickAdd(input, ctx);
      expect(result.title, input).toBe(input);
      expect(result.etaMode, input).not.toBe('timer');
      expect(result.tokens, input).toEqual([]);
    }
    // 100 years is the longest
    expect(parseQuickAdd('Wait +36500d', ctx).timerDurationMs).toBe(36500 * 24 * 3_600_000);
  });

  test('last token wins when both eta and timer appear', () => {
    const now = Date.UTC(2026, 11, 13, 10, 0, 0);

    // ETA first, timer last
    const result1 = parseQuickAdd('Task @09:00 +1h', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });
    expect(result1.etaMode).toBe('timer');
    expect(result1.tokens.map((t) => t.text)).toEqual(['+1h']); // the earlier @09:00 is not a token
    expect(result1.title).toBe('Task @09:00');

    // Timer first, ETA last
    const result2 = parseQuickAdd('Task +1h @09:00', {
      now,
      tz: 'Europe/Amsterdam',
      sectors: baseSectors,
      boards: baseBoards,
    });
    expect(result2.etaMode).toBe('eta');
    expect(result2.tokens.map((t) => t.text)).toEqual(['@09:00']);
    expect(result2.title).toBe('Task +1h');
  });

  test('of several ETA or timer tokens the last wins, and the earlier ones stay in the title as typed', () => {
    // 2026-12-13T10:00Z = 11:00 on a Sunday in Amsterdam
    const ctx = { now: Date.UTC(2026, 11, 13, 10, 0, 0), tz: 'Europe/Amsterdam', sectors: baseSectors, boards: baseBoards };

    const timer = parseQuickAdd('Book @tomorrow 09:30 +45m', ctx);
    expect(timer.title).toBe('Book @tomorrow 09:30');
    expect(timer.etaMode).toBe('timer');
    expect(timer.timerDurationMs).toBe(45 * 60_000);
    expect(timer.tokens.map((t) => t.text)).toEqual(['+45m']);

    const eta = parseQuickAdd('Call +2h @fri 15:30 @tomorrow !', ctx);
    expect(eta.title).toBe('Call +2h @fri 15:30');
    expect(eta.etaMode).toBe('eta');
    expect(eta.eta).toBe('2026-12-14T08:00:00.000Z'); // tomorrow 09:00
    expect(eta.priority).toBe(2);
    expect(eta.tokens.map((t) => t.kind)).toEqual(['eta', 'priority']);
  });

  describe('range checks', () => {
    // 2026-12-13T10:00Z = 11:00 on a Sunday in Amsterdam
    const parse = (input: string) =>
      parseQuickAdd(input, { now: Date.UTC(2026, 11, 13, 10, 0, 0), tz: 'Europe/Amsterdam', sectors: baseSectors, boards: baseBoards });

    test('an out-of-range time is not a token and stays in the title as typed', () => {
      for (const input of ['Call @25:70', 'Call @24:00', 'Call @12:60']) {
        const result = parse(input);
        expect(result.title, input).toBe(input);
        expect(result.eta, input).toBeNull();
        expect(result.tokens, input).toEqual([]);
      }
    });

    test('an out-of-range time after a day is not a token either', () => {
      for (const input of ['Call @tomorrow 25:70', 'Call @fri 24:00', 'Call @2026-12-24 12:60']) {
        const result = parse(input);
        expect(result.title, input).toBe(input);
        expect(result.eta, input).toBeNull();
        expect(result.tokens, input).toEqual([]);
      }
    });

    test('an impossible date is not a token and stays in the title as typed', () => {
      for (const input of ['Pay @2026-02-31', 'Pay @2026-13-01', 'Pay @2026-00-10', 'Pay @2026-04-00', 'Pay @2027-02-29']) {
        const result = parse(input);
        expect(result.title, input).toBe(input);
        expect(result.eta, input).toBeNull();
        expect(result.tokens, input).toEqual([]);
      }
    });

    test('valid edge cases still parse', () => {
      // 23:59 today in Amsterdam (CET, UTC+1)
      const late = parse('Wrap up @23:59');
      expect(late.title).toBe('Wrap up');
      expect(late.eta).toBe('2026-12-13T22:59:00.000Z');

      const midnight = parse('Reset @0:00');
      expect(midnight.eta).toBe('2026-12-13T23:00:00.000Z');

      // 2028 is a leap year: 29 February 09:00 CET
      const leap = parse('Leap day @2028-02-29');
      expect(leap.title).toBe('Leap day');
      expect(leap.eta).toBe('2028-02-29T08:00:00.000Z');

      const dated = parse('Party @2026-12-31 23:59');
      expect(dated.title).toBe('Party');
      expect(dated.eta).toBe('2026-12-31T22:59:00.000Z');
    });
  });
});
