import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { Template, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'template';

/** In the list's manual order. */
export function list(db: DatabaseSync): Template[] {
  const stmt = db.prepare('SELECT * FROM template ORDER BY position, name, id');
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Template>(TABLE, row));
}

export function get(db: DatabaseSync, id: Id): Template {
  const stmt = db.prepare('SELECT * FROM template WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Template', id);
  }

  return rowToObject<Template>(TABLE, row);
}

/** A new template goes to the end of the list unless `draft.position` says otherwise. */
export function insert(db: DatabaseSync, draft: Partial<Template>, now: string): Template {
  const id = ulid();
  const { next } = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM template').get() as { next: number };
  const template: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    name: draft.name ?? 'Untitled Template',
    boardId: draft.boardId ?? null,
    titlePattern: draft.titlePattern ?? null,
    defaults: draft.defaults ?? {},
    position: draft.position ?? next,
  };

  const row = objectToRow(TABLE, template);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO template (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<Template>(TABLE, row);
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<Template>,
  expectedVersion: number,
  now: string
): Template {
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE template SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM template WHERE id = ?');
  stmt.run(id);
}
