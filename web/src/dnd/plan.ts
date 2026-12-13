/**
 * Where a dragged task goes (pure): the drop index under the pointer, the gap
 * in a board's list, and what a drop does. The pointer side is drag.ts.
 */

import type { Board, Id, SortMode, Task } from '@slipstream/shared';
import type { DropAt } from '../lib/actions.ts';
import type { AppState } from '../lib/state.svelte.ts';

/** The key in a board's list that stands for the placeholder gap. */
export const PLACEHOLDER = 'ph';

export interface ListRect {
  top: number;
  height: number;
}

/**
 * The index a drop at `y` takes among a list's strips (their layout boxes, top
 * to bottom): before the first strip whose middle is below the pointer.
 */
export function computeDropIndex(listRects: ListRect[], y: number): number {
  for (let i = 0; i < listRects.length; i++) {
    if (y < listRects[i].top + listRects[i].height / 2) return i;
  }
  return listRects.length;
}

/**
 * A board's list keys with the gap at `index` among the strips that stay: just
 * after the strip before it. The dragged strip keeps its key (it is hidden), so
 * its element survives the drag.
 */
export function withPlaceholder(keys: Id[], draggedId: Id | null, index: number): Id[] {
  const out: Id[] = [];
  let staying = 0;
  if (index <= 0) out.push(PLACEHOLDER);
  for (const key of keys) {
    out.push(key);
    if (key === draggedId) continue;
    staying++;
    if (staying === index) out.push(PLACEHOLDER);
  }
  if (index > staying) out.push(PLACEHOLDER);
  return out;
}

/**
 * The part of a board's order a task can't leave whatever its rank: pinned
 * tasks first, then (when the board puts them first) overdue ones.
 */
export function sortGroup(state: AppState, board: Board, now: number): (t: Task) => string {
  return (t) => `${t.pinned ? 1 : 0}${board.overdueFirst && state.attentionOf(t, now).level === 3 ? 1 : 0}`;
}

/**
 * The neighbours to place a task between, for a drop at `index` in a manual
 * board's `list` (display order, without the task). Only tasks of the task's
 * own group count, so a drop past the pinned tasks lands first among the rest.
 * Tasks never ranked can't be placed against; ranks out of order keep `after`.
 */
export function dropNeighbours(list: Task[], index: number, task: Task, groupOf: (t: Task) => string): DropAt {
  const group = groupOf(task);
  const peers: Task[] = [];
  let above = 0;
  list.forEach((t, i) => {
    if (!t.manualRank || groupOf(t) !== group) return;
    peers.push(t);
    if (i < index) above++;
  });
  const after = peers[above - 1];
  let before: Task | undefined = peers[above];
  if (after && before && !(after.manualRank < before.manualRank)) before = undefined;
  return { ...(after && { afterId: after.id }), ...(before && { beforeId: before.id }) };
}

/**
 * The manual order for a sorted board that a task was dropped on: the order on
 * screen (`shown`, top first), with the task taken out and put in at `index`
 * (an index among the others; past the end is last).
 */
export function orderWithDrop(shown: Id[], taskId: Id, index: number): Id[] {
  const order = shown.filter((id) => id !== taskId);
  order.splice(Math.min(Math.max(index, 0), order.length), 0, taskId);
  return order;
}

export type DropPlan =
  | { kind: 'none' }
  | { kind: 'move'; taskId: Id; boardId: Id; at: DropAt | null; tucked: boolean }
  /** Dropped elsewhere on its own sorted board: it goes back; Switch to manual puts it at `index`. */
  | { kind: 'sorted'; taskId: Id; boardId: Id; sortMode: SortMode; index: number };

export interface DropInput {
  task: Task;
  /** The board it was dropped on. */
  board: Board;
  /** That board's active tasks in display order, without the task. */
  list: Task[];
  /** Where in `list` it was dropped. */
  index: number;
  /** Where it was in that order before the drag, or -1 when it came from another board. */
  from: number;
  groupOf: (t: Task) => string;
  /** Dropped on the board's tucked header (at the end, as far as order goes). */
  tucked?: boolean;
}

/** What a drop does. */
export function planDrop({ task, board, list, index, from, groupOf, tucked = false }: DropInput): DropPlan {
  const same = task.boardId === board.id;
  if (same && index === from) return { kind: 'none' };
  const manual = board.sortMode === 'manual';
  if (same && !manual) return { kind: 'sorted', taskId: task.id, boardId: board.id, sortMode: board.sortMode, index };
  return { kind: 'move', taskId: task.id, boardId: board.id, at: manual ? dropNeighbours(list, index, task, groupOf) : null, tucked };
}
