import { describe, test, expect } from 'vitest';
import { alarmFireAt, rawAttention, displayAttention, effective } from '../src/attention.ts';
import type { Task, Alarm, Board, Settings, Level } from '../src/types.ts';
import { DEFAULT_SETTINGS } from '../src/defaults.ts';

describe('effective', () => {
  const settings: Settings = DEFAULT_SETTINGS;
  const board: Board = {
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
    overdueFirst: true,
    landedLingerMs: 3600000, // 1h override
    dueSoonWindowMs: null,
    notifyAtEta: null,
  };

  test('uses task override for dueSoonWindowMs', () => {
    const task: Partial<Task> = {
      dueSoonWindowMs: 10 * 60 * 1000, // 10 min
      notifyAtEta: null,
    };
    const result = effective(task as Task, board, settings);
    expect(result.dueSoonWindowMs).toBe(10 * 60 * 1000);
  });

  test('falls back to board, then settings for dueSoonWindowMs', () => {
    const task: Partial<Task> = { dueSoonWindowMs: null, notifyAtEta: null };
    // Board has null, so falls back to settings (15 min)
    const result = effective(task as Task, board, settings);
    expect(result.dueSoonWindowMs).toBe(15 * 60 * 1000);
  });

  test('landedLingerMs has no task level, uses board then settings', () => {
    // Board has 1h override
    const task: Partial<Task> = { dueSoonWindowMs: null, notifyAtEta: null };
    const result = effective(task as Task, board, settings);
    expect(result.landedLingerMs).toBe(3600000);
  });

  test('notifyAtEta precedence: task → board → settings', () => {
    const task1: Partial<Task> = {
      dueSoonWindowMs: null,
      notifyAtEta: false, // task override
    };
    expect(effective(task1 as Task, board, settings).notifyAtEta).toBe(false);

    const task2: Partial<Task> = {
      dueSoonWindowMs: null,
      notifyAtEta: null,
    };
    // Board has null, falls back to settings (true)
    expect(effective(task2 as Task, board, settings).notifyAtEta).toBe(true);
  });
});

describe('alarmFireAt', () => {
  test('before_eta returns eta minus offsetMs', () => {
    const task: Partial<Task> = {
      eta: '2026-12-13T12:00:00Z',
    };
    const alarm: Alarm = {
      id: 'a1',
      owner: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      taskId: 't1',
      kind: 'before_eta',
      offsetMs: 5 * 60 * 1000, // 5 min
      at: null,
      firedAt: null,
      acknowledgedAt: null,
      repeatEveryMs: null,
    };
    const fireAt = alarmFireAt(alarm, task as Task);
    expect(fireAt).toBe(Date.parse('2026-12-13T12:00:00Z') - 5 * 60 * 1000);
  });

  test('before_eta returns null when task has no ETA', () => {
    const task: Partial<Task> = { eta: null };
    const alarm: Alarm = {
      id: 'a1',
      owner: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      taskId: 't1',
      kind: 'before_eta',
      offsetMs: 5 * 60 * 1000,
      at: null,
      firedAt: null,
      acknowledgedAt: null,
      repeatEveryMs: null,
    };
    expect(alarmFireAt(alarm, task as Task)).toBeNull();
  });

  test('at returns the at timestamp', () => {
    const task: Partial<Task> = {
      eta: '2026-12-13T12:00:00Z',
    };
    const alarm: Alarm = {
      id: 'a1',
      owner: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      taskId: 't1',
      kind: 'at',
      offsetMs: null,
      at: '2026-12-13T14:30:00Z',
      firedAt: null,
      acknowledgedAt: null,
      repeatEveryMs: null,
    };
    expect(alarmFireAt(alarm, task as Task)).toBe(Date.parse('2026-12-13T14:30:00Z'));
  });
});

describe('rawAttention', () => {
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

  test('landed, archived, trashed, or holding tasks return 0', () => {
    const now = Date.now();
    const ctx = {
      now,
      dueSoonWindowMs: 15 * 60 * 1000,
      alarmLeadMs: 5 * 60 * 1000,
    };

    // Landed
    expect(rawAttention({ ...baseTask, landedAt: new Date().toISOString() }, [], ctx)).toBe(0);

    // Archived
    expect(rawAttention({ ...baseTask, archivedAt: new Date().toISOString() }, [], ctx)).toBe(0);

    // Trashed
    expect(rawAttention({ ...baseTask, trashedAt: new Date().toISOString() }, [], ctx)).toBe(0);

    // Holding
    const holdingTask = {
      ...baseTask,
      holdUntil: new Date(now + 3600000).toISOString(),
    };
    expect(rawAttention(holdingTask, [], ctx)).toBe(0);
  });

  test('› overdue beats alert: ETA 1 min ago plus a fired, unacked alarm → 3', () => {
    const now = Date.now();
    const task: Task = {
      ...baseTask,
      eta: new Date(now - 60 * 1000).toISOString(), // 1 min ago
    };
    const alarm: Alarm = {
      id: 'a1',
      owner: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      taskId: 't1',
      kind: 'at',
      offsetMs: null,
      at: new Date(now - 30 * 1000).toISOString(),
      firedAt: new Date(now - 30 * 1000).toISOString(),
      acknowledgedAt: null,
      repeatEveryMs: null,
    };
    const ctx = {
      now,
      dueSoonWindowMs: 15 * 60 * 1000,
      alarmLeadMs: 5 * 60 * 1000,
    };
    expect(rawAttention(task, [alarm], ctx)).toBe(3);
  });

  test('› due soon at 15 min: ETA in 14 min → 1; ETA in 16 min → 0', () => {
    const now = Date.now();
    const ctx = {
      now,
      dueSoonWindowMs: 15 * 60 * 1000,
      alarmLeadMs: 5 * 60 * 1000,
    };

    // 14 min away: within window → 1
    const task14 = {
      ...baseTask,
      eta: new Date(now + 14 * 60 * 1000).toISOString(),
    };
    expect(rawAttention(task14, [], ctx)).toBe(1);

    // 16 min away: outside window → 0
    const task16 = {
      ...baseTask,
      eta: new Date(now + 16 * 60 * 1000).toISOString(),
    };
    expect(rawAttention(task16, [], ctx)).toBe(0);
  });

  test('› alarm lead: alarm fires in 4 min, ETA in 3 h → 1', () => {
    const now = Date.now();
    const task: Task = {
      ...baseTask,
      eta: new Date(now + 3 * 3600 * 1000).toISOString(), // 3 h away
    };
    const alarm: Alarm = {
      id: 'a1',
      owner: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      taskId: 't1',
      kind: 'before_eta',
      offsetMs: (3 * 3600 - 4 * 60) * 1000, // fires in 4 min
      at: null,
      firedAt: null,
      acknowledgedAt: null,
      repeatEveryMs: null,
    };
    const ctx = {
      now,
      dueSoonWindowMs: 15 * 60 * 1000,
      alarmLeadMs: 5 * 60 * 1000,
    };
    expect(rawAttention(task, [alarm], ctx)).toBe(1);
  });

  test('› holding is silent: holdUntil in the future and ETA passed → 0', () => {
    const now = Date.now();
    const task: Task = {
      ...baseTask,
      eta: new Date(now - 60 * 1000).toISOString(), // ETA passed
      holdUntil: new Date(now + 3600 * 1000).toISOString(), // holding
    };
    const ctx = {
      now,
      dueSoonWindowMs: 15 * 60 * 1000,
      alarmLeadMs: 5 * 60 * 1000,
    };
    expect(rawAttention(task, [], ctx)).toBe(0);
  });

  test('any alarm fired and not acknowledged → 2', () => {
    const now = Date.now();
    const task: Task = {
      ...baseTask,
      eta: new Date(now + 3600 * 1000).toISOString(), // future ETA
    };
    const alarm: Alarm = {
      id: 'a1',
      owner: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      version: 1,
      taskId: 't1',
      kind: 'at',
      offsetMs: null,
      at: new Date(now - 1000).toISOString(),
      firedAt: new Date(now - 1000).toISOString(),
      acknowledgedAt: null,
      repeatEveryMs: null,
    };
    const ctx = {
      now,
      dueSoonWindowMs: 15 * 60 * 1000,
      alarmLeadMs: 5 * 60 * 1000,
    };
    expect(rawAttention(task, [alarm], ctx)).toBe(2);
  });

  test('timer task: due soon window is 25% of timer duration', () => {
    const now = Date.now();
    const timerDurationMs = 60 * 60 * 1000; // 1 hour
    const task: Task = {
      ...baseTask,
      etaMode: 'timer',
      timerDurationMs,
      eta: new Date(now + 10 * 60 * 1000).toISOString(), // 10 min away
    };
    const ctx = {
      now,
      dueSoonWindowMs: 15 * 60 * 1000, // 15 min
      alarmLeadMs: 5 * 60 * 1000,
    };
    // For timer, window = min(15min, 25% of 60min) = min(15min, 15min) = 15min
    // 10 min is within 15 min window → 1
    expect(rawAttention(task, [], ctx)).toBe(1);
  });
});

describe('displayAttention', () => {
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

  test('› ack stops pulse: raw 3 with ackLevel 3 → {level:3, pulsing:false}', () => {
    const task = { ...baseTask, ackLevel: 3 as Level };
    const result = displayAttention(task, 3);
    expect(result).toEqual({ level: 3, pulsing: false });
  });

  test('› ack stops pulse: raw 3 with ackLevel 1 → pulsing', () => {
    const task = { ...baseTask, ackLevel: 1 as Level };
    const result = displayAttention(task, 3);
    expect(result).toEqual({ level: 3, pulsing: true });
  });

  test('pulsing = raw > task.ackLevel', () => {
    // raw 2, ackLevel 0 → pulsing
    expect(displayAttention({ ...baseTask, ackLevel: 0 }, 2)).toEqual({
      level: 2,
      pulsing: true,
    });

    // raw 2, ackLevel 2 → not pulsing
    expect(displayAttention({ ...baseTask, ackLevel: 2 }, 2)).toEqual({
      level: 2,
      pulsing: false,
    });

    // raw 1, ackLevel 1 → not pulsing
    expect(displayAttention({ ...baseTask, ackLevel: 1 }, 1)).toEqual({
      level: 1,
      pulsing: false,
    });
  });
});
