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
import * as alarmsRepo from '../src/repo/alarms.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import { failing } from './helpers.ts';
import { createScheduler } from '../src/scheduler/scheduler.ts';
import { createDispatcher } from '../src/notify/dispatcher.ts';
import { generateKeyBetween } from 'fractional-indexing';
import type { DatabaseSync } from '../src/db/db.ts';
import type { Task } from '../../shared/src/types.ts';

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

  it('a first run that fails part-way leaves nothing behind, so the next start seeds in full', async () => {
    // Fails at the server secret, after the fields, sectors and boards
    await expect(failing(db, 'INSERT ON secret', () => seed(db, systemClock, 'correct horse'))).rejects.toThrow(/forced failure/);
    expect(boardsRepo.list(db)).toEqual([]);
    expect(sectorsRepo.list(db)).toEqual([]);
    expect(fieldsRepo.list(db)).toEqual([]);

    await seed(db, systemClock, 'correct horse');
    expect(boardsRepo.list(db)).toHaveLength(2);
    expect(secretsRepo.get(db, 'server_secret')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(secretsRepo.get(db, 'passcode_hash')).toMatch(/^scrypt\$/);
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

  it('loadDemo removes the empty first-run boards and puts the demo boards in front', async () => {
    await seed(db, systemClock);
    await loadDemo(db, systemClock);

    const order = (placement: 'main' | 'standby') =>
      boardsRepo.list(db).filter(b => b.placement === placement).sort((a, b) => a.position - b.position).map(b => b.name);
    expect(order('main')).toEqual(['Operations', 'Home', 'Learning']);
    expect(order('standby')).toEqual(['Finance', 'Travel', 'Ideas', 'Health']);
  });

  it('loadDemo keeps a first-run board that has tasks, after the demo boards', async () => {
    const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
    await seed(db, clock);
    const tasks = boardsRepo.list(db).find(b => b.name === 'Tasks')!;
    tasksRepo.insert(db, { boardId: tasks.id, title: 'Mine', manualRank: 'a0' }, '2026-12-13T12:00:00.000Z');
    await loadDemo(db, clock);

    const boards = boardsRepo.list(db).sort((a, b) => a.position - b.position);
    expect(boards.filter(b => b.placement === 'main').map(b => b.name)).toEqual(['Operations', 'Home', 'Learning', 'Tasks']);
    expect(boards.some(b => b.name === 'Someday')).toBe(false);
  });

  it('loadDemo keeps the user\'s own and edited boards, after the demo boards', async () => {
    const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
    await seed(db, clock);
    const someday = boardsRepo.list(db).find(b => b.name === 'Someday')!;
    boardsRepo.update(db, someday.id, { sortMode: 'manual' }, someday.version, '2026-12-13T12:00:00.000Z');
    boardsRepo.insert(db, { name: 'Work', placement: 'main', position: 2 }, '2026-12-13T12:00:00.000Z');
    await loadDemo(db, clock);

    const boards = boardsRepo.list(db).sort((a, b) => a.position - b.position);
    expect(boards.map(b => b.name)).toEqual(['Operations', 'Home', 'Learning', 'Finance', 'Travel', 'Ideas', 'Health', 'Someday', 'Work']);
  });

  it('loadDemo clears a default board it removes', async () => {
    await seed(db, systemClock);
    const tasks = boardsRepo.list(db).find(b => b.name === 'Tasks')!;
    const settings = settingsRepo.get(db);
    settingsRepo.put(db, { ...settings, behaviour: { ...settings.behaviour, defaultBoardId: tasks.id } });
    await loadDemo(db, systemClock);

    expect(settingsRepo.get(db).behaviour.defaultBoardId).toBeNull();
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

    const ideas = boardsRepo.list(db).find(b => b.name === 'Ideas')!;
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
    const seedFace = (name: string) => boardsRepo.list(db).find(b => b.name === name)!.faceFields;
    const seedKeyOf = new Map<string, string>(fieldsRepo.list(db).map(f => [f.id, f.key]));
    seedKeyOf.set('builtin:link', 'link');
    expect(seedFace('Tasks').map(id => seedKeyOf.get(id))).toEqual(['checklist', 'progress', 'link']);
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
    expect(keys('OPS')).toEqual(['checklist', 'status', 'link']);
    expect(keys('HOM')).toEqual(['status', 'checklist', 'link']);
    expect(keys('LRN')).toEqual(['progress', 'checklist', 'link']);
    expect(keys('Ideas')).toEqual(['status', 'checklist', 'link']);
  });

  it('lists every seed and demo board\'s card fields in the order of the card\'s tiles', async () => {
    await seed(db, systemClock);
    const seedBoards = new Set(boardsRepo.list(db).map(b => b.id));
    await loadDemo(db, systemClock);

    const keyOf = new Map<string, string>(fieldsRepo.list(db).map(f => [f.id, f.key]));
    keyOf.set('builtin:link', 'link');
    const builtins = ['priority', 'checklist', 'link', 'alarms', 'notes', 'progress', 'time_tracked'];

    for (const board of boardsRepo.list(db)) {
      for (const id of board.cardFields) expect(keyOf.has(id), `${board.name}: ${id}`).toBe(true);
      const expected = seedBoards.has(board.id) ? builtins : [...builtins, 'tags', 'change_ref', 'status'];
      expect(board.cardFields.map(id => keyOf.get(id)), board.name).toEqual(expected);
      // The strip shows some of the card's fields
      for (const id of board.faceFields) expect(board.cardFields, board.name).toContain(id);
    }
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

  it('wakes the scheduler: the tasks it loads overdue are notified at once, not on the next tick', async () => {
    const db = openDb(':memory:');
    migrate(db);
    const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
    await seed(db, clock);
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data', TZ: 'Europe/Amsterdam' });
    const bus = new EventBus();
    const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz: 'Europe/Amsterdam' });
    const scheduler = createScheduler({ db, bus, clock, dispatcher, tz: 'Europe/Amsterdam' });
    const app = buildApp({ db, bus, config, clock, scheduler, dispatcher });
    await app.ready();
    const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

    try {
      // Nothing is due on the first-run boards, so the scheduler waits a whole tick
      await scheduler.start();
      expect((await app.inject({ method: 'POST', url: '/api/demo', payload: {} })).statusCode).toBe(200);
      clock.advance(0);
      await flush();

      const overdue = tasksRepo
        .list(db)
        .filter((t) => t.eta && Date.parse(t.eta) < clock.now() && !t.landedAt)
        .map((t) => t.title)
        .sort();
      expect(overdue).toEqual(['Check in for the flight', 'Renew infra certificates']);
      const notified = notificationsRepo.list(db).map((n) => tasksRepo.get(db, n.taskId!).title);
      expect(notified).toEqual(expect.arrayContaining(overdue));
    } finally {
      await scheduler.stop();
      await app.close();
      db.close();
    }
  });
});

describe('demo content', () => {
  const MIN = 60_000;
  const NOW = Date.parse('2026-12-13T12:00:00Z'); // 13:00 in Amsterdam, a Sunday
  const ZONE = 'Europe/Amsterdam';
  let db: DatabaseSync;

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);
    await seed(db, fakeClock(NOW));
    await loadDemo(db, fakeClock(NOW), ZONE);
  });

  afterEach(() => {
    db.close();
  });

  const tasks = () => tasksRepo.list(db, { scope: 'all' });
  const task = (title: string): Task => {
    const found = tasks().find(t => t.title === title);
    if (!found) throw new Error(`No demo task "${title}"`);
    return found;
  };
  const statusField = () => fieldsRepo.list(db).find(f => !f.builtin && f.label === 'Status')!;
  const chipOf = (title: string) => {
    const field = statusField();
    const option = field.config.options?.find(o => o.id === task(title).values[field.id]);
    return option && { label: option.label, color: option.color };
  };

  it('adds the demo boards, main then standby, with their tasks', () => {
    const boards = boardsRepo.list(db).filter(b => b.name !== 'Tasks' && b.name !== 'Someday');
    const count = (boardId: string) => tasks().filter(t => t.boardId === boardId).length;
    expect(boards.map(b => [b.name, b.code, b.placement, b.sortMode, count(b.id)])).toEqual([
      ['Operations', 'OPS', 'main', 'blend', 8],
      ['Home', 'HOM', 'main', 'eta', 5],
      ['Learning', 'LRN', 'main', 'priority', 3],
      ['Finance', 'FIN', 'standby', 'eta', 3],
      ['Travel', 'TRV', 'standby', 'eta', 2],
      ['Ideas', null, 'standby', 'manual', 7],
      ['Health', 'HLT', 'standby', 'eta', 2],
    ]);
  });

  it('adds a Status select field whose chips carry the demo labels and colours', () => {
    const field = statusField();
    expect(field.type).toBe('select');
    expect(field.enabled).toBe(true);
    expect(field.config.options?.map(o => [o.label, o.color])).toEqual([
      ['Draft', 'platinum'],
      ['Booked', 'teal'],
      ['Waiting', 'lavender'],
      ['Drafting', 'gold'],
      ['In review', 'cyan'],
      ['Done', 'teal'],
      ['Phone', 'platinum'],
      ['Post office', 'gold'],
      ['Market', 'teal'],
      ['Ready', 'teal'],
      ['Comparing', 'cyan'],
    ]);

    expect(chipOf('Vendor sync call')).toEqual({ label: 'Booked', color: 'teal' });
    expect(chipOf('Renew infra certificates')).toEqual({ label: 'Waiting', color: 'lavender' });
    expect(chipOf('Write up the DNS outage')).toEqual({ label: 'Drafting', color: 'gold' });
    expect(chipOf('Review the orders migration')).toEqual({ label: 'In review', color: 'cyan' });
    expect(chipOf('Standup notes')).toEqual({ label: 'Draft', color: 'platinum' });
    expect(chipOf('Deploy API v18')).toEqual({ label: 'Done', color: 'teal' });
    expect(chipOf('Call the dentist')).toEqual({ label: 'Phone', color: 'platinum' });
    expect(chipOf('Pick up the parcel')).toEqual({ label: 'Post office', color: 'gold' });
    expect(chipOf('Groceries')).toEqual({ label: 'Market', color: 'teal' });
    expect(chipOf('Boiler service')).toBeUndefined();

    const ops = boardsRepo.list(db).find(b => b.code === 'OPS')!;
    expect(ops.faceFields).toContain(field.id);
  });

  it('adds Tags and Change ref fields with the demo values', () => {
    const fields = fieldsRepo.list(db).filter(f => !f.builtin);
    expect(fields.map(f => [f.key, f.label, f.type])).toEqual([
      ['status', 'Status', 'select'],
      ['tags', 'Tags', 'multiselect'],
      ['change_ref', 'Change ref', 'text'],
    ]);
    const [, tags, changeRef] = fields;
    const tagsOf = (title: string) =>
      ((task(title).values[tags.id] as string[] | undefined) ?? []).map(id => tags.config.options?.find(o => o.id === id)?.label);

    expect(tagsOf('Vendor sync call')).toEqual(['vendor']);
    expect(tagsOf('Renew infra certificates')).toEqual(['certs', 'infra']);
    expect(tagsOf('Write up the DNS outage')).toEqual(['incident']);
    expect(tagsOf('Review the orders migration')).toEqual(['review']);
    expect(tagsOf('Standup notes')).toEqual([]);
    expect(task('Renew infra certificates').values[changeRef.id]).toBe('CHG-4471');
    expect(tasks().filter(t => t.values[changeRef.id] !== undefined)).toHaveLength(1);
  });

  it('holds two Operations tasks until one to two hours after load', () => {
    const held = tasks().filter(t => t.holdUntil !== null);
    expect(held.map(t => t.title).sort()).toEqual(['Renew example.net domain', 'Submit November expenses']);
    const ops = boardsRepo.list(db).find(b => b.code === 'OPS')!;
    for (const t of held) {
      expect(t.boardId).toBe(ops.id);
      const until = Date.parse(t.holdUntil!);
      expect(until).toBeGreaterThanOrEqual(NOW + 60 * MIN);
      expect(until).toBeLessThanOrEqual(NOW + 120 * MIN);
    }
  });

  it('lands "Deploy API v18" a few minutes before load', () => {
    const landed = tasks().filter(t => t.status === 'landed');
    expect(landed.map(t => t.title)).toEqual(['Deploy API v18']);
    const landedAt = Date.parse(landed[0].landedAt!);
    expect(landedAt).toBeLessThan(NOW);
    expect(landedAt).toBeGreaterThan(NOW - 15 * MIN);
  });

  it('fires one unacknowledged alarm, on "Review the orders migration", with its notification', () => {
    const fired = alarmsRepo.list(db).filter(a => a.firedAt !== null);
    expect(fired).toHaveLength(1);
    const [alarm] = fired;
    const review = task('Review the orders migration');
    expect(alarm.taskId).toBe(review.id);
    expect(alarm.acknowledgedAt).toBeNull();
    expect(Date.parse(alarm.firedAt!)).toBe(Date.parse(review.eta!) - alarm.offsetMs!);
    expect(Date.parse(alarm.firedAt!)).toBeLessThan(NOW);

    const notifications = notificationsRepo.list(db);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ taskId: review.id, alarmId: alarm.id, level: 2, acknowledgedAt: null, late: false });
    expect(notifications[0].message).toBe('Review the orders migration — ETA 13:24');

    // The other demo alarms are still to come
    expect(alarmsRepo.list(db).filter(a => a.firedAt === null).length).toBeGreaterThan(0);
  });

  it('leaves the fired alarm to the scheduler as already sent', async () => {
    const clock = fakeClock(NOW + 1000);
    const bus = new EventBus();
    const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz: ZONE });
    const report = await createScheduler({ db, bus, clock, dispatcher, tz: ZONE }).runDue(clock.now());

    // Only the two overdue tasks get their at-ETA notification; the alarm is not sent again
    expect(report.fired).toBe(2);
    const review = task('Review the orders migration');
    expect(notificationsRepo.list(db).filter(n => n.taskId === review.id)).toHaveLength(1);
    const overdue = notificationsRepo.list(db).filter(n => n.alarmId === null);
    expect(overdue.map(n => n.message).sort()).toEqual([
      'Check in for the flight is overdue (ETA 12:26)',
      'Renew infra certificates is overdue (ETA 12:48)',
    ]);
    expect(overdue.every(n => !n.late)).toBe(true);
  });

  it('sets progress, the weekly repeats, the pinned task and time tracking', () => {
    expect(task('Kubernetes exam prep').values['builtin:progress']).toBe(45);
    expect(task('Learn Svelte 5 runes').values['builtin:progress']).toBe(20);
    expect(task('Read RFC 9110').values['builtin:progress']).toBe(40);
    expect(task('Renew infra certificates').values['builtin:progress']).toBe(60);

    expect(task('Water the plants').repeat).toEqual({ freq: 'week', interval: 1, anchor: 'landed' });
    expect(task('Running plan').repeat).toEqual({ freq: 'week', interval: 1, anchor: 'landed' });

    expect(tasks().filter(t => t.pinned).map(t => t.title)).toEqual(['Vendor sync call']);
    expect(task('Renew infra certificates').timeTracked.runningSince).toBe(new Date(NOW - 72 * MIN).toISOString());

    const groceries = task('Groceries').checklist;
    expect(groceries).toHaveLength(9);
    expect(groceries.filter(i => i.done).map(i => i.text)).toEqual(['Oats', 'Coffee']);
  });

  it('places every time relative to load, on the wall clock of the effective zone', () => {
    expect(task('Renew infra certificates').eta).toBe(new Date(NOW - 12 * MIN).toISOString());
    expect(task('Call the dentist').eta).toBe(new Date(NOW + 11 * MIN).toISOString());
    // Tomorrow 10:00 in Amsterdam
    expect(task('Vendor sync call').eta).toBe('2026-12-14T09:00:00.000Z');
    // Next Monday 09:00 in Amsterdam
    expect(task('Boiler service').eta).toBe('2026-12-14T08:00:00.000Z');
  });

  it('uses the display time zone from settings over the server zone', async () => {
    const other = openDb(':memory:');
    migrate(other);
    await seed(other, fakeClock(NOW));
    const settings = settingsRepo.get(other);
    settingsRepo.put(other, { ...settings, display: { ...settings.display, timeZone: 'Asia/Tokyo' } });
    await loadDemo(other, fakeClock(NOW), ZONE);

    // Tomorrow 10:00 in Tokyo
    const vendor = tasksRepo.list(other, { scope: 'all' }).find(t => t.title === 'Vendor sync call')!;
    expect(vendor.eta).toBe('2026-12-14T01:00:00.000Z');
    other.close();
  });

  it('writes notes as markdown', () => {
    const notes = tasks().map(t => t.notes).filter((n): n is string => n !== null);
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) expect(note).not.toMatch(/<\/?[a-z]+>/);
    expect(task('Vendor sync call').notes).toBe(
      'Quarterly sync. Ask about the **SLA credit** for the 3 Nov outage before renewal talks.'
    );
  });

  it('loads only once: a second load changes nothing', async () => {
    const tasksBoard = boardsRepo.list(db).find(b => b.name === 'Operations')!;
    tasksRepo.insert(db, { boardId: tasksBoard.id, title: 'My own task', manualRank: 'a0' }, new Date(NOW).toISOString());
    const names = () => boardsRepo.list(db).sort((a, b) => a.position - b.position).map(b => b.name);
    const namesBefore = names();
    const counts = () => ({
      boards: boardsRepo.list(db).length,
      sectors: sectorsRepo.list(db).length,
      fields: fieldsRepo.list(db).length,
      tasks: tasks().length,
      alarms: alarmsRepo.list(db).length,
      notifications: notificationsRepo.list(db).length,
    });
    const before = counts();

    await loadDemo(db, fakeClock(NOW + 60 * MIN), ZONE);

    expect(counts()).toEqual(before);
    expect(names()).toEqual(namesBefore);
    expect(task('My own task').boardId).toBe(tasksBoard.id);
    expect(settingsRepo.get(db).onboarding.demoLoaded).toBe(true);
  });
});
