import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { get: vi.fn(), move: vi.fn() },
      boards: { get: vi.fn(), patch: vi.fn() },
    },
  };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { taskActions } from '../src/lib/actions.ts';
import { computeDropIndex, dropNeighbours, handleDrop, planDrop, sortGroup, withPlaceholder } from '../src/dnd/drag.ts';

const NOW = Date.parse('2026-12-13T14:30:00Z');
const tasksApi = api.tasks as unknown as Record<string, ReturnType<typeof vi.fn>>;
const boardsApi = api.boards as unknown as Record<string, ReturnType<typeof vi.fn>>;

function board(id: string, name: string, over: Partial<Board> = {}): Board {
  return {
    id, owner: 'test', createdAt: '', updatedAt: '', version: 1, name, code: null, position: 0, placement: 'main',
    sortMode: 'manual', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
    notifyAtEta: null, ...over,
  };
}

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id, boardId: 'ops', title: `Task ${id}`, sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
    timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
    holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
    values: {}, checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
    owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1, ...over,
  };
}

const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const flush = () => new Promise((r) => setTimeout(r, 0));
const ids = (list: Task[]) => list.map((t) => t.id);

let state: AppState;

beforeEach(() => {
  vi.clearAllMocks();
  state = new AppState({
    serverTime: new Date(NOW).toISOString(), version: '0.1.0',
    boards: [
      // Sorted by ETA: a (10 min), b (20), c (30)
      board('ops', 'Operations', { sortMode: 'eta' }),
      // Manual: m1 < m2 < m3 by rank
      board('home', 'Home', { sortMode: 'manual' }),
      board('fin', 'Finance', { sortMode: 'eta', placement: 'standby' }),
    ],
    sectors: [], fields: [],
    tasks: [
      task('c', { eta: at(30), manualRank: 'a0' }),
      task('a', { eta: at(10), manualRank: 'a2' }),
      task('b', { eta: at(20), manualRank: 'a1' }),
      task('m1', { boardId: 'home', manualRank: 'a1' }),
      task('m2', { boardId: 'home', manualRank: 'a2' }),
      task('m3', { boardId: 'home', manualRank: 'a3' }),
    ],
    alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  });
});

/** A board's active tasks in display order, without the dragged one. */
const listOf = (boardId: string, without: string) => state.boardView(boardId, NOW).active.filter((t) => t.id !== without);

describe('drag › computeDropIndex', () => {
  // Three 78 px strips with 8 px gaps, the list starting at y = 100
  const rects = [
    { top: 100, height: 78 },
    { top: 186, height: 78 },
    { top: 272, height: 78 },
  ];

  it('› drop index from pointer y', () => {
    // Above the first strip's middle: before it
    expect(computeDropIndex(rects, 40)).toBe(0);
    expect(computeDropIndex(rects, 138)).toBe(0);
    // Past a strip's middle: after it
    expect(computeDropIndex(rects, 139)).toBe(1);
    expect(computeDropIndex(rects, 220)).toBe(1);
    expect(computeDropIndex(rects, 240)).toBe(2);
    // Below the last strip's middle, and far below the list: the end
    expect(computeDropIndex(rects, 320)).toBe(3);
    expect(computeDropIndex(rects, 2000)).toBe(3);
    // An empty list takes the drop at the top
    expect(computeDropIndex([], 500)).toBe(0);
  });
});

describe('drag › withPlaceholder', () => {
  it('puts the gap at the index among the strips that stay, keeping the dragged one (hidden) in place', () => {
    expect(withPlaceholder(['a', 'b', 'c'], 'b', 0)).toEqual(['ph', 'a', 'b', 'c']);
    expect(withPlaceholder(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'ph', 'b', 'c']);
    expect(withPlaceholder(['a', 'b', 'c'], 'b', 2)).toEqual(['a', 'b', 'c', 'ph']);
    // Another board's list: no strip of it is being dragged
    expect(withPlaceholder(['x', 'y'], 'b', 1)).toEqual(['x', 'ph', 'y']);
    expect(withPlaceholder([], 'b', 0)).toEqual(['ph']);
  });
});

describe('drag › planDrop', () => {
  const plan = (taskId: string, boardId: string, index: number, extra: { tucked?: boolean } = {}) => {
    const t = state.tasksById.get(taskId)!;
    const b = state.boards.find((x) => x.id === boardId)!;
    const full = ids(state.boardView(t.boardId, NOW).active);
    return planDrop({
      task: t,
      board: b,
      list: listOf(boardId, taskId),
      index,
      from: t.boardId === boardId ? full.indexOf(taskId) : -1,
      groupOf: sortGroup(state, b, NOW),
      ...extra,
    });
  };

  it('› sorted-board same-board drop is a no-op move', () => {
    // c is last by ETA; dropped on top of its own ETA-sorted board
    const p = plan('c', 'ops', 0);
    expect(p).toEqual({ kind: 'sorted', taskId: 'c', boardId: 'ops', sortMode: 'eta', anchorId: null });
    expect(plan('c', 'ops', 1)).toMatchObject({ kind: 'sorted', anchorId: 'a' });
  });

  it('a drop back where the strip was changes nothing', () => {
    expect(plan('b', 'ops', 1)).toEqual({ kind: 'none' });
    expect(plan('m2', 'home', 1)).toEqual({ kind: 'none' });
  });

  it('a manual board keeps the drop position, between its neighbours', () => {
    expect(plan('m3', 'home', 0)).toEqual({ kind: 'move', taskId: 'm3', boardId: 'home', at: { beforeId: 'm1' }, tucked: false });
    expect(plan('m1', 'home', 1)).toMatchObject({ kind: 'move', at: { afterId: 'm2', beforeId: 'm3' } });
    // From another board, at the end
    expect(plan('a', 'home', 3)).toMatchObject({ kind: 'move', boardId: 'home', at: { afterId: 'm3' } });
  });

  it('another sorted board takes the task wherever its sort puts it', () => {
    expect(plan('m1', 'ops', 0)).toEqual({ kind: 'move', taskId: 'm1', boardId: 'ops', at: null, tucked: false });
    expect(plan('m1', 'fin', 0, { tucked: true })).toEqual({ kind: 'move', taskId: 'm1', boardId: 'fin', at: null, tucked: true });
  });
});

describe('drag › dropNeighbours', () => {
  const group = (t: Task) => (t.pinned ? 'pinned' : 'rest');

  it('places among the tasks of its own group: pinned ones stay on top', () => {
    const p = task('p', { pinned: true, manualRank: 'a9' });
    const list = [p, task('x', { manualRank: 'a1' }), task('y', { manualRank: 'a2' })];
    const moving = task('m', { manualRank: 'a5' });
    // Dropped above the pinned task, or right under it: first of the unpinned
    expect(dropNeighbours(list, 0, moving, group)).toEqual({ beforeId: 'x' });
    expect(dropNeighbours(list, 1, moving, group)).toEqual({ beforeId: 'x' });
    expect(dropNeighbours(list, 2, moving, group)).toEqual({ afterId: 'x', beforeId: 'y' });
    expect(dropNeighbours(list, 3, moving, group)).toEqual({ afterId: 'y' });
  });

  it('never places against a task without a rank, or between ranks out of order', () => {
    const moving = task('m');
    expect(dropNeighbours([task('x', { manualRank: '' }), task('y', { manualRank: 'a2' })], 1, moving, group)).toEqual({ beforeId: 'y' });
    expect(dropNeighbours([task('x', { manualRank: 'a2' }), task('y', { manualRank: 'a2' })], 1, moving, group)).toEqual({ afterId: 'x' });
  });
});

describe('drag › handleDrop', () => {
  const actions = () => taskActions(state, { now: () => NOW });

  it('› sorted-board same-board drop is a no-op move', async () => {
    const plan = { kind: 'sorted', taskId: 'c', boardId: 'ops', sortMode: 'eta', anchorId: 'a' } as const;
    handleDrop(plan, { state, actions: actions(), now: () => NOW });
    await flush();
    // Nothing moves: the task goes back to its place
    expect(tasksApi.move).not.toHaveBeenCalled();
    expect(ids(state.boardView('ops', NOW).active)).toEqual(['a', 'b', 'c']);
    expect(state.snack?.message).toBe('This board sorts by ETA');
    expect(state.snack?.action?.label).toBe('Switch to manual');
  });

  it('Switch to manual makes the board manual, then puts the task where it was dropped', async () => {
    boardsApi.patch.mockImplementation(async (id: string, patch: Partial<Board>) => ({ ...board(id, 'Operations'), ...patch, version: 2 }));
    tasksApi.move.mockImplementation(async (id: string) => task(id, { manualRank: 'a1V', eta: at(30), version: 2 }));
    // c dropped just under a (the ETA order is a, b, c; the ranks are c a0, b a1, a a2)
    handleDrop({ kind: 'sorted', taskId: 'c', boardId: 'ops', sortMode: 'eta', anchorId: 'a' }, { state, actions: actions(), now: () => NOW });
    state.snack!.action!.run();
    await flush();
    await flush();
    expect(boardsApi.patch).toHaveBeenCalledWith('ops', { sortMode: 'manual', version: 1 });
    // In manual order (b a1, a a2) "under a" is the end
    expect(tasksApi.move).toHaveBeenCalledWith('c', { boardId: 'ops', afterId: 'a' });
    expect(state.boards.find((b) => b.id === 'ops')!.sortMode).toBe('manual');
    expect(state.snack?.message).toBe('Operations now sorts by manual order');
  });

  it('a move goes through the move action: neighbours sent, Undo offered across boards', async () => {
    tasksApi.move.mockImplementation(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, manualRank: 'a1V', version: 2 }));
    handleDrop({ kind: 'move', taskId: 'a', boardId: 'home', at: { afterId: 'm1', beforeId: 'm2' }, tucked: false }, { state, actions: actions(), now: () => NOW });
    // On screen at once, between its new neighbours
    expect(ids(state.boardView('home', NOW).active)).toEqual(['m1', 'a', 'm2', 'm3']);
    await flush();
    expect(tasksApi.move).toHaveBeenCalledWith('a', { boardId: 'home', afterId: 'm1', beforeId: 'm2' });
    expect(state.snack?.message).toBe('Moved Task a to Home');
    expect(state.snack?.action?.label).toBe('Undo');
  });
});
