import { describe, test, expect, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestDb, createISOTimestamp } from './helpers.ts';
import { openDb, migrate, SCHEMA_VERSION, type DatabaseSync } from '../src/db/db.ts';
import * as boards from '../src/repo/boards.ts';
import * as tasks from '../src/repo/tasks.ts';
import * as notifications from '../src/repo/notifications.ts';
import * as settings from '../src/repo/settings.ts';
import * as templates from '../src/repo/templates.ts';
import { VersionConflictError } from '../src/repo/rows.ts';
import type { Task, RepeatRule } from '../../shared/src/types.ts';

describe('Database and repositories', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = createTestDb();
  });

  test('migrate is idempotent', () => {
    const db2 = openDb(':memory:');
    const v1 = migrate(db2);
    const v2 = migrate(db2);
    expect(v1).toBe(SCHEMA_VERSION);
    expect(v2).toBe(v1);
  });

  test('a schema-1 database file migrates to 2, its templates in list order', () => {
    const dir = mkdtempSync(join(tmpdir(), 'slipstream-migrate-'));
    const file = join(dir, 'slipstream.db');
    try {
      // The file as schema 1 left it: 001 applied and recorded, templates listed by name.
      const old = openDb(file);
      old.exec(readFileSync(new URL('../src/db/migrations/001_init.sql', import.meta.url), 'utf8'));
      old.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)').run(createISOTimestamp());
      const insert = old.prepare(
        "INSERT INTO template (id, owner, created_at, updated_at, version, name, board_id, title_pattern, defaults) VALUES (?, 'local', ?, ?, 1, ?, NULL, NULL, '{}')"
      );
      const now = createISOTimestamp();
      for (const [id, name] of [['01C', 'Weekly review'], ['01A', 'Standup'], ['01B', 'Change request']]) {
        insert.run(id, now, now, name);
      }
      old.close();

      const db2 = openDb(file);
      expect(migrate(db2)).toBe(SCHEMA_VERSION);
      const versions = db2.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
      expect(versions.map((v) => v.version)).toEqual(
        Array.from({ length: SCHEMA_VERSION }, (_, i) => i + 1)
      );
      expect(templates.list(db2).map((t) => [t.name, t.position])).toEqual([
        ['Change request', 0],
        ['Standup', 1],
        ['Weekly review', 2],
      ]);
      // Migrating again changes nothing.
      expect(migrate(db2)).toBe(2);
      db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('task round-trips JSON columns', () => {
    const now = createISOTimestamp();

    // Create a board first (required by foreign key)
    const board = boards.insert(
      db,
      { name: 'Test Board', placement: 'main', position: 0 },
      now
    );

    const repeatRule: RepeatRule = {
      freq: 'day',
      interval: 1,
      anchor: 'eta',
    };

    const taskDraft = {
      boardId: board.id,
      title: 'Test Task',
      values: { 'custom:1': 'test value', 'custom:2': 42 },
      checklist: [
        { id: 'check-1', text: 'Item 1', done: false },
        { id: 'check-2', text: 'Item 2', done: true },
      ],
      repeat: repeatRule,
      timeTracked: {
        runningSince: now,
        accumulatedMs: 5000,
      },
    };

    const inserted = tasks.insert(db, taskDraft, now);
    const retrieved = tasks.get(db, inserted.id);

    expect(retrieved.values).toEqual(taskDraft.values);
    expect(retrieved.checklist).toEqual(taskDraft.checklist);
    expect(retrieved.repeat).toEqual(taskDraft.repeat);
    expect(retrieved.timeTracked).toEqual(taskDraft.timeTracked);
  });

  test('update with stale version throws VersionConflictError and does not write', () => {
    const now = createISOTimestamp();

    const board = boards.insert(
      db,
      { name: 'Test Board', placement: 'main', position: 0 },
      now
    );

    const task = tasks.insert(
      db,
      { boardId: board.id, title: 'Original Title' },
      now
    );

    // First update succeeds
    tasks.update(db, task.id, { title: 'Updated Title' }, task.version, now);

    // Second update with stale version should throw
    expect(() => {
      tasks.update(db, task.id, { title: 'Stale Update' }, task.version, now);
    }).toThrow(VersionConflictError);

    // Verify the second update did not write
    const final = tasks.get(db, task.id);
    expect(final.title).toBe('Updated Title');
    expect(final.version).toBe(task.version + 1);
  });

  test('update writes only given keys', () => {
    const now = createISOTimestamp();

    const board = boards.insert(
      db,
      { name: 'Test Board', placement: 'main', position: 0 },
      now
    );

    const task = tasks.insert(
      db,
      {
        boardId: board.id,
        title: 'Original Title',
        notes: 'Original Notes',
        priority: 1,
      },
      now
    );

    // Update only the title
    tasks.update(db, task.id, { title: 'New Title' }, task.version, now);

    const updated = tasks.get(db, task.id);
    expect(updated.title).toBe('New Title');
    expect(updated.notes).toBe('Original Notes');
    expect(updated.priority).toBe(1);
  });

  test('insertDeduped returns null on duplicate key', () => {
    const now = createISOTimestamp();

    const board = boards.insert(
      db,
      { name: 'Test Board', placement: 'main', position: 0 },
      now
    );

    const task = tasks.insert(
      db,
      { boardId: board.id, title: 'Test Task' },
      now
    );

    const notification1 = notifications.insertDeduped(
      db,
      {
        taskId: task.id,
        level: 2,
        message: 'Test notification',
        late: false,
        dedupeKey: 'test-key-123',
      },
      now
    );

    expect(notification1).not.toBeNull();

    // Try to insert with the same dedupe key
    const notification2 = notifications.insertDeduped(
      db,
      {
        taskId: task.id,
        level: 2,
        message: 'Different message',
        late: false,
        dedupeKey: 'test-key-123',
      },
      now
    );

    expect(notification2).toBeNull();
  });

  test('settings.get merges defaults for missing keys', () => {
    // Start with empty settings
    const merged = settings.get(db);

    // Should have all default keys
    expect(merged.theme.preset).toBe('communication');
    expect(merged.display.density).toBe('normal');
    expect(merged.attention.dueSoonWindowMs).toBe(15 * 60 * 1000);
    expect(merged.cleanup.landedLingerMs).toBe(2 * 3600 * 1000);

    // Update just one setting
    settings.put(db, {
      ...merged,
      theme: { ...merged.theme, preset: 'teal' },
    });

    const afterUpdate = settings.get(db);
    expect(afterUpdate.theme.preset).toBe('teal');
    // Other defaults should still be present
    expect(afterUpdate.display.density).toBe('normal');
    expect(afterUpdate.attention.dueSoonWindowMs).toBe(15 * 60 * 1000);
  });

  test('list scope=board excludes archived and trashed', () => {
    const now = createISOTimestamp();
    const later = new Date(Date.now() + 1000).toISOString();

    const board = boards.insert(
      db,
      { name: 'Test Board', placement: 'main', position: 0 },
      now
    );

    // Create tasks with different states
    const activeTask = tasks.insert(
      db,
      { boardId: board.id, title: 'Active Task' },
      now
    );

    const archivedTask = tasks.insert(
      db,
      { boardId: board.id, title: 'Archived Task' },
      now
    );
    tasks.update(db, archivedTask.id, { archivedAt: later }, archivedTask.version, later);

    const trashedTask = tasks.insert(
      db,
      { boardId: board.id, title: 'Trashed Task' },
      now
    );
    tasks.update(db, trashedTask.id, { trashedAt: later }, trashedTask.version, later);

    // List with scope=board should only return active task
    const boardTasks = tasks.list(db, { scope: 'board', boardId: board.id });
    expect(boardTasks.length).toBe(1);
    expect(boardTasks[0].id).toBe(activeTask.id);

    // List with scope=all should return all tasks
    const allTasks = tasks.list(db, { scope: 'all', boardId: board.id });
    expect(allTasks.length).toBe(3);
  });

  test('q matches notes', () => {
    const now = createISOTimestamp();

    const board = boards.insert(
      db,
      { name: 'Test Board', placement: 'main', position: 0 },
      now
    );

    tasks.insert(
      db,
      { boardId: board.id, title: 'Task 1', notes: 'Contains searchterm here' },
      now
    );

    tasks.insert(
      db,
      { boardId: board.id, title: 'Task 2', notes: 'Different content' },
      now
    );

    const results = tasks.list(db, { scope: 'board', boardId: board.id, q: 'searchterm' });
    expect(results.length).toBe(1);
    expect(results[0].title).toBe('Task 1');

    // Should be case-insensitive
    const resultsUpper = tasks.list(db, { scope: 'board', boardId: board.id, q: 'SEARCHTERM' });
    expect(resultsUpper.length).toBe(1);
  });

  test('nullable boolean columns keep null (inherit) distinct from false', () => {
    const now = createISOTimestamp();
    const board = boards.insert(db, { name: 'Inherit', placement: 'main', position: 0 }, now);
    expect(boards.get(db, board.id).notifyAtEta).toBeNull();

    const inherit = tasks.insert(db, { boardId: board.id, title: 'Inherit' }, now);
    const off = tasks.insert(db, { boardId: board.id, title: 'Off', notifyAtEta: false }, now);
    const on = tasks.insert(db, { boardId: board.id, title: 'On', notifyAtEta: true }, now);
    expect(tasks.get(db, inherit.id).notifyAtEta).toBeNull();
    expect(tasks.get(db, off.id).notifyAtEta).toBe(false);
    expect(tasks.get(db, on.id).notifyAtEta).toBe(true);

    const cleared = tasks.update(db, on.id, { notifyAtEta: null }, on.version, now);
    expect(cleared.notifyAtEta).toBeNull();
  });
});
