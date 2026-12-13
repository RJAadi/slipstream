/**
 * Board service: writes to a board that rank its tasks too.
 */

import { generateNKeysBetween } from 'fractional-indexing';
import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Board, Id, Task } from '../../../shared/src/types.ts';
import type { Clock } from '../scheduler/clock.ts';
import { tx } from '../db/db.ts';
import * as boardsRepo from '../repo/boards.ts';
import * as tasksRepo from '../repo/tasks.ts';

export interface BoardServiceDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
}

/** By manual rank, then age, so equal ranks keep one order. */
function byRank(a: Task, b: Task): number {
  if (a.manualRank !== b.manualRank) return a.manualRank < b.manualRank ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

function invalidOrder(): Error {
  const error = new Error('Invalid order: ids must be distinct open tasks on this board') as any;
  error.statusCode = 400;
  error.code = 'invalid_order';
  return error;
}

/**
 * Make a board manual with its open (not archived, not trashed) tasks in the
 * order given, top first: they get fresh, strictly increasing ranks, and the
 * board's open tasks not listed (holding or landed ones, or one created
 * meanwhile) follow in their rank order. So a board switched to manual keeps
 * the order it showed. All in one transaction; an id that is unknown,
 * repeated, or not open on this board is 400 `invalid_order` and changes
 * nothing.
 *
 * After the commit it emits each task whose rank changed, then the board, so
 * a client never sees the board manual with the old ranks.
 */
export function setManualOrder(deps: BoardServiceDeps, boardId: Id, ids: Id[]): { board: Board; tasks: Task[] } {
  const { db, bus, clock } = deps;
  const now = new Date(clock.now()).toISOString();

  const result = tx(db, () => {
    const board = boardsRepo.get(db, boardId);
    const open = tasksRepo.list(db, { scope: 'board', boardId });
    const byId = new Map(open.map((t) => [t.id, t]));
    if (new Set(ids).size !== ids.length || !ids.every((id) => byId.has(id))) throw invalidOrder();

    const listed = new Set(ids);
    const order = [...ids.map((id) => byId.get(id)!), ...open.filter((t) => !listed.has(t.id)).sort(byRank)];
    const ranks = generateNKeysBetween(null, null, order.length);

    const updated = board.sortMode === 'manual' ? board : boardsRepo.update(db, boardId, { sortMode: 'manual' }, board.version, now);
    const tasks: Task[] = [];
    order.forEach((task, i) => {
      if (task.manualRank !== ranks[i]) tasks.push(tasksRepo.update(db, task.id, { manualRank: ranks[i] }, task.version, now));
    });
    return { board: updated, tasks, boardChanged: updated !== board };
  });

  for (const task of result.tasks) bus.emit({ type: 'upsert', entity: 'task', data: task });
  if (result.boardChanged) bus.emit({ type: 'upsert', entity: 'board', data: result.board });
  return { board: result.board, tasks: result.tasks };
}
