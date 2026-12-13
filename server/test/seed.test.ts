import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { seed, loadDemo } from '../src/seed.ts';
import { systemClock } from '../src/scheduler/clock.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as sectorsRepo from '../src/repo/sectors.ts';
import * as fieldsRepo from '../src/repo/fields.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import type { DatabaseSync } from '../src/db/db.ts';

describe('seed', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = openDb(':memory:');
    migrate(db);
  });

  afterEach(() => {
    if (db) db.close();
  });

  it('creates initial boards, sectors, fields', async () => {
    await seed(db, systemClock);

    const boards = boardsRepo.list(db);
    expect(boards).toHaveLength(2);

    const tasksBoard = boards.find(b => b.name === 'Tasks');
    expect(tasksBoard).toBeDefined();
    expect(tasksBoard?.placement).toBe('main');
    expect(tasksBoard?.sortMode).toBe('blend');

    const somedayBoard = boards.find(b => b.name === 'Someday');
    expect(somedayBoard).toBeDefined();
    expect(somedayBoard?.placement).toBe('standby');
    expect(somedayBoard?.sortMode).toBe('eta');

    const sectors = sectorsRepo.list(db);
    expect(sectors).toHaveLength(5);

    const fields = fieldsRepo.list(db);
    expect(fields).toHaveLength(7);
    expect(fields.every(f => f.builtin)).toBe(true);
  });

  it('does not seed twice', async () => {
    await seed(db, systemClock);
    await seed(db, systemClock);

    const boards = boardsRepo.list(db);
    expect(boards).toHaveLength(2);
  });

  it('loadDemo adds boards and tasks', async () => {
    await seed(db, systemClock);
    await loadDemo(db, systemClock);

    const boards = boardsRepo.list(db);
    expect(boards.length).toBeGreaterThan(2);

    const settings = settingsRepo.get(db);
    expect((settings as any).onboarding?.demoLoaded).toBe(true);
  });

  it('gives every seed and demo board up to three face fields', async () => {
    await seed(db, systemClock);
    await loadDemo(db, systemClock);

    // Real field ids from the library, plus the task's own Link
    const keyOf = new Map<string, string>(fieldsRepo.list(db).map(f => [f.id, f.key]));
    keyOf.set('builtin:link', 'link');
    const face = Object.fromEntries(boardsRepo.list(db).map(b => [b.code ?? b.name, b.faceFields]));

    for (const ids of Object.values(face)) {
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.length).toBeLessThanOrEqual(3);
      for (const id of ids) expect(keyOf.has(id)).toBe(true);
    }
    const keys = (code: string) => face[code].map(id => keyOf.get(id));
    expect(keys('Tasks')).toEqual(['checklist', 'progress', 'link']);
    expect(keys('OPS')).toEqual(['checklist', 'link']);
    expect(keys('LRN')).toEqual(['progress', 'checklist', 'link']);
  });
});
