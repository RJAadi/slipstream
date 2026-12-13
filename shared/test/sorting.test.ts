import { describe, test, expect } from 'vitest';
import { partitionBoard, sortActive } from '../src/sorting.ts';
import type { Task, Board, Level } from '../src/types.ts';

describe('partitionBoard', () => {
  const baseTask: Task = {
    id: 't1',
    owner: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
    boardId: 'b1',
    title: 'Test task',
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
    manualRank: '',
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
  };

  test('excludes archived and trashed tasks', () => {
    const now = Date.now();
    const tasks: Task[] = [
      { ...baseTask, id: 't1' },
      { ...baseTask, id: 't2', archivedAt: new Date().toISOString() },
      { ...baseTask, id: 't3', trashedAt: new Date().toISOString() },
    ];
    const result = partitionBoard(tasks, now);
    expect(result.active).toHaveLength(1);
    expect(result.holding).toHaveLength(0);
    expect(result.landed).toHaveLength(0);
  });

  test('holding means holdUntil > now and not landed', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        holdUntil: new Date(now + 3600000).toISOString(), // future
      },
      {
        ...baseTask,
        id: 't2',
        holdUntil: new Date(now - 3600000).toISOString(), // past - active
      },
      {
        ...baseTask,
        id: 't3',
        holdUntil: new Date(now + 3600000).toISOString(),
        landedAt: new Date().toISOString(), // landed, not holding
      },
    ];
    const result = partitionBoard(tasks, now);
    expect(result.holding).toHaveLength(1);
    expect(result.holding[0].id).toBe('t1');
    expect(result.active).toHaveLength(1);
    expect(result.active[0].id).toBe('t2');
    expect(result.landed).toHaveLength(1);
    expect(result.landed[0].id).toBe('t3');
  });

  test('holding tasks sorted by holdUntil', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        holdUntil: new Date(now + 7200000).toISOString(), // 2h
      },
      {
        ...baseTask,
        id: 't2',
        holdUntil: new Date(now + 3600000).toISOString(), // 1h (earlier)
      },
      {
        ...baseTask,
        id: 't3',
        holdUntil: new Date(now + 10800000).toISOString(), // 3h
      },
    ];
    const result = partitionBoard(tasks, now);
    expect(result.holding.map((t) => t.id)).toEqual(['t2', 't1', 't3']);
  });

  test('landed tasks included', () => {
    const now = Date.now();
    const tasks: Task[] = [
      { ...baseTask, id: 't1' },
      { ...baseTask, id: 't2', landedAt: new Date().toISOString() },
    ];
    const result = partitionBoard(tasks, now);
    expect(result.active).toHaveLength(1);
    expect(result.landed).toHaveLength(1);
    expect(result.landed[0].id).toBe('t2');
  });
});

describe('sortActive', () => {
  const baseBoard: Board = {
    id: 'b1',
    owner: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
    name: 'Main',
    code: null,
    position: 0,
    placement: 'main',
    sortMode: 'blend',
    faceFields: [],
    cardFields: [],
    overdueFirst: false,
    landedLingerMs: null,
    dueSoonWindowMs: null,
    notifyAtEta: null,
  };

  const baseTask: Task = {
    id: 't1',
    owner: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    version: 1,
    boardId: 'b1',
    title: 'Test task',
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
    manualRank: '',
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
  };

  test('› pinned first, overdue next', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        eta: new Date(now + 3600000).toISOString(), // future
      },
      {
        ...baseTask,
        id: 't2',
        eta: new Date(now - 3600000).toISOString(), // overdue
        pinned: false,
      },
      {
        ...baseTask,
        id: 't3',
        eta: new Date(now + 7200000).toISOString(),
        pinned: true, // pinned
      },
    ];
    const board = { ...baseBoard, overdueFirst: true };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (t: Task): Level => {
        if (t.eta && Date.parse(t.eta) < now) return 3;
        return 0;
      },
    };
    const sorted = sortActive(tasks, board, ctx);
    // t3 (pinned) first, then t2 (overdue), then t1
    expect(sorted.map((t) => t.id)).toEqual(['t3', 't2', 't1']);
  });

  test('› blend puts urgent due in 3h above normal due in 24min', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        priority: 1, // Normal
        eta: new Date(now + 24 * 60 * 1000).toISOString(), // 24 min
      },
      {
        ...baseTask,
        id: 't2',
        priority: 3, // Urgent
        eta: new Date(now + 3 * 3600 * 1000).toISOString(), // 3h
      },
    ];
    const board = { ...baseBoard, sortMode: 'blend' as const };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (): Level => 0,
    };
    const sorted = sortActive(tasks, board, ctx);
    // t2 (urgent, 3h): blend = 3h - 24h = -21h
    // t1 (normal, 24min): blend = 24min - 2h = -96min ≈ -1.6h
    // t2's blend is earlier, so t2 comes first
    expect(sorted.map((t) => t.id)).toEqual(['t2', 't1']);
  });

  test('› blend does not lift urgent due tomorrow above a task overdue by an hour', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        priority: 1, // Normal
        eta: new Date(now - 3600 * 1000).toISOString(), // overdue by 1h
      },
      {
        ...baseTask,
        id: 't2',
        priority: 3, // Urgent
        eta: new Date(now + 24 * 3600 * 1000).toISOString(), // tomorrow
      },
    ];
    const board = { ...baseBoard, sortMode: 'blend' as const, overdueFirst: false };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (t: Task): Level => {
        if (t.eta && Date.parse(t.eta) < now) return 3;
        return 0;
      },
    };
    const sorted = sortActive(tasks, board, ctx);
    // t1 (overdue by 1h): blend = -1h - 2h = -3h
    // t2 (urgent, +24h): blend = 24h - 24h = 0
    // t1's blend is earlier (more negative), so t1 comes first
    expect(sorted.map((t) => t.id)).toEqual(['t1', 't2']);
  });

  test('eta mode: ETA ascending, then priority descending', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        priority: 2, // High
        eta: new Date(now + 7200000).toISOString(), // 2h
      },
      {
        ...baseTask,
        id: 't2',
        priority: 1, // Normal (lower priority)
        eta: new Date(now + 3600000).toISOString(), // 1h (earlier ETA)
      },
      {
        ...baseTask,
        id: 't3',
        priority: 3, // Urgent (higher priority)
        eta: new Date(now + 3600000).toISOString(), // 1h (same as t2)
      },
    ];
    const board = { ...baseBoard, sortMode: 'eta' as const };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (): Level => 0,
    };
    const sorted = sortActive(tasks, board, ctx);
    // t3 (1h, urgent) and t2 (1h, normal): t3 wins by priority
    // then t1 (2h)
    expect(sorted.map((t) => t.id)).toEqual(['t3', 't2', 't1']);
  });

  test('priority mode: priority descending, then ETA', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        priority: 1, // Normal
        eta: new Date(now + 3600000).toISOString(), // 1h
      },
      {
        ...baseTask,
        id: 't2',
        priority: 3, // Urgent
        eta: new Date(now + 7200000).toISOString(), // 2h
      },
      {
        ...baseTask,
        id: 't3',
        priority: 3, // Urgent (same)
        eta: new Date(now + 3600000).toISOString(), // 1h (earlier)
      },
    ];
    const board = { ...baseBoard, sortMode: 'priority' as const };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (): Level => 0,
    };
    const sorted = sortActive(tasks, board, ctx);
    // t3 and t2 (both urgent): t3 wins by ETA
    // then t1 (normal)
    expect(sorted.map((t) => t.id)).toEqual(['t3', 't2', 't1']);
  });

  test('manual mode: manualRank ascending (string compare)', () => {
    const tasks: Task[] = [
      { ...baseTask, id: 't1', manualRank: 'c' },
      { ...baseTask, id: 't2', manualRank: 'a' },
      { ...baseTask, id: 't3', manualRank: 'b' },
    ];
    const board = { ...baseBoard, sortMode: 'manual' as const };
    const ctx = {
      now: Date.now(),
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (): Level => 0,
    };
    const sorted = sortActive(tasks, board, ctx);
    expect(sorted.map((t) => t.id)).toEqual(['t2', 't3', 't1']);
  });

  test('› no-ETA tasks last by createdAt', () => {
    const now = Date.now();
    const tasks: Task[] = [
      {
        ...baseTask,
        id: 't1',
        eta: null,
        createdAt: '2026-01-03T00:00:00Z', // latest
      },
      {
        ...baseTask,
        id: 't2',
        eta: new Date(now + 3600000).toISOString(),
        createdAt: '2026-01-02T00:00:00Z',
      },
      {
        ...baseTask,
        id: 't3',
        eta: null,
        createdAt: '2026-01-01T00:00:00Z', // earliest
      },
    ];
    const board = { ...baseBoard, sortMode: 'eta' as const };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (): Level => 0,
    };
    const sorted = sortActive(tasks, board, ctx);
    // t2 (has ETA) first, then t3 (no ETA, earliest created), then t1 (no ETA, latest created)
    expect(sorted.map((t) => t.id)).toEqual(['t2', 't3', 't1']);
  });

  test('id as final tiebreak', () => {
    const now = Date.now();
    const eta = new Date(now + 3600000).toISOString();
    const tasks: Task[] = [
      { ...baseTask, id: 't3', eta, priority: 1, createdAt: '2026-01-01T00:00:00Z' },
      { ...baseTask, id: 't1', eta, priority: 1, createdAt: '2026-01-01T00:00:00Z' },
      { ...baseTask, id: 't2', eta, priority: 1, createdAt: '2026-01-01T00:00:00Z' },
    ];
    const board = { ...baseBoard, sortMode: 'eta' as const };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (): Level => 0,
    };
    const sorted = sortActive(tasks, board, ctx);
    // All identical except id, so sorted by id
    expect(sorted.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  });

  test('› sorts 1000 tasks under 20 ms', () => {
    const now = Date.now();
    const tasks: Task[] = Array.from({ length: 1000 }, (_, i) => ({
      ...baseTask,
      id: `t${i}`,
      priority: (i % 4) as 0 | 1 | 2 | 3,
      eta: new Date(now + Math.random() * 86400000).toISOString(),
      pinned: i % 100 === 0,
    }));
    const board = { ...baseBoard, sortMode: 'blend' as const };
    const ctx = {
      now,
      priorityLeadsMs: [0, 2 * 3600 * 1000, 8 * 3600 * 1000, 24 * 3600 * 1000] as [number, number, number, number],
      levelOf: (): Level => 0,
    };

    // Warm-up run
    sortActive(tasks, board, ctx);

    // Measure 5 runs and take median
    const durations: number[] = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      sortActive(tasks, board, ctx);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    const median = durations[2];
    expect(median).toBeLessThan(20);
  });
});
