import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventStreamRegistry } from '../src/http/eventStreamRegistry.ts';
import { EventBus } from '../src/events.ts';
import { systemClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { FastifyInstance } from 'fastify';
import type { ServerEvent } from '../../shared/src/types.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as fieldsRepo from '../src/repo/fields.ts';
import * as sectorsRepo from '../src/repo/sectors.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import { failing } from './helpers.ts';

describe('catalog routes', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let events: ServerEvent[];

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);

    const bus = new EventBus();
    events = [];
    bus.subscribe((e) => events.push(e));
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });

    await seed(db, systemClock);
    app = buildApp({ db, bus, config, clock: systemClock });
    await app.ready();
  });

  afterEach(async () => {
    if (app) await app.close();
    if (db) db.close();
  });

  it('delete sector nulls task.sectorId', async () => {
    // Get a sector from seed
    const sectorsResponse = await app.inject({ method: 'GET', url: '/api/sectors' });
    const sectors = JSON.parse(sectorsResponse.payload);
    const sector = sectors[0];

    // Create a task with this sector
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const board = boards[0];

    const taskResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: { boardId: board.id, title: 'Test task', sectorId: sector.id },
    });
    expect(taskResponse.statusCode).toBe(200);
    const task = JSON.parse(taskResponse.payload);

    // Delete the sector
    await app.inject({ method: 'DELETE', url: `/api/sectors/${sector.id}`, headers: { 'content-type': 'application/json' } });

    // Check the task's sectorId is now null
    const taskAfter = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).payload
    );
    expect(taskAfter.sectorId).toBeNull();
  });

  it('delete field removes key from task.values', async () => {
    // Create a custom field
    const fieldResponse = await app.inject({
      method: 'POST',
      url: '/api/fields',
      payload: { key: 'test_field', label: 'Test Field', type: 'text', position: 100 },
    });
    expect(fieldResponse.statusCode).toBe(200);
    const field = JSON.parse(fieldResponse.payload);

    // Create a task with this field value
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const board = boards[0];

    const taskResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: {
        boardId: board.id,
        title: 'Test task',
        values: { [field.id]: 'test value' },
      },
    });
    expect(taskResponse.statusCode).toBe(200);
    const task = JSON.parse(taskResponse.payload);

    // Delete the field
    await app.inject({ method: 'DELETE', url: `/api/fields/${field.id}`, headers: { 'content-type': 'application/json' } });

    // Check the field is removed from task.values
    const taskAfter = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).payload
    );
    expect(taskAfter.values[field.id]).toBeUndefined();
  });

  it('builtin field delete → 400, disable ok', async () => {
    // Try to delete a builtin field
    const fields = JSON.parse((await app.inject({ method: 'GET', url: '/api/fields' })).payload);
    const builtinField = fields.find((f: any) => f.builtin);

    const deleteResponse = await app.inject({
      method: 'DELETE',
      url: `/api/fields/${builtinField.id}`,
      headers: { 'content-type': 'application/json' },
    });
    expect(deleteResponse.statusCode).toBe(400);
    expect(deleteResponse.json()).toEqual({ error: 'builtin_field' });

    // Disable should work
    const disableResponse = await app.inject({
      method: 'PATCH',
      url: `/api/fields/${builtinField.id}`,
      payload: { version: builtinField.version, enabled: false },
    });
    expect(disableResponse.statusCode).toBe(200);
  });

  it('a board created without overdueFirst puts overdue tasks first', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/boards',
      payload: { name: 'Work', position: 2 },
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.payload).overdueFirst).toBe(true);
  });

  it('board delete with moveTasksTo moves tasks', async () => {
    // Create an additional main board to delete (seed has 1 main + 1 standby)
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/boards',
      payload: { name: 'Work', placement: 'main', sortMode: 'eta', position: 2 },
    });
    expect(createResponse.statusCode).toBe(200);
    const sourceBoard = JSON.parse(createResponse.payload);

    // Get target board from seed
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const targetBoard = boards.find((b: any) => b.name === 'Tasks');

    // Create a task on source board
    const taskResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: { boardId: sourceBoard.id, title: 'Test task' },
    });
    const task = JSON.parse(taskResponse.payload);

    // Delete source board with moveTasksTo
    await app.inject({
      method: 'DELETE',
      url: `/api/boards/${sourceBoard.id}?moveTasksTo=${targetBoard.id}`,
      headers: { 'content-type': 'application/json' },
    });

    // Check task is on target board
    const taskAfter = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).payload
    );
    expect(taskAfter.boardId).toBe(targetBoard.id);
  });

  it('board delete without moveTasksTo trashes tasks', async () => {
    // Create an additional main board to delete (seed has 1 main + 1 standby)
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/boards',
      payload: { name: 'Work', placement: 'main', sortMode: 'eta', position: 2 },
    });
    expect(createResponse.statusCode).toBe(200);
    const sourceBoard = JSON.parse(createResponse.payload);

    // Create a task on source board
    const taskResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: { boardId: sourceBoard.id, title: 'Test task' },
    });
    const task = JSON.parse(taskResponse.payload);

    // Delete board without moveTasksTo
    await app.inject({ method: 'DELETE', url: `/api/boards/${sourceBoard.id}`, headers: { 'content-type': 'application/json' } });

    // Check task is trashed and moved to remaining board
    const taskAfter = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).payload
    );
    expect(taskAfter.trashedAt).not.toBeNull();
  });

  it('deleting a board that does not exist → 404', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/boards/no-such-board', headers: { 'content-type': 'application/json' } });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'not_found' });
    expect(events).toEqual([]);
  });

  it('board delete with non-existent moveTasksTo → 404, nothing changes', async () => {
    // Create an additional main board so we're not trying to delete the last one
    const extra = (await app.inject({
      method: 'POST',
      url: '/api/boards',
      payload: { name: 'Extra', placement: 'main', sortMode: 'eta', position: 99 },
    })).json();
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const boardToDelete = boards.find((b: any) => b.id === extra.id);
    const before = {
      boards: JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload),
      tasks: JSON.parse((await app.inject({ method: 'GET', url: '/api/tasks' })).payload),
    };
    events.length = 0;

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/boards/${boardToDelete.id}?moveTasksTo=no-such-board`,
      headers: { 'content-type': 'application/json' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'not_found' });
    expect(JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload)).toEqual(before.boards);
    expect(JSON.parse((await app.inject({ method: 'GET', url: '/api/tasks' })).payload)).toEqual(before.tasks);
    expect(events).toEqual([]);
  });

  it('board delete with self as moveTasksTo → 400, nothing changes', async () => {
    // Create an additional main board so we're not trying to delete the last one
    const extra = (await app.inject({
      method: 'POST',
      url: '/api/boards',
      payload: { name: 'Extra', placement: 'main', sortMode: 'eta', position: 99 },
    })).json();
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const boardToDelete = boards.find((b: any) => b.id === extra.id);
    const before = {
      boards: JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload),
      tasks: JSON.parse((await app.inject({ method: 'GET', url: '/api/tasks' })).payload),
    };
    events.length = 0;

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/boards/${boardToDelete.id}?moveTasksTo=${boardToDelete.id}`,
      headers: { 'content-type': 'application/json' },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid_move_target' });
    expect(JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload)).toEqual(before.boards);
    expect(JSON.parse((await app.inject({ method: 'GET', url: '/api/tasks' })).payload)).toEqual(before.tasks);
    expect(events).toEqual([]);
  });

  it('last main board → 400', async () => {
    // Create an additional main board (seed only creates 1 main board)
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/boards',
      payload: { name: 'Work', placement: 'main', sortMode: 'eta', position: 2 },
    });
    expect(createResponse.statusCode).toBe(200);

    // Get all boards
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const mainBoards = boards.filter((b: any) => b.placement === 'main');
    expect(mainBoards.length).toBeGreaterThanOrEqual(2);

    // Delete all but one main board
    for (let i = 0; i < mainBoards.length - 1; i++) {
      await app.inject({ method: 'DELETE', url: `/api/boards/${mainBoards[i].id}`, headers: { 'content-type': 'application/json' } });
    }

    // Try to delete the last main board
    const lastMain = mainBoards[mainBoards.length - 1];
    const response = await app.inject({
      method: 'DELETE',
      url: `/api/boards/${lastMain.id}`,
      headers: { 'content-type': 'application/json' },
    });

    expect(response.statusCode).toBe(400);
    const data = JSON.parse(response.payload);
    expect(data.error).toBe('last_main_board');
  });

  it('POST /api/templates/reorder persists the order', async () => {
    const post = (url: string, payload: object) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload });
    const created = [];
    for (const name of ['Alpha', 'Bravo', 'Charlie']) created.push((await post('/api/templates', { name })).json());
    // A new template goes to the end of the list.
    expect(created.map((t: any) => t.position)).toEqual([0, 1, 2]);
    const [alpha, bravo, charlie] = created;
    events.length = 0;

    const res = await post('/api/templates/reorder', { ids: [charlie.id, alpha.id, bravo.id] });
    expect(res.statusCode).toBe(200);

    const order = [['Charlie', 0], ['Alpha', 1], ['Bravo', 2]];
    const listed = (await app.inject({ method: 'GET', url: '/api/templates' })).json();
    expect(listed.map((t: any) => [t.name, t.position])).toEqual(order);
    const bootstrap = (await app.inject({ method: 'GET', url: '/api/bootstrap' })).json();
    expect(bootstrap.templates.map((t: any) => [t.name, t.position])).toEqual(order);
    // Clients get the new positions and versions.
    expect(events.map((e: any) => [e.type, e.entity, e.data.name, e.data.position, e.data.version])).toEqual([
      ['upsert', 'template', 'Charlie', 0, 2],
      ['upsert', 'template', 'Alpha', 1, 2],
      ['upsert', 'template', 'Bravo', 2, 2],
    ]);

    // Invalid orders: unknown, duplicate, or missing ids all give 400 invalid_order and change nothing.
    events.length = 0;
    const badCases = [
      { ids: [bravo.id, 'no-such-template'], why: 'unknown id' },
      { ids: [alpha.id, alpha.id, bravo.id], why: 'duplicate id' },
      { ids: [alpha.id], why: 'missing ids' },
    ];
    for (const { ids, why } of badCases) {
      events.length = 0;
      const res = await post('/api/templates/reorder', { ids });
      expect(res.statusCode, why).toBe(400);
      expect(res.json(), why).toEqual({ error: 'invalid_order' });
      const afterBad = (await app.inject({ method: 'GET', url: '/api/templates' })).json();
      expect(afterBad.map((t: any) => [t.name, t.position]), why).toEqual(order);
      expect(events, why).toEqual([]);
    }
    expect((await post('/api/templates/reorder', { ids: 'junk' })).statusCode).toBe(400);
  });

  it('POST /api/boards/reorder validates, is atomic, emits changed rows', async () => {
    const post = (url: string, payload: object) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload });
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const ids = boards.map((b: any) => b.id);
    events.length = 0;

    // Valid reorder: swap first two
    const res = await post('/api/boards/reorder', { ids: [ids[1], ids[0], ...ids.slice(2)] });
    expect(res.statusCode).toBe(200);
    expect(events.filter((e: any) => e.type === 'upsert' && e.entity === 'board')).toHaveLength(2); // only changed

    // Invalid orders give 400 invalid_order and change nothing
    const before = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    for (const badIds of [[ids[0], 'no-such'], [ids[0], ids[0]], [ids[0]]]) {
      events.length = 0;
      const bad = await post('/api/boards/reorder', { ids: badIds });
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toEqual({ error: 'invalid_order' });
      expect(JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload)).toEqual(before);
      expect(events).toEqual([]);
    }
  });

  it('POST /api/sectors/reorder validates, is atomic, emits changed rows', async () => {
    const post = (url: string, payload: object) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload });
    const sectors = JSON.parse((await app.inject({ method: 'GET', url: '/api/sectors' })).payload);
    const ids = sectors.map((s: any) => s.id);
    events.length = 0;

    const res = await post('/api/sectors/reorder', { ids: ids.reverse() });
    expect(res.statusCode).toBe(200);
    expect(events.filter((e: any) => e.type === 'upsert' && e.entity === 'sector').length).toBeGreaterThan(0);

    const before = JSON.parse((await app.inject({ method: 'GET', url: '/api/sectors' })).payload);
    for (const badIds of [[ids[0], 'no-such'], [ids[0], ids[0]], [ids[0]]]) {
      events.length = 0;
      const bad = await post('/api/sectors/reorder', { ids: badIds });
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toEqual({ error: 'invalid_order' });
      expect(JSON.parse((await app.inject({ method: 'GET', url: '/api/sectors' })).payload)).toEqual(before);
      expect(events).toEqual([]);
    }
  });

  it('POST /api/fields/reorder validates, is atomic, emits changed rows', async () => {
    const post = (url: string, payload: object) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload });
    const fields = JSON.parse((await app.inject({ method: 'GET', url: '/api/fields' })).payload);
    const ids = fields.map((f: any) => f.id);
    events.length = 0;

    const res = await post('/api/fields/reorder', { ids: ids.reverse() });
    expect(res.statusCode).toBe(200);
    expect(events.filter((e: any) => e.type === 'upsert' && e.entity === 'field').length).toBeGreaterThan(0);

    const before = JSON.parse((await app.inject({ method: 'GET', url: '/api/fields' })).payload);
    for (const badIds of [[ids[0], 'no-such'], [ids[0], ids[0]], [ids[0]]]) {
      events.length = 0;
      const bad = await post('/api/fields/reorder', { ids: badIds });
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toEqual({ error: 'invalid_order' });
      expect(JSON.parse((await app.inject({ method: 'GET', url: '/api/fields' })).payload)).toEqual(before);
      expect(events).toEqual([]);
    }
  });

  it('stale PATCH → 409', async () => {
    // Create a sector
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/sectors',
      payload: { name: 'Test', color: 'teal', position: 0 },
    });
    const sector = JSON.parse(createResponse.payload);

    // Update it
    await app.inject({
      method: 'PATCH',
      url: `/api/sectors/${sector.id}`,
      payload: { version: sector.version, name: 'Updated' },
    });

    // Try to update with stale version
    const staleResponse = await app.inject({
      method: 'PATCH',
      url: `/api/sectors/${sector.id}`,
      payload: { version: sector.version, name: 'Stale update' },
    });

    expect(staleResponse.statusCode).toBe(409);
    const data = JSON.parse(staleResponse.payload);
    expect(data.error).toBe('version_conflict');
    expect(data.current).toBe(sector.version + 1);
  });

  describe('deletes that write several tables run in one transaction', () => {
    const del = (url: string) => app.inject({ method: 'DELETE', url, headers: { 'content-type': 'application/json' } });
    const now = () => new Date().toISOString();
    const rows = () => ({
      boards: boardsRepo.list(db),
      sectors: sectorsRepo.list(db),
      fields: fieldsRepo.list(db),
      tasks: tasksRepo.list(db, { scope: 'all' }),
    });
    const upsert = (entity: string, data: unknown) => ({ type: 'upsert', entity, data });
    /** The upserts in any order (tasks come in no set order), then the delete. */
    const expectEmitted = (upserts: object[], deleted: object) => {
      expect(events.at(-1)).toEqual(deleted);
      expect(events.slice(0, -1)).toHaveLength(upserts.length);
      expect(events.slice(0, -1)).toEqual(expect.arrayContaining(upserts));
    };

    /** A second main board with an open, an archived and a trashed task. */
    function boardWithTasks() {
      const board = boardsRepo.insert(db, { name: 'Work', placement: 'main', position: 2 }, now());
      const tasks = [
        tasksRepo.insert(db, { boardId: board.id, title: 'Open' }, now()),
        tasksRepo.insert(db, { boardId: board.id, title: 'Archived', archivedAt: now() }, now()),
        tasksRepo.insert(db, { boardId: board.id, title: 'Trashed', trashedAt: '2026-12-01T00:00:00.000Z' }, now()),
      ];
      const target = boardsRepo.list(db).find((b) => b.name === 'Tasks')!;
      return { board, tasks, target };
    }

    it('a board delete that fails at the end leaves its tasks as they were and emits nothing', async () => {
      const { board, target } = boardWithTasks();
      const before = rows();
      events.length = 0;

      for (const url of [`/api/boards/${board.id}?moveTasksTo=${target.id}`, `/api/boards/${board.id}`]) {
        const res = await failing(db, 'DELETE ON board', () => del(url));
        expect(res.statusCode, url).toBe(500);
        expect(rows(), url).toEqual(before);
      }
      expect(events).toEqual([]);
    });

    it('a field delete that fails at the end leaves task values and board lists as they were and emits nothing', async () => {
      const field = fieldsRepo.insert(db, { key: 'ref', label: 'Ref', type: 'text', position: 50 }, now());
      const { board, tasks } = boardWithTasks();
      boardsRepo.update(db, board.id, { faceFields: [field.id], cardFields: [field.id] }, board.version, now());
      tasksRepo.update(db, tasks[0].id, { values: { [field.id]: 'CHG-1' } }, tasks[0].version, now());
      const before = rows();
      events.length = 0;

      const res = await failing(db, 'DELETE ON field', () => del(`/api/fields/${field.id}`));
      expect(res.statusCode).toBe(500);
      expect(rows()).toEqual(before);
      expect(events).toEqual([]);
    });

    it('a sector delete that fails at the end leaves its tasks as they were and emits nothing', async () => {
      const sector = sectorsRepo.list(db)[0];
      const { tasks } = boardWithTasks();
      tasksRepo.update(db, tasks[0].id, { sectorId: sector.id }, tasks[0].version, now());
      const before = rows();
      events.length = 0;

      const res = await failing(db, 'DELETE ON sector', () => del(`/api/sectors/${sector.id}`));
      expect(res.statusCode).toBe(500);
      expect(rows()).toEqual(before);
      expect(events).toEqual([]);
    });

    it('after commit, a board delete emits every task it moved or trashed, then the delete', async () => {
      const moving = boardWithTasks();
      events.length = 0;
      expect((await del(`/api/boards/${moving.board.id}?moveTasksTo=${moving.target.id}`)).statusCode).toBe(200);
      const moved = moving.tasks.map((t) => tasksRepo.get(db, t.id));
      expect(moved.every((t) => t.boardId === moving.target.id)).toBe(true);
      expectEmitted(moved.map((t) => upsert('task', t)), { type: 'delete', entity: 'board', id: moving.board.id });

      // Without a target its tasks go to the trash, those already there with their own trash time.
      const trashing = boardWithTasks();
      events.length = 0;
      expect((await del(`/api/boards/${trashing.board.id}`)).statusCode).toBe(200);
      const trashed = trashing.tasks.map((t) => tasksRepo.get(db, t.id));
      expect(trashed.map((t) => t.trashedAt !== null)).toEqual([true, true, true]);
      expect(trashed[2].trashedAt).toBe('2026-12-01T00:00:00.000Z');
      expectEmitted(trashed.map((t) => upsert('task', t)), { type: 'delete', entity: 'board', id: trashing.board.id });
    });

    it('after commit, a field delete emits the tasks and boards it changed, then the delete', async () => {
      const field = fieldsRepo.insert(db, { key: 'ref', label: 'Ref', type: 'text', position: 50 }, now());
      const { board, tasks } = boardWithTasks();
      boardsRepo.update(db, board.id, { cardFields: [field.id] }, board.version, now());
      tasksRepo.update(db, tasks[0].id, { values: { [field.id]: 'CHG-1', other: 1 } }, tasks[0].version, now());
      events.length = 0;

      expect((await del(`/api/fields/${field.id}`)).statusCode).toBe(200);
      expect(tasksRepo.get(db, tasks[0].id).values).toEqual({ other: 1 });
      expect(events).toEqual([
        upsert('task', tasksRepo.get(db, tasks[0].id)),
        upsert('board', boardsRepo.get(db, board.id)),
        { type: 'delete', entity: 'field', id: field.id },
      ]);
    });

    it('after commit, a sector delete emits the tasks it cleared, then the delete', async () => {
      const sector = sectorsRepo.list(db)[0];
      const { tasks } = boardWithTasks();
      tasksRepo.update(db, tasks[0].id, { sectorId: sector.id }, tasks[0].version, now());
      events.length = 0;

      expect((await del(`/api/sectors/${sector.id}`)).statusCode).toBe(200);
      const cleared = tasksRepo.get(db, tasks[0].id);
      expect(cleared.sectorId).toBeNull();
      expect(events).toEqual([upsert('task', cleared), { type: 'delete', entity: 'sector', id: sector.id }]);
    });
  });
});
