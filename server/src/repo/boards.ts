import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { Board, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'board';

export function list(db: DatabaseSync): Board[] {
  const stmt = db.prepare('SELECT * FROM board ORDER BY position');
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Board>(TABLE, row));
}

export function get(db: DatabaseSync, id: Id): Board {
  const stmt = db.prepare('SELECT * FROM board WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Board', id);
  }

  return rowToObject<Board>(TABLE, row);
}

export function insert(db: DatabaseSync, draft: Partial<Board>, now: string): Board {
  const id = ulid();
  const board: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    name: draft.name ?? 'Untitled Board',
    code: draft.code ?? null,
    position: draft.position ?? 0,
    placement: draft.placement ?? 'main',
    sortMode: draft.sortMode ?? 'eta',
    faceFields: draft.faceFields ?? [],
    cardFields: draft.cardFields ?? [],
    overdueFirst: draft.overdueFirst ?? false,
    landedLingerMs: draft.landedLingerMs ?? null,
    dueSoonWindowMs: draft.dueSoonWindowMs ?? null,
    notifyAtEta: draft.notifyAtEta ?? null,
  };

  const row = objectToRow(TABLE, board);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO board (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<Board>(TABLE, row);
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<Board>,
  expectedVersion: number,
  now: string
): Board {
  // Check current version
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  // Build update
  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE board SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM board WHERE id = ?');
  stmt.run(id);
}
