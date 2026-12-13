import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { Alarm, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'alarm';

export function list(db: DatabaseSync): Alarm[] {
  const stmt = db.prepare('SELECT * FROM alarm ORDER BY created_at');
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Alarm>(TABLE, row));
}

export function get(db: DatabaseSync, id: Id): Alarm {
  const stmt = db.prepare('SELECT * FROM alarm WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Alarm', id);
  }

  return rowToObject<Alarm>(TABLE, row);
}

export function insert(db: DatabaseSync, draft: Partial<Alarm>, now: string): Alarm {
  const id = ulid();
  const alarm: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    taskId: draft.taskId!,
    kind: draft.kind ?? 'at',
    offsetMs: draft.offsetMs ?? null,
    at: draft.at ?? null,
    firedAt: draft.firedAt ?? null,
    acknowledgedAt: draft.acknowledgedAt ?? null,
    repeatEveryMs: draft.repeatEveryMs ?? null,
  };

  const row = objectToRow(TABLE, alarm);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO alarm (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<Alarm>(TABLE, row);
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<Alarm>,
  expectedVersion: number,
  now: string
): Alarm {
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE alarm SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM alarm WHERE id = ?');
  stmt.run(id);
}
