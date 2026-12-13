import { ulid } from 'ulid';
import type { DatabaseSync } from '../db/db.ts';
import type { Task, Id } from '../../../shared/src/types.ts';
import { rowToObject, objectToRow, buildSetClause, NotFoundError, VersionConflictError } from './rows.ts';

const TABLE = 'task';

export interface TaskFilter {
  scope: 'board' | 'archive' | 'trash' | 'all';
  q?: string;
  boardId?: Id;
}

export function list(db: DatabaseSync, filter?: TaskFilter): Task[] {
  let sql = 'SELECT * FROM task WHERE 1=1';
  const params: unknown[] = [];

  if (filter) {
    // Apply scope filter
    if (filter.scope === 'board') {
      sql += ' AND archived_at IS NULL AND trashed_at IS NULL';
    } else if (filter.scope === 'archive') {
      sql += ' AND archived_at IS NOT NULL AND trashed_at IS NULL';
    } else if (filter.scope === 'trash') {
      sql += ' AND trashed_at IS NOT NULL';
    }
    // 'all' scope has no additional filter

    // Apply board filter
    if (filter.boardId) {
      sql += ' AND board_id = ?';
      params.push(filter.boardId);
    }

    // Apply search query (case-insensitive LIKE on title and notes)
    if (filter.q) {
      sql += ' AND (title LIKE ? OR notes LIKE ?)';
      const searchPattern = `%${filter.q}%`;
      params.push(searchPattern, searchPattern);
    }
  }

  sql += ' ORDER BY created_at DESC';

  const stmt = db.prepare(sql);
  const rows = stmt.all(...(params as any[])) as Record<string, unknown>[];
  return rows.map((row) => rowToObject<Task>(TABLE, row));
}

export function get(db: DatabaseSync, id: Id): Task {
  const stmt = db.prepare('SELECT * FROM task WHERE id = ?');
  const row = stmt.get(id) as Record<string, unknown> | undefined;

  if (!row) {
    throw new NotFoundError('Task', id);
  }

  return rowToObject<Task>(TABLE, row);
}

export function insert(db: DatabaseSync, draft: Partial<Task>, now: string): Task {
  const id = ulid();
  const task: Record<string, unknown> = {
    id,
    owner: 'local',
    createdAt: now,
    updatedAt: now,
    version: 1,
    boardId: draft.boardId!,
    title: draft.title ?? 'Untitled Task',
    sectorId: draft.sectorId ?? null,
    link: draft.link ?? null,
    notes: draft.notes ?? null,
    eta: draft.eta ?? null,
    etaMode: draft.etaMode ?? 'eta',
    timerDurationMs: draft.timerDurationMs ?? null,
    dueSoonWindowMs: draft.dueSoonWindowMs ?? null,
    notifyAtEta: draft.notifyAtEta ?? null,
    priority: draft.priority ?? 1,
    status: draft.status ?? 'todo',
    pinned: draft.pinned ?? false,
    holdUntil: draft.holdUntil ?? null,
    manualRank: draft.manualRank ?? '',
    ackLevel: draft.ackLevel ?? 0,
    ackAt: draft.ackAt ?? null,
    landedAt: draft.landedAt ?? null,
    archivedAt: draft.archivedAt ?? null,
    trashedAt: draft.trashedAt ?? null,
    values: draft.values ?? {},
    checklist: draft.checklist ?? [],
    repeat: draft.repeat ?? null,
    repeatParentId: draft.repeatParentId ?? null,
    timeTracked: draft.timeTracked ?? { runningSince: null, accumulatedMs: 0 },
  };

  const row = objectToRow(TABLE, task);
  const columns = Object.keys(row);
  const quotedColumns = columns.map((col) => `"${col}"`);
  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => row[col]);

  const stmt = db.prepare(`INSERT INTO task (${quotedColumns.join(', ')}) VALUES (${placeholders})`);
  stmt.run(...(values as any[]));

  return rowToObject<Task>(TABLE, row);
}

export function update(
  db: DatabaseSync,
  id: Id,
  patch: Partial<Task>,
  expectedVersion: number,
  now: string
): Task {
  const current = get(db, id);
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(current.version);
  }

  const updateData = { ...patch, updatedAt: now, version: expectedVersion + 1 };
  const { setClause, values } = buildSetClause(TABLE, updateData);

  const stmt = db.prepare(`UPDATE task SET ${setClause} WHERE id = ?`);
  stmt.run(...(values as any[]), id);

  return get(db, id);
}

export function remove(db: DatabaseSync, id: Id): void {
  const stmt = db.prepare('DELETE FROM task WHERE id = ?');
  stmt.run(id);
}
