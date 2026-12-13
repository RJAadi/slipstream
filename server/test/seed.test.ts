import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { seed, loadDemo } from '../src/seed.ts';
import { systemClock, fakeClock } from '../src/scheduler/clock.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { loadConfig } from '../src/config.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as sectorsRepo from '../src/repo/sectors.ts';
import * as fieldsRepo from '../src/repo/fields.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import { generateKeyBetween } from 'fractional-indexing';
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

  it('puts overdue tasks first on every seed and demo board', async () => {
    const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
    await seed(db, clock);
    expect(boardsRepo.list(db).map(b => [b.name, b.overdueFirst])).toEqual([
      ['Tasks', true],
      ['Someday', true],
    ]);

    await loadDemo(db, clock);
    const boards = boardsRepo.list(db);
    expect(boards.length).toBeGreaterThan(2);
    for (const board of boards) expect(board.overdueFirst, board.name).toBe(true);
  });

  it('gives demo tasks valid, distinct ranks in display order', async () => {
    const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
    await seed(db, clock);
    await loadDemo(db, clock);

    const isValidRank = (rank: string) => {
      try {
        generateKeyBetween(rank, null);
        return true;
      } catch {
        return false;
      }
    };
    const byRank = (boardId: string) =>
      tasksRepo
        .list(db, { scope: 'board', boardId })
        .sort((a, b) => (a.manualRank < b.manualRank ? -1 : a.manualRank > b.manualRank ? 1 : 0));

    for (const board of boardsRepo.list(db)) {
      const ranks = byRank(board.id).map(t => t.manualRank);
      for (const rank of ranks) expect(isValidRank(rank), `${board.name}: "${rank}"`).toBe(true);
      expect(new Set(ranks).size).toBe(ranks.length);
    }

    const ideas = boardsRepo.list(db).find(b => b.code === 'IDEAS')!;
    expect(byRank(ideas.id).map(t => t.title)).toEqual([
      'Phone push bridge',
      'Blog post about the board',
      'Quick add from the terminal',
      'Swipe gestures on tablet',
      'Theme editor',
      'Smarter repeat rules',
      'Markers for off-screen tasks',
    ]);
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

describe('demo over HTTP', () => {
  it('accepts a new task on every demo board after POST /api/demo', async () => {
    const db = openDb(':memory:');
    migrate(db);
    const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
    await seed(db, clock);
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    const app = buildApp({ db, bus: new EventBus(), config, clock });
    await app.ready();

    try {
      const before = new Set(boardsRepo.list(db).map(b => b.id));
      expect((await app.inject({ method: 'POST', url: '/api/demo', payload: {} })).statusCode).toBe(200);
      const demoBoards = boardsRepo.list(db).filter(b => !before.has(b.id));
      expect(demoBoards.length).toBeGreaterThan(0);

      for (const board of demoBoards) {
        const response = await app.inject({
          method: 'POST',
          url: '/api/tasks',
          payload: { boardId: board.id, title: 'Added after the demo' },
        });
        expect(response.statusCode, board.name).toBe(200);
      }
    } finally {
      await app.close();
      db.close();
    }
  });
});
