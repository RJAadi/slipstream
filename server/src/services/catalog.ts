/**
 * Catalog service: deletes of boards, sectors and fields that are in use.
 *
 * Each delete changes the tasks (and boards) that refer to the deleted row,
 * then deletes it, all in one transaction. After the commit it emits every
 * row it changed, then the delete, so clients see the new versions.
 */

import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Board, Id, Task } from '../../../shared/src/types.ts';
import type { Clock } from '../scheduler/clock.ts';
import { tx } from '../db/db.ts';
import { NotFoundError } from '../repo/rows.ts';
import * as boardsRepo from '../repo/boards.ts';
import * as sectorsRepo from '../repo/sectors.ts';
import * as fieldsRepo from '../repo/fields.ts';
import * as tasksRepo from '../repo/tasks.ts';

export interface CatalogDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
  scheduler?: { poke(): void };
}

const iso = (clock: Clock) => new Date(clock.now()).toISOString();

/** Emits the changed rows, then the delete; tasks also wake the scheduler. */
function emitAfterCommit(
  { bus, scheduler }: CatalogDeps,
  changed: { tasks?: Task[]; boards?: Board[] },
  deleted: { entity: 'board' | 'sector' | 'field'; id: Id }
): void {
  for (const task of changed.tasks ?? []) bus.emit({ type: 'upsert', entity: 'task', data: task });
  for (const board of changed.boards ?? []) bus.emit({ type: 'upsert', entity: 'board', data: board });
  bus.emit({ type: 'delete', ...deleted });
  if (changed.tasks?.length) scheduler?.poke();
}

/**
 * Delete a sector and null out task.sectorId for tasks using it
 */
export function deleteSector(deps: CatalogDeps, id: Id): void {
  const { db, clock } = deps;
  const now = iso(clock);

  const tasks = tx(db, () => {
    const ids = (db.prepare('SELECT id FROM task WHERE sector_id = ?').all(id) as Array<{ id: Id }>).map((r) => r.id);
    db.prepare('UPDATE task SET sector_id = NULL, updated_at = ?, version = version + 1 WHERE sector_id = ?').run(
      now,
      id
    );
    sectorsRepo.remove(db, id);
    return ids.map((taskId) => tasksRepo.get(db, taskId));
  });

  emitAfterCommit(deps, { tasks }, { entity: 'sector', id });
}

/**
 * Delete a field and remove it from task.values and board field lists
 */
export function deleteField(deps: CatalogDeps, id: Id): void {
  const { db, clock } = deps;

  const field = fieldsRepo.get(db, id);
  if (field.builtin) {
    const error = new Error('Cannot delete built-in field') as any;
    error.statusCode = 400;
    error.code = 'builtin_field';
    throw error;
  }

  const now = iso(clock);

  const changed = tx(db, () => {
    const tasks: Id[] = [];
    for (const task of tasksRepo.list(db)) {
      if (task.values[id] !== undefined) {
        const { [id]: _removed, ...values } = task.values;
        db.prepare('UPDATE task SET "values" = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(
          JSON.stringify(values),
          now,
          task.id
        );
        tasks.push(task.id);
      }
    }

    const boards: Id[] = [];
    for (const board of boardsRepo.list(db)) {
      const faceFields = board.faceFields.filter((fid) => fid !== id);
      const cardFields = board.cardFields.filter((fid) => fid !== id);
      if (faceFields.length !== board.faceFields.length || cardFields.length !== board.cardFields.length) {
        db.prepare(
          'UPDATE board SET face_fields = ?, card_fields = ?, updated_at = ?, version = version + 1 WHERE id = ?'
        ).run(JSON.stringify(faceFields), JSON.stringify(cardFields), now, board.id);
        boards.push(board.id);
      }
    }

    fieldsRepo.remove(db, id);
    return {
      tasks: tasks.map((taskId) => tasksRepo.get(db, taskId)),
      boards: boards.map((boardId) => boardsRepo.get(db, boardId)),
    };
  });

  emitAfterCommit(deps, changed, { entity: 'field', id });
}

/** Whether board `id` is the one board on main, which there must always be. */
function isOnlyMain(boards: Board[], id: Id): boolean {
  const mains = boards.filter((b) => b.placement === 'main');
  return mains.length === 1 && mains[0].id === id;
}

function lastMainBoard(message: string): Error {
  const error = new Error(message) as any;
  error.statusCode = 400;
  error.code = 'last_main_board';
  return error;
}

/** Throws 400 last_main_board when moving board `id` to `placement` would leave no board on main. */
export function assertKeepsMainBoard(db: DatabaseSync, id: Id, placement: Board['placement'] | undefined): void {
  if (placement === 'standby' && isOnlyMain(boardsRepo.list(db), id)) {
    throw lastMainBoard('Cannot put the last main board on standby');
  }
}

/**
 * Delete a board, moving its tasks to `moveTasksTo`, or else to the trash.
 * Trashed tasks go to the first remaining board (task.board_id must name a
 * board); those already in the trash keep their trash time.
 */
export function deleteBoard(deps: CatalogDeps, id: Id, moveTasksTo: Id | null): void {
  const { db, clock } = deps;
  const boards = boardsRepo.list(db);
  const boardToDelete = boards.find((b) => b.id === id);

  if (!boardToDelete) {
    throw new NotFoundError('Board', id);
  }

  // Validate moveTasksTo if provided
  if (moveTasksTo) {
    if (moveTasksTo === id) {
      const error = new Error('Cannot move tasks to the board being deleted') as any;
      error.statusCode = 400;
      error.code = 'invalid_move_target';
      throw error;
    }
    if (!boards.some((b) => b.id === moveTasksTo)) {
      throw new NotFoundError('Board', moveTasksTo);
    }
  }

  // Check if this is the last main board
  if (isOnlyMain(boards, id)) throw lastMainBoard('Cannot delete last main board');

  const now = iso(clock);

  const tasks = tx(db, () => {
    const ids = tasksRepo.list(db, { scope: 'all', boardId: id }).map((t) => t.id);
    if (moveTasksTo) {
      db.prepare('UPDATE task SET board_id = ?, updated_at = ?, version = version + 1 WHERE board_id = ?').run(
        moveTasksTo,
        now,
        id
      );
    } else {
      const targetBoard = boards.find((b) => b.id !== id);
      if (!targetBoard) throw new Error('Cannot delete last board');
      db.prepare(
        `UPDATE task SET board_id = ?, trashed_at = COALESCE(trashed_at, ?), updated_at = ?, version = version + 1
         WHERE board_id = ?`
      ).run(targetBoard.id, now, now, id);
    }

    boardsRepo.remove(db, id);
    return ids.map((taskId) => tasksRepo.get(db, taskId));
  });

  emitAfterCommit(deps, { tasks }, { entity: 'board', id });
}
