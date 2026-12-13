import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppState } from '../src/lib/state.svelte.ts';
import type { Board, Bootstrap, ServerEvent, Task } from '@slipstream/shared';

// Mock the API module
vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal() as any;
  return {
    ...actual,
    api: {
      tasks: {
        get: vi.fn(),
        patch: vi.fn(),
      },
      boards: {
        get: vi.fn(),
        patch: vi.fn(),
      },
    },
  };
});

import { api } from '../src/lib/api.ts';

describe('state.test.ts', () => {
  let state: AppState;
  let mockBootstrap: Bootstrap;

  beforeEach(() => {
    mockBootstrap = {
      serverTime: new Date().toISOString(),
      version: '0.1.0',
      boards: [],
      sectors: [],
      fields: [],
      tasks: [],
      alarms: [],
      templates: [],
      channels: [],
      settings: {} as any,
      notifications: [],
      auth: { required: false, exposedWithoutPasscode: false },
    };
    state = new AppState(mockBootstrap);
    vi.clearAllMocks();
  });

  it('apply upsert/delete/reset', () => {
    // Upsert a task
    const task: Task = {
      id: 'task1',
      boardId: 'board1',
      title: 'Test',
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
      owner: 'test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 1,
    };

    const upsertEvent: ServerEvent = {
      type: 'upsert',
      entity: 'task',
      data: task,
    };

    state.apply(upsertEvent);
    expect(state.tasksById.get('task1')).toEqual(task);

    // Delete the task
    const deleteEvent: ServerEvent = {
      type: 'delete',
      entity: 'task',
      id: 'task1',
    };

    state.apply(deleteEvent);
    expect(state.tasksById.has('task1')).toBe(false);

    // Reset
    state.tasksById.set('task2', { ...task, id: 'task2' });
    const resetEvent: ServerEvent = { type: 'reset' };
    state.apply(resetEvent);
    expect(state.needsBootstrap).toBe(true);
  });

  it('optimistic 409 refetches and reverts', async () => {
    const task: Task = {
      id: 'task1',
      boardId: 'board1',
      title: 'Original',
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
      owner: 'test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 1,
    };

    state.tasks.push(task);

    // Mock API to return 409
    const updatedTask = { ...task, title: 'Server Version', version: 2 };
    const mockError = { status: 409, code: 'version_conflict', current: 2 };
    Object.setPrototypeOf(mockError, Error.prototype);
    (mockError as any).name = 'ApiError';

    vi.mocked(api.tasks.patch).mockRejectedValueOnce(mockError);
    vi.mocked(api.tasks.get).mockResolvedValueOnce(updatedTask);

    // Try optimistic update
    await state.optimistic('task1', (t) => {
      t.title = 'Optimistic Update';
    }, () => api.tasks.patch('task1', { title: 'Optimistic Update', version: 1 }));

    // The optimistic change should be reverted and replaced with server version
    expect(state.tasksById.get('task1')?.title).toBe('Server Version');
    expect(state.snackbarMessage).toBe('Updated elsewhere — refreshed');
  });

  it('reload replaces the data and clears the re-bootstrap flag', () => {
    state.apply({ type: 'reset' });
    expect(state.needsBootstrap).toBe(true);

    state.reload({ ...mockBootstrap, boards: [board()], version: '0.2.0' });

    expect(state.needsBootstrap).toBe(false);
    expect(state.version).toBe('0.2.0');
    expect(state.boards.map((b) => b.id)).toEqual(['board1']);
  });

  it('patchBoard applies the change at once and sends the version', async () => {
    state.boards.push(board());
    let settle!: (b: Board) => void;
    vi.mocked(api.boards.patch).mockReturnValueOnce(new Promise((r) => (settle = r)));

    const done = state.patchBoard('board1', { sortMode: 'eta' });

    expect(state.boards[0].sortMode).toBe('eta');
    expect(api.boards.patch).toHaveBeenCalledWith('board1', { sortMode: 'eta', version: 3 });
    settle({ ...board(), sortMode: 'eta', version: 4 });
    await done;
    expect(state.boards[0].version).toBe(4);
  });

  it('patchBoard puts the board back when the server refuses', async () => {
    state.boards.push(board());
    vi.mocked(api.boards.patch).mockRejectedValueOnce(new Error('offline'));

    await state.patchBoard('board1', { placement: 'standby' });

    expect(state.boards[0].placement).toBe('main');
    expect(state.snackbarMessage).toBe('Couldn’t save that change');
  });
});

function board(): Board {
  return {
    id: 'board1',
    owner: 'test',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    version: 3,
    name: 'Operations',
    code: 'OPS',
    position: 0,
    placement: 'main',
    sortMode: 'blend',
    faceFields: [],
    cardFields: [],
    overdueFirst: true,
    landedLingerMs: null,
    dueSoonWindowMs: null,
    notifyAtEta: null,
  };
}
