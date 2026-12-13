import { describe, it, expect } from 'vitest';
import type { Task } from '@slipstream/shared';
import { whenShort, formatLinger, boardSummary } from '../src/board/when.ts';

const AMS = { tz: 'Europe/Amsterdam', hour12: false };
// Sunday 13 Dec 2026, 14:32 in Amsterdam (UTC+1)
const NOW = Date.parse('2026-12-13T13:32:00Z');

function task(over: Partial<Task>): Task {
  return {
    id: over.id ?? 't',
    owner: 'local',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    version: 1,
    boardId: 'b',
    title: 'T',
    sectorId: null,
    link: null,
    notes: null,
    eta: null,
    etaMode: 'eta',
    timerDurationMs: null,
    dueSoonWindowMs: null,
    notifyAtEta: null,
    priority: 1,
    status: 'todo',
    pinned: false,
    holdUntil: null,
    manualRank: 'a0',
    ackLevel: 0,
    ackAt: null,
    landedAt: null,
    archivedAt: null,
    trashedAt: null,
    values: {},
    checklist: [],
    repeat: null,
    repeatParentId: null,
    timeTracked: { runningSince: null, accumulatedMs: 0 },
    ...over,
  };
}

describe('whenShort', () => {
  it('shows a bare clock time for today', () => {
    expect(whenShort(Date.parse('2026-12-13T13:43:00Z'), NOW, AMS)).toBe('14:43');
  });

  it('prefixes the weekday for any other day', () => {
    expect(whenShort(Date.parse('2026-12-14T09:00:00Z'), NOW, AMS)).toBe('Mon 10:00');
    expect(whenShort(Date.parse('2026-12-15T19:00:00Z'), NOW, AMS)).toBe('Tue 20:00');
    expect(whenShort(Date.parse('2026-12-12T12:00:00Z'), NOW, AMS)).toBe('Sat 13:00');
  });

  it('decides "today" in the effective time zone, not UTC', () => {
    // 23:30 UTC on the 13th is already 00:30 on Monday in Amsterdam
    expect(whenShort(Date.parse('2026-12-13T23:30:00Z'), NOW, AMS)).toBe('Mon 00:30');
    expect(whenShort(Date.parse('2026-12-13T23:30:00Z'), NOW, { tz: 'UTC', hour12: false })).toBe('23:30');
  });

  it('follows the 12-hour clock setting', () => {
    expect(whenShort(Date.parse('2026-12-14T15:30:00Z'), NOW, { tz: 'Europe/Amsterdam', hour12: true })).toBe(
      'Mon 4:30 PM'
    );
  });
});

describe('formatLinger', () => {
  it('pads minutes once hours show', () => {
    expect(formatLinger(65 * 60e3)).toBe('1h 05m');
    expect(formatLinger(2 * 3600e3)).toBe('2h 00m');
  });

  it('shows minutes alone under an hour and days past a day', () => {
    expect(formatLinger(45 * 60e3 + 59e3)).toBe('45m');
    expect(formatLinger(26 * 3600e3)).toBe('1d 2h');
  });

  it('never goes negative', () => {
    expect(formatLinger(-5 * 60e3)).toBe('0m');
  });
});

describe('boardSummary', () => {
  const window = () => 15 * 60e3;

  it('counts the tasks and reports the oldest overdue one', () => {
    const s = boardSummary(
      [
        task({ id: 'a', eta: '2026-12-13T13:20:00Z' }),
        task({ id: 'b', eta: '2026-12-13T12:00:00Z' }),
        task({ id: 'c', eta: '2026-12-13T15:00:00Z' }),
        task({ id: 'd' }),
      ],
      NOW,
      window
    );
    expect(s.count).toBe(4);
    expect(s.overdueMs).toBe(92 * 60e3);
    expect(s.next).toBeNull();
  });

  it('reports the next ETA and whether it is due soon', () => {
    const soon = boardSummary([task({ eta: '2026-12-13T13:43:00Z' }), task({ eta: '2026-12-14T09:00:00Z' })], NOW, window);
    expect(soon.overdueMs).toBeNull();
    expect(soon.next).toEqual({ eta: Date.parse('2026-12-13T13:43:00Z'), dueSoon: true });

    const later = boardSummary([task({ eta: '2026-12-15T19:00:00Z' })], NOW, window);
    expect(later.next).toEqual({ eta: Date.parse('2026-12-15T19:00:00Z'), dueSoon: false });
  });

  it('uses each task’s own due-soon window', () => {
    const s = boardSummary([task({ eta: '2026-12-13T14:02:00Z', dueSoonWindowMs: 45 * 60e3 })], NOW, (t) =>
      t.dueSoonWindowMs ?? 15 * 60e3
    );
    expect(s.next?.dueSoon).toBe(true);
  });

  it('has nothing to report for tasks without an ETA', () => {
    expect(boardSummary([task({}), task({})], NOW, window)).toEqual({ count: 2, overdueMs: null, next: null });
  });
});
