/**
 * Catalog service: board, sector, field, and template operations
 * Handles cascading deletes and in-use logic
 */

import type { DatabaseSync } from '../db/db.ts';
import type { Board, Sector, FieldDef, Template, Id } from '../../../shared/src/types.ts';
import type { Clock } from '../scheduler/clock.ts';
import * as boardsRepo from '../repo/boards.ts';
import * as sectorsRepo from '../repo/sectors.ts';
import * as fieldsRepo from '../repo/fields.ts';
import * as templatesRepo from '../repo/templates.ts';
import * as tasksRepo from '../repo/tasks.ts';

/**
 * Delete a sector and null out task.sectorId for tasks using it
 */
export function deleteSector(db: DatabaseSync, id: Id, clock: Clock): void {
  // Null out sectorId in tasks
  const now = new Date(clock.now()).toISOString();
  db.prepare('UPDATE task SET sector_id = NULL, updated_at = ?, version = version + 1 WHERE sector_id = ?')
    .run(now, id);

  // Delete the sector
  sectorsRepo.remove(db, id);
}

/**
 * Delete a field and remove it from task.values and board field lists
 */
export function deleteField(db: DatabaseSync, id: Id, clock: Clock): void {
  const now = new Date(clock.now()).toISOString();

  // Remove field from task.values
  const tasks = tasksRepo.list(db);
  for (const task of tasks) {
    if (task.values[id] !== undefined) {
      const newValues = { ...task.values };
      delete newValues[id];
      db.prepare('UPDATE task SET "values" = ?, updated_at = ?, version = version + 1 WHERE id = ?')
        .run(JSON.stringify(newValues), now, task.id);
    }
  }

  // Remove field from board faceFields and cardFields
  const boards = boardsRepo.list(db);
  for (const board of boards) {
    let changed = false;
    const newFaceFields = board.faceFields.filter(fid => fid !== id);
    const newCardFields = board.cardFields.filter(fid => fid !== id);

    if (newFaceFields.length !== board.faceFields.length || newCardFields.length !== board.cardFields.length) {
      changed = true;
    }

    if (changed) {
      db.prepare('UPDATE board SET face_fields = ?, card_fields = ?, updated_at = ?, version = version + 1 WHERE id = ?')
        .run(JSON.stringify(newFaceFields), JSON.stringify(newCardFields), now, board.id);
    }
  }

  // Delete the field
  fieldsRepo.remove(db, id);
}

/**
 * Delete a board, optionally moving tasks to another board or trashing them
 */
export function deleteBoard(db: DatabaseSync, id: Id, moveTasksTo: Id | null, clock: Clock): void {
  const boards = boardsRepo.list(db);
  const boardToDelete = boards.find(b => b.id === id);

  if (!boardToDelete) {
    throw new Error('Board not found');
  }

  // Check if this is the last main board
  if (boardToDelete.placement === 'main') {
    const mainBoards = boards.filter(b => b.placement === 'main');
    if (mainBoards.length === 1) {
      const error = new Error('Cannot delete last main board') as any;
      error.code = 'last_main_board';
      throw error;
    }
  }

  const now = new Date(clock.now()).toISOString();

  if (moveTasksTo) {
    // Move tasks to target board
    db.prepare('UPDATE task SET board_id = ?, updated_at = ?, version = version + 1 WHERE board_id = ?')
      .run(moveTasksTo, now, id);
  } else {
    // Trash tasks: mark as trashed and move to first remaining board (FK constraint requires board_id)
    const remainingBoards = boards.filter(b => b.id !== id);
    if (remainingBoards.length === 0) {
      throw new Error('Cannot delete last board');
    }
    const targetBoard = remainingBoards[0];
    db.prepare('UPDATE task SET board_id = ?, trashed_at = ?, updated_at = ?, version = version + 1 WHERE board_id = ? AND trashed_at IS NULL')
      .run(targetBoard.id, now, now, id);
  }

  // Delete the board
  boardsRepo.remove(db, id);
}
