import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '@slipstream/shared';
import { AppState } from '../src/lib/state.svelte.ts';
import {
  computeDropIndex,
  dropNeighbours,
  orderWithDrop,
  planDrop,
  sortGroup,
  withPlaceholder,
} from '../src/dnd/plan.ts';
import { NOW, boardsBootstrap, task } from './fixtures/boards.ts';

const ids = (list: Task[]) => list.map((t) => t.id);

let state: AppState;

beforeEach(() => {
  state = new AppState(boardsBootstrap());
});

/** A board's active tasks in display order, without the dragged one. */
const listOf = (boardId: string, without: string) => state.boardView(boardId, NOW).active.filter((t) => t.id !== without);

describe('plan › computeDropIndex', () => {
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

describe('plan › withPlaceholder', () => {
  it('puts the gap at the index among the strips that stay, keeping the dragged one (hidden) in place', () => {
    expect(withPlaceholder(['a', 'b', 'c'], 'b', 0)).toEqual(['ph', 'a', 'b', 'c']);
    expect(withPlaceholder(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'ph', 'b', 'c']);
    expect(withPlaceholder(['a', 'b', 'c'], 'b', 2)).toEqual(['a', 'b', 'c', 'ph']);
    // Another board's list: no strip of it is being dragged
    expect(withPlaceholder(['x', 'y'], 'b', 1)).toEqual(['x', 'ph', 'y']);
    expect(withPlaceholder([], 'b', 0)).toEqual(['ph']);
  });
});

describe('plan › planDrop', () => {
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
    // c is last by ETA; dropped on top of its own ETA-sorted board: it goes back, the drop index kept for Switch to manual
    expect(plan('c', 'ops', 0)).toEqual({ kind: 'sorted', taskId: 'c', boardId: 'ops', sortMode: 'eta', index: 0 });
    expect(plan('c', 'ops', 1)).toMatchObject({ kind: 'sorted', index: 1 });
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

describe('plan › orderWithDrop', () => {
  it('is the order on screen with the task taken out and put in at the drop index', () => {
    // Operations shows a, b, c (by ETA); its ranks say c, b, a
    const shown = ids(state.boardView('ops', NOW).active);
    expect(shown).toEqual(['a', 'b', 'c']);
    expect(orderWithDrop(shown, 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(orderWithDrop(shown, 'c', 1)).toEqual(['a', 'c', 'b']);
    expect(orderWithDrop(shown, 'a', 2)).toEqual(['b', 'c', 'a']);
    // Past the end (the list got shorter meanwhile): last
    expect(orderWithDrop(shown, 'a', 9)).toEqual(['b', 'c', 'a']);
    // Not on screen any more (it went holding, say): put in all the same
    expect(orderWithDrop(['a', 'b'], 'c', 1)).toEqual(['a', 'c', 'b']);
  });
});

describe('plan › dropNeighbours', () => {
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
