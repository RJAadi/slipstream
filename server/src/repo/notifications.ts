import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { Notification, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'notification';

export function list(db: DatabaseSync): Notification[] {
  const stmt = db.prepare('SELECT * FROM notification ORDER BY created_at DESC');
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Notification>(TABLE, row));
}

/** Newest first, at most `limit` rows. */
export function listRecent(db: DatabaseSync, limit: number): Notification[] {
  const stmt = db.prepare('SELECT * FROM notification ORDER BY created_at DESC, id DESC LIMIT ?');
  const rows = stmt.all(limit) as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Notification>(TABLE, row));
}

export function listUnacknowledged(db: DatabaseSync): Notification[] {
  const stmt = db.prepare(
    'SELECT * FROM notification WHERE acknowledged_at IS NULL ORDER BY created_at DESC'
  );
  const rows = stmt.all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Notification>(TABLE, row));
}

export function hasDedupeKey(db: DatabaseSync, dedupeKey: string): boolean {
  const stmt = db.prepare('SELECT 1 FROM notification WHERE dedupe_key = ?');
  return stmt.get(dedupeKey) !== undefined;
}

export function get(db: DatabaseSync, id: Id): Notification {
  const stmt = db.prepare('SELECT * FROM notification WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Notification', id);
  }

  return rowToObject<Notification>(TABLE, row);
}

export function insert(db: DatabaseSync, draft: Partial<Notification>, now: string): Notification {
  const id = ulid();
  const notification: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    taskId: draft.taskId ?? null,
    alarmId: draft.alarmId ?? null,
    level: draft.level ?? 0,
    message: draft.message ?? '',
    late: draft.late ?? false,
    acknowledgedAt: draft.acknowledgedAt ?? null,
    deliveries: draft.deliveries ?? {},
  };

  const row = objectToRow(TABLE, notification);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO notification (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<Notification>(TABLE, row);
}

export function insertDeduped(
  db: DatabaseSync,
  draft: Partial<Notification> & { dedupeKey: string },
  now: string
): Notification | null {
  const id = ulid();
  const notification: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    taskId: draft.taskId ?? null,
    alarmId: draft.alarmId ?? null,
    level: draft.level ?? 0,
    message: draft.message ?? '',
    late: draft.late ?? false,
    acknowledgedAt: draft.acknowledgedAt ?? null,
    deliveries: draft.deliveries ?? {},
    dedupeKey: draft.dedupeKey,
  };

  const row = objectToRow(TABLE, notification);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  try {
    const stmt = db.prepare(`INSERT INTO notification (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
    stmt.run(...(values as any[]));
    return rowToObject<Notification>(TABLE, row);
  } catch (error) {
    // Check if it's a unique constraint violation
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      return null;
    }
    throw error;
  }
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<Notification>,
  expectedVersion: number,
  now: string
): Notification {
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE notification SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM notification WHERE id = ?');
  stmt.run(id);
}
