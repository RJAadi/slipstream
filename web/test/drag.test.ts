import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { get: vi.fn(), move: vi.fn() },
      boards: { get: vi.fn(), patch: vi.fn(), manualOrder: vi.fn() },
    },
  };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { taskActions } from '../src/lib/actions.ts';
import { handleDrop } from '../src/dnd/drag.ts';
import { NOW, boardsBootstrap, manualOrderAnswer, task } from './fixtures/boards.ts';

const tasksApi = api.tasks as unknown as Record<string, ReturnType<typeof vi.fn>>;
const boardsApi = api.boards as unknown as Record<string, ReturnType<typeof vi.fn>>;

const flush = () => new Promise((r) => setTimeout(r, 0));
const ids = (list: Task[]) => list.map((t) => t.id);

let state: AppState;

beforeEach(() => {
  vi.clearAllMocks();
  state = new AppState(boardsBootstrap());
});

describe('drag › handleDrop', () => {
  const deps = () => ({ state, actions: taskActions(state, { now: () => NOW }), now: () => NOW });

  it('› sorted-board same-board drop is a no-op move', async () => {
    handleDrop({ kind: 'sorted', taskId: 'c', boardId: 'ops', sortMode: 'eta', index: 1 }, deps());
    await flush();
    // Nothing moves: the task goes back to its place
    expect(tasksApi.move).not.toHaveBeenCalled();
    expect(boardsApi.manualOrder).not.toHaveBeenCalled();
    expect(ids(state.boardView('ops', NOW).active)).toEqual(['a', 'b', 'c']);
    expect(state.snack?.message).toBe('This board sorts by ETA');
    expect(state.snack?.action?.label).toBe('Switch to manual');
  });

  it('Switch to manual keeps the order on screen, with the task where it was dropped, in one call', async () => {
    boardsApi.manualOrder.mockImplementation(async (id: string, order: string[]) => manualOrderAnswer(state, id, order));
    // On screen a, b, c (by ETA; the ranks say c, b, a); c dropped just under a
    handleDrop({ kind: 'sorted', taskId: 'c', boardId: 'ops', sortMode: 'eta', index: 1 }, deps());
    state.snack!.action!.run();
    await flush();
    await flush();
    expect(boardsApi.manualOrder).toHaveBeenCalledTimes(1);
    expect(boardsApi.manualOrder).toHaveBeenCalledWith('ops', ['a', 'c', 'b']);
    // That call is the whole switch: no board patch, no move after it
    expect(boardsApi.patch).not.toHaveBeenCalled();
    expect(tasksApi.move).not.toHaveBeenCalled();
    expect(state.boards.find((b) => b.id === 'ops')!.sortMode).toBe('manual');
    expect(ids(state.boardView('ops', NOW).active)).toEqual(['a', 'c', 'b']);
    expect(state.snack?.message).toBe('Operations now sorts by manual order');
  });

  it('a refused Switch to manual leaves the board sorted as it was', async () => {
    boardsApi.manualOrder.mockRejectedValue(Object.assign(new Error('invalid_order'), { status: 400, code: 'invalid_order' }));
    handleDrop({ kind: 'sorted', taskId: 'c', boardId: 'ops', sortMode: 'eta', index: 0 }, deps());
    state.snack!.action!.run();
    await flush();
    await flush();
    expect(state.boards.find((b) => b.id === 'ops')!.sortMode).toBe('eta');
    expect(ids(state.boardView('ops', NOW).active)).toEqual(['a', 'b', 'c']);
    expect(state.snack?.message).toBe('Couldn’t switch to manual order');
  });

  it('a move goes through the move action: neighbours sent, Undo offered across boards', async () => {
    tasksApi.move.mockImplementation(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, manualRank: 'a1V', version: 2 }));
    handleDrop({ kind: 'move', taskId: 'a', boardId: 'home', at: { afterId: 'm1', beforeId: 'm2' }, tucked: false }, deps());
    // On screen at once, between its new neighbours
    expect(ids(state.boardView('home', NOW).active)).toEqual(['m1', 'a', 'm2', 'm3']);
    await flush();
    expect(tasksApi.move).toHaveBeenCalledWith('a', { boardId: 'home', afterId: 'm1', beforeId: 'm2' });
    expect(state.snack?.message).toBe('Moved Task a to Home');
    expect(state.snack?.action?.label).toBe('Undo');
  });
});
