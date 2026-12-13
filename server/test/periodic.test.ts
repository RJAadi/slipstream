import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TZDate } from '@date-fns/tz';
import { createTestDb } from './helpers.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import { isDue, latestSlot, runOnce } from '../src/scheduler/periodic.ts';
import * as settingsRepo from '../src/repo/settings.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const TZ = 'Europe/Amsterdam';
const iso = (ms: number) => new Date(ms).toISOString();

/** The local calendar date of `ms` in Amsterdam. */
function localDate(ms: number): string {
  const d = new TZDate(ms, TZ);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('periodic slots', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = createTestDb();
  });

  afterEach(() => {
    db.close();
  });

  /** Ticks every 5 minutes over four days, running the job whenever it is due; returns the run instants. */
  function runsAcross(from: number, hhmm: string): string[] {
    settingsRepo.putLastRun(db, 'cleanup', from); // it ran just before the window
    const runs: number[] = [];
    for (let now = from; now < from + 4 * DAY; now += 5 * MIN) {
      if (isDue(db, 'cleanup', latestSlot(now, TZ, hhmm, '03:00'))) runOnce(db, 'cleanup', now, () => runs.push(now));
    }
    return runs.map(iso);
  }

  function expectOnePerLocalDay(runs: string[], days: string[]) {
    expect(runs.map((r) => localDate(Date.parse(r)))).toEqual(days);
  }

  it('› dailyAt runs once per local day across the spring change (2026-03-29)', () => {
    const from = Date.UTC(2026, 2, 27, 0, 0);
    const days = ['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30'];

    const at0300 = runsAcross(from, '03:00');
    expectOnePerLocalDay(at0300, days);
    // 03:00 CET is 02:00 UTC, 03:00 CEST is 01:00 UTC.
    expect(at0300).toEqual([
      '2026-03-27T02:00:00.000Z',
      '2026-03-28T02:00:00.000Z',
      '2026-03-29T01:00:00.000Z',
      '2026-03-30T01:00:00.000Z',
    ]);

    const at0230 = runsAcross(from, '02:30');
    expectOnePerLocalDay(at0230, days);
    // 02:30 doesn't exist on the 29th; it runs at 03:30 CEST, the same instant 02:30 CET would be.
    expect(at0230).toEqual([
      '2026-03-27T01:30:00.000Z',
      '2026-03-28T01:30:00.000Z',
      '2026-03-29T01:30:00.000Z',
      '2026-03-30T00:30:00.000Z',
    ]);
  });

  it('› dailyAt runs once per local day across the autumn change (2026-10-25)', () => {
    const from = Date.UTC(2026, 9, 23, 0, 0);
    const days = ['2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26'];

    const at0300 = runsAcross(from, '03:00');
    expectOnePerLocalDay(at0300, days);
    expect(at0300).toEqual([
      '2026-10-23T01:00:00.000Z',
      '2026-10-24T01:00:00.000Z',
      '2026-10-25T02:00:00.000Z',
      '2026-10-26T02:00:00.000Z',
    ]);

    const at0230 = runsAcross(from, '02:30');
    expectOnePerLocalDay(at0230, days);
    // 02:30 happens twice on the 25th; it runs once, at the second (CET) one.
    expect(at0230).toEqual([
      '2026-10-23T00:30:00.000Z',
      '2026-10-24T00:30:00.000Z',
      '2026-10-25T01:30:00.000Z',
      '2026-10-26T01:30:00.000Z',
    ]);
  });
});
