import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { Sector, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'sector';

export function list(db: DatabaseSync): Sector[] {
  const stmt = db.prepare('SELECT * FROM sector ORDER BY position');
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Sector>(TABLE, row));
}

export function get(db: DatabaseSync, id: Id): Sector {
  const stmt = db.prepare('SELECT * FROM sector WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Sector', id);
  }

  return rowToObject<Sector>(TABLE, row);
}

export function insert(db: DatabaseSync, draft: Partial<Sector>, now: string): Sector {
  const id = ulid();
  const sector: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    name: draft.name ?? 'Untitled Sector',
    color: draft.color ?? 'blue',
    icon: draft.icon ?? null,
    position: draft.position ?? 0,
  };

  const row = objectToRow(TABLE, sector);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO sector (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<Sector>(TABLE, row);
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<Sector>,
  expectedVersion: number,
  now: string
): Sector {
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE sector SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM sector WHERE id = ?');
  stmt.run(id);
}
