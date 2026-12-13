import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { systemClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { FastifyInstance } from 'fastify';

describe('tasks routes', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);

    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });

    await seed(db, systemClock);
    app = buildApp({ db, bus, config, clock: systemClock });
    await app.ready();
  });

  afterEach(async () => {
    if (app) await app.close();
    if (db) db.close();
  });

  it('stale version returns 409 and leaves row unchanged', async () => {
    // Get a board
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const board = boards[0];

    // Create a task
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: { boardId: board.id, title: 'Original title' },
    });
    expect(createResponse.statusCode).toBe(200);
    const task = JSON.parse(createResponse.payload);

    // Update it
    const updateResponse = await app.inject({
      method: 'PATCH',
      url: `/api/tasks/${task.id}`,
      payload: { version: task.version, title: 'Updated title' },
    });
    expect(updateResponse.statusCode).toBe(200);

    // Try to update with stale version
    const staleResponse = await app.inject({
      method: 'PATCH',
      url: `/api/tasks/${task.id}`,
      payload: { version: task.version, title: 'Stale update' },
    });

    expect(staleResponse.statusCode).toBe(409);
    const errorData = JSON.parse(staleResponse.payload);
    expect(errorData.error).toBe('version_conflict');
    expect(errorData.current).toBe(task.version + 1);

    // Verify the task was not updated with stale data
    const finalTask = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).payload
    );
    expect(finalTask.title).toBe('Updated title');
    expect(finalTask.version).toBe(task.version + 1);
  });

  it('patch keeps unspecified fields', async () => {
    // Get a board
    const boards = JSON.parse((await app.inject({ method: 'GET', url: '/api/boards' })).payload);
    const board = boards[0];

    // Create a task with notes and values
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: {
        boardId: board.id,
        title: 'Task with details',
        notes: 'Important notes',
        values: { test: 'value' },
      },
    });
    expect(createResponse.statusCode).toBe(200);
    const task = JSON.parse(createResponse.payload);

    // Patch only the title
    const patchResponse = await app.inject({
      method: 'PATCH',
      url: `/api/tasks/${task.id}`,
      payload: {
        version: task.version,
        title: 'Updated title',
      },
    });
    expect(patchResponse.statusCode).toBe(200);
    const patched = JSON.parse(patchResponse.payload);

    // Verify notes and values are intact
    expect(patched.title).toBe('Updated title');
    expect(patched.notes).toBe('Important notes');
    expect(patched.values).toEqual({ test: 'value' });
  });

  describe('errors carry the stable code of the rule they broke', () => {
    const JSON_HEADERS = { 'content-type': 'application/json' };
    const post = (url: string, payload: object = {}) =>
      app.inject({ method: 'POST', url, headers: JSON_HEADERS, payload });
    const newTask = async (boardId: string, title: string) => (await post('/api/tasks', { boardId, title })).json();
    const mainBoardId = async () =>
      (await app.inject({ method: 'GET', url: '/api/boards' })).json().find((b: any) => b.placement === 'main').id;

    it('hold in the past → 400 hold_in_past', async () => {
      const task = await newTask(await mainBoardId(), 'Hold me');
      const res = await post(`/api/tasks/${task.id}/hold`, { until: new Date(Date.now() - 60_000).toISOString() });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'hold_in_past', message: expect.any(String) });
    });

    it('a move next to a task on another board → 400 invalid_position', async () => {
      const here = await newTask(await mainBoardId(), 'On the main board');
      const other = (await post('/api/boards', { name: 'Other', placement: 'main', sortMode: 'manual', position: 2 })).json();
      const moving = await newTask(other.id, 'Moving');
      const res = await post(`/api/tasks/${moving.id}/move`, { boardId: other.id, afterId: here.id });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_position', message: expect.any(String) });
    });

    it('destroying a task that is not in the trash → 400 not_trashed', async () => {
      const task = await newTask(await mainBoardId(), 'Not trashed');
      const res = await app.inject({ method: 'DELETE', url: `/api/tasks/${task.id}`, headers: JSON_HEADERS });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'not_trashed', message: expect.any(String) });
    });

    it('a Fastify error keeps the generic code', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/tasks', headers: JSON_HEADERS, payload: '{not json' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'error' });
    });
  });
});
