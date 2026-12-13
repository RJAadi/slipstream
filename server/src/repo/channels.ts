import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { Channel, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'channel';

export function list(db: DatabaseSync): Channel[] {
  const stmt = db.prepare('SELECT * FROM channel ORDER BY created_at');
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Channel>(TABLE, row));
}

export function get(db: DatabaseSync, id: Id): Channel {
  const stmt = db.prepare('SELECT * FROM channel WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Channel', id);
  }

  return rowToObject<Channel>(TABLE, row);
}

export function findByType(db: DatabaseSync, type: Channel['type']): Channel | null {
  const stmt = db.prepare('SELECT * FROM channel WHERE type = ? ORDER BY created_at LIMIT 1');
  const row = stmt.get(type) as Record<string, unknown> | undefined;
  return row ? rowToObject<Channel>(TABLE, row) : null;
}

export function insert(db: DatabaseSync, draft: Partial<Channel>, now: string): Channel {
  const id = ulid();
  const channel: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    type: 'ntfy',
    enabled: draft.enabled ?? false,
    config: draft.config ?? {
      server: 'https://ntfy.sh',
      topic: '',
      token: null,
      priorityMap: [2, 3, 4, 5],
    },
  };

  const row = objectToRow(TABLE, channel);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO channel (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<Channel>(TABLE, row);
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<Channel>,
  expectedVersion: number,
  now: string
): Channel {
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE channel SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM channel WHERE id = ?');
  stmt.run(id);
}
