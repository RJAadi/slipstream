import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock, systemClock } from '../src/scheduler/clock.ts';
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

  const JSON_HEADERS = { 'content-type': 'application/json' };
  const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: JSON_HEADERS, payload });
  const patch = (url: string, payload: object) => app.inject({ method: 'PATCH', url, headers: JSON_HEADERS, payload });
  const newTask = async (boardId: string, title: string) => (await post('/api/tasks', { boardId, title })).json();
  const mainBoardId = async () =>
    (await app.inject({ method: 'GET', url: '/api/boards' })).json().find((b: any) => b.placement === 'main').id;

  describe('errors carry the stable code of the rule they broke', () => {
    it('hold in the past → 400 hold_in_past', async () => {
      const task = await newTask(await mainBoardId(), 'Hold me');
      const res = await post(`/api/tasks/${task.id}/hold`, { until: new Date(Date.now() - 60_000).toISOString() });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'hold_in_past' });
    });

    it('a move next to a task on another board → 400 invalid_position', async () => {
      const here = await newTask(await mainBoardId(), 'On the main board');
      const other = (await post('/api/boards', { name: 'Other', placement: 'main', sortMode: 'manual', position: 2 })).json();
      const moving = await newTask(other.id, 'Moving');
      const res = await post(`/api/tasks/${moving.id}/move`, { boardId: other.id, afterId: here.id });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_position' });
    });

    it('destroying a task that is not in the trash → 400 not_trashed', async () => {
      const task = await newTask(await mainBoardId(), 'Not trashed');
      const res = await app.inject({ method: 'DELETE', url: `/api/tasks/${task.id}`, headers: JSON_HEADERS });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'not_trashed' });
    });

    it('a Fastify error keeps the generic code', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/tasks', headers: JSON_HEADERS, payload: '{not json' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'error' });
    });
  });

  describe('hold, move, pin and add-alarm bodies are validated', () => {
    const inFuture = () => new Date(Date.now() + 3_600_000).toISOString();
    const invalid = (res: { statusCode: number; json(): any }) => {
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid', issues: expect.any(Array) });
    };
    const bodiless = (url: string) => app.inject({ method: 'POST', url, headers: JSON_HEADERS });

    it('a hold needs an ISO until; the task is left as it was', async () => {
      const task = await newTask(await mainBoardId(), 'Hold me');
      for (const body of [{}, { until: 'garbage' }, { until: 42 }, { until: '2026-02-31T09:00:00Z' }]) {
        invalid(await post(`/api/tasks/${task.id}/hold`, body));
      }
      invalid(await bodiless(`/api/tasks/${task.id}/hold`));
      expect((await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).json()).toMatchObject({ holdUntil: null, version: task.version });

      const until = inFuture();
      expect((await post(`/api/tasks/${task.id}/hold`, { until })).json()).toMatchObject({ holdUntil: until });
    });

    it('a move needs a board id; neighbours are optional ids', async () => {
      const boardId = await mainBoardId();
      const task = await newTask(boardId, 'Move me');
      for (const body of [{}, { boardId: 7 }, { boardId: '' }, { boardId, afterId: 5 }]) {
        invalid(await post(`/api/tasks/${task.id}/move`, body));
      }
      invalid(await bodiless(`/api/tasks/${task.id}/move`));
      expect((await post(`/api/tasks/${task.id}/move`, { boardId })).statusCode).toBe(200);
    });

    it('a pin needs a boolean', async () => {
      const task = await newTask(await mainBoardId(), 'Pin me');
      for (const body of [{}, { pinned: 'yes' }, { pinned: 1 }]) invalid(await post(`/api/tasks/${task.id}/pin`, body));
      invalid(await bodiless(`/api/tasks/${task.id}/pin`));
      expect((await post(`/api/tasks/${task.id}/pin`, { pinned: true })).json()).toMatchObject({ pinned: true });
    });

    it('an alarm needs a known kind with its value; the path names the task', async () => {
      const boardId = await mainBoardId();
      const task = await newTask(boardId, 'Alarm me');
      const other = await newTask(boardId, 'Someone else');
      for (const body of [
        {},
        { kind: 'sometime' },
        { kind: 'at' },
        { kind: 'at', at: 'x' },
        { kind: 'before_eta' },
        { kind: 'before_eta', offsetMs: 'soon' },
      ]) {
        invalid(await post(`/api/tasks/${task.id}/alarms`, body));
      }
      invalid(await bodiless(`/api/tasks/${task.id}/alarms`));
      expect((await app.inject({ method: 'GET', url: '/api/alarms' })).json()).toEqual([]);

      const at = inFuture();
      const res = await post(`/api/tasks/${task.id}/alarms`, { kind: 'at', at, taskId: other.id, firedAt: at });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ taskId: task.id, kind: 'at', at, offsetMs: null, firedAt: null });

      const before = await post(`/api/tasks/${task.id}/alarms`, { kind: 'before_eta', offsetMs: 900_000 });
      expect(before.json()).toMatchObject({ taskId: task.id, kind: 'before_eta', offsetMs: 900_000, at: null });
    });
  });

  describe('url field values are links, as task.link is', () => {
    const BAD_LINKS = ['javascript:alert(document.cookie)', 'data:text/html,<script>alert(1)</script>', '', 42];
    const urlField = async (key = 'ticket') =>
      (await post('/api/fields', { key, label: 'Ticket', type: 'url', position: 50 })).json();

    it('a task create or PATCH with a non-link url value → 400, the task unchanged', async () => {
      const field = await urlField();
      const boardId = await mainBoardId();
      const good = { [field.id]: 'https://tickets.example.com/CHG-1' };

      for (const bad of BAD_LINKS) {
        const created = await post('/api/tasks', { boardId, title: 'Bad link', values: { [field.id]: bad } });
        expect(created.statusCode, String(bad)).toBe(400);
        expect(created.json(), String(bad)).toMatchObject({ error: 'invalid', issues: [{ path: ['values', field.id] }] });
      }

      const task = (await post('/api/tasks', { boardId, title: 'Good link', values: good })).json();
      expect(task.values).toEqual(good);
      const res = await patch(`/api/tasks/${task.id}`, {
        version: task.version,
        values: { [field.id]: 'javascript:alert(1)' },
      });
      expect(res.statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).json()).toEqual(task);

      // http, https and mailto links pass, and null clears the value
      for (const link of ['http://example.com', 'mailto:ops@example.com', null]) {
        const current = (await app.inject({ method: 'GET', url: `/api/tasks/${task.id}` })).json();
        const ok = await patch(`/api/tasks/${task.id}`, { version: current.version, values: { [field.id]: link } });
        expect(ok.statusCode, String(link)).toBe(200);
      }
      // Values of other fields are not links, and keys that aren't fields stay as they were
      const text = (await post('/api/fields', { key: 'note', label: 'Note', type: 'text', position: 51 })).json();
      const other = await post('/api/tasks', { boardId, title: 'Text', values: { [text.id]: 'javascript: is fine here', x: 1 } });
      expect(other.statusCode).toBe(200);
    });

    it('a template whose default values hold a non-link url value → 400', async () => {
      const field = await urlField();
      const bad = { name: 'Change', defaults: { values: { [field.id]: 'javascript:alert(1)' } } };

      const created = await post('/api/templates', bad);
      expect(created.statusCode).toBe(400);
      expect(created.json()).toMatchObject({ error: 'invalid', issues: [{ path: ['defaults', 'values', field.id] }] });
      expect((await app.inject({ method: 'GET', url: '/api/templates' })).json()).toEqual([]);

      const template = (await post('/api/templates', { name: 'Change', defaults: { values: { [field.id]: 'https://x.example' } } })).json();
      const res = await patch(`/api/templates/${template.id}`, { version: template.version, defaults: bad.defaults });
      expect(res.statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: `/api/templates/${template.id}` })).json()).toEqual(template);
    });

    it('a field becomes url-type only when its values are links', async () => {
      const boardId = await mainBoardId();
      const field = (await post('/api/fields', { key: 'ref', label: 'Ref', type: 'text', position: 50 })).json();
      const task = (await post('/api/tasks', { boardId, title: 'Ref', values: { [field.id]: 'javascript:alert(1)' } })).json();

      const res = await patch(`/api/fields/${field.id}`, { version: field.version, type: 'url' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid', issues: [{ path: ['type'] }] });

      await patch(`/api/tasks/${task.id}`, { version: task.version, values: { [field.id]: 'https://ref.example' } });
      expect((await patch(`/api/fields/${field.id}`, { version: field.version, type: 'url' })).statusCode).toBe(200);
    });
  });

  describe('GET /api/tasks checks its query', () => {
    const list = (qs: string) => app.inject({ method: 'GET', url: `/api/tasks?${qs}` });

    it('a repeated q is refused with 400 invalid and its issues, not a 500', async () => {
      const res = await list('q=one&q=two');
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid', issues: [expect.objectContaining({ path: ['q'] })] });
    });

    it('an unknown scope and a repeated boardId are refused too; a good query still lists', async () => {
      expect((await list('scope=everything')).json()).toMatchObject({ error: 'invalid', issues: [expect.objectContaining({ path: ['scope'] })] });
      expect((await list('boardId=a&boardId=b')).statusCode).toBe(400);
      const boardId = await mainBoardId();
      const task = await newTask(boardId, 'Listed');
      const ok = await list(`scope=board&boardId=${boardId}&q=listed`);
      expect(ok.statusCode).toBe(200);
      expect(ok.json().map((t: any) => t.id)).toEqual([task.id]);
    });
  });

  describe('GET /api/tasks?q= finds a task as the web search does', () => {
    const find = async (scope: string, q: string) =>
      (await app.inject({ method: 'GET', url: `/api/tasks?scope=${scope}&q=${encodeURIComponent(q)}` })).json().map((t: any) => t.title);

    it('an archived task matches by its sector name and its select label, case-insensitively', async () => {
      const boardId = await mainBoardId();
      const sector = (await post('/api/sectors', { name: 'Infrastructure', color: 'teal', position: 20 })).json();
      const field = (
        await post('/api/fields', {
          key: 'stage', label: 'Stage', type: 'select', position: 60,
          config: { options: [{ id: 'rev', label: 'In review', color: 'blue' }, { id: 'ok', label: 'Approved', color: 'green' }] },
        })
      ).json();
      const task = (await post('/api/tasks', { boardId, title: 'Rotate certificates', sectorId: sector.id, values: { [field.id]: 'rev' } })).json();
      const archived = await patch(`/api/tasks/${task.id}`, { version: task.version, archivedAt: new Date().toISOString() });
      expect(archived.statusCode).toBe(200);
      await newTask(boardId, 'Water the plants');

      expect(await find('archive', 'INFRASTRUCTURE')).toEqual(['Rotate certificates']);
      expect(await find('archive', 'in review')).toEqual(['Rotate certificates']);
      // An option it doesn't have, or the field's own label, isn't a match
      expect(await find('archive', 'approved')).toEqual([]);
      expect(await find('archive', 'stage')).toEqual([]);
      // The scope still holds: it isn't on a board or in the trash
      expect(await find('board', 'infrastructure')).toEqual([]);
      expect(await find('trash', 'infrastructure')).toEqual([]);
    });

    it('still matches title and notes, case-insensitively; a blank q lists the whole scope', async () => {
      const boardId = await mainBoardId();
      const one = (await post('/api/tasks', { boardId, title: 'Call the bank', notes: 'Ask about the SEARCHTERM fee' })).json();
      await newTask(boardId, 'Something else');
      expect(await find('board', 'searchterm')).toEqual(['Call the bank']);
      expect(await find('board', 'CALL THE')).toEqual(['Call the bank']);
      const all = (await app.inject({ method: 'GET', url: '/api/tasks?scope=board&q=%20' })).json();
      expect(all.map((t: any) => t.id)).toContain(one.id);
      expect(all.length).toBeGreaterThan(1);
    });
  });

  describe('repeat time zone', () => {
    it('with no Settings zone, a repeat time is in the server zone (TZ), not UTC', async () => {
      // 07:00 in New York
      const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
      const zoned = openDb(':memory:');
      migrate(zoned);
      await seed(zoned, clock);
      const config = loadConfig({ DATA_DIR: './data', TZ: 'America/New_York' });
      const zonedApp = buildApp({ db: zoned, bus: new EventBus(), config, clock });
      await zonedApp.ready();
      try {
        const settings = (await zonedApp.inject({ method: 'GET', url: '/api/settings' })).json();
        expect(settings.display.timeZone).toBeNull();

        const boards = (await zonedApp.inject({ method: 'GET', url: '/api/boards' })).json();
        const created = await zonedApp.inject({
          method: 'POST',
          url: '/api/tasks',
          payload: {
            boardId: boards[0].id,
            title: 'Morning check',
            eta: '2026-12-13T14:00:00.000Z', // 09:00 in New York
            repeat: { freq: 'day', interval: 1, anchor: 'eta', time: '09:00' },
          },
        });
        expect(created.statusCode).toBe(200);

        const landed = await zonedApp.inject({
          method: 'POST',
          url: `/api/tasks/${created.json().id}/land`,
          headers: { 'content-type': 'application/json' },
        });
        expect(landed.statusCode).toBe(200);
        // 09:00 the next day in New York (UTC-5), not 09:00 UTC
        expect(landed.json().next.eta).toBe('2026-12-14T14:00:00.000Z');
      } finally {
        await zonedApp.close();
        zoned.close();
      }
    });
  });
});
