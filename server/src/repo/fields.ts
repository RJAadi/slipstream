import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { FieldDef, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'field';

export function list(db: DatabaseSync): FieldDef[] {
  const stmt = db.prepare('SELECT * FROM field ORDER BY position');
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<FieldDef>(TABLE, row));
}

export function get(db: DatabaseSync, id: Id): FieldDef {
  const stmt = db.prepare('SELECT * FROM field WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Field', id);
  }

  return rowToObject<FieldDef>(TABLE, row);
}

export function insert(db: DatabaseSync, draft: Partial<FieldDef>, now: string): FieldDef {
  const id = ulid();
  const field: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    key: draft.key ?? 'untitled',
    label: draft.label ?? 'Untitled Field',
    type: draft.type ?? 'text',
    config: draft.config ?? {},
    builtin: draft.builtin ?? false,
    enabled: draft.enabled ?? true,
    position: draft.position ?? 0,
  };

  const row = objectToRow(TABLE, field);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO field (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<FieldDef>(TABLE, row);
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<FieldDef>,
  expectedVersion: number,
  now: string
): FieldDef {
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE field SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM field WHERE id = ?');
  stmt.run(id);
}
