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
});
