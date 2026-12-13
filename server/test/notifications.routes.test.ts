import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { createTestDb, failing } from './helpers.ts';
import { seed } from '../src/seed.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { signAck } from '../src/notify/acktoken.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as alarmsRepo from '../src/repo/alarms.ts';
import * as channelsRepo from '../src/repo/channels.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { Notification, ServerEvent, Task } from '../../shared/src/types.ts';

const T0 = Date.UTC(2026, 11, 14, 12, 0);
const iso = (ms: number) => new Date(ms).toISOString();

describe('notification and channel routes', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let events: ServerEvent[];
  let clock: ReturnType<typeof fakeClock>;
  let boardId: string;

  beforeEach(async () => {
    db = createTestDb();
    clock = fakeClock(T0);
    await seed(db, clock);
    const bus = new EventBus();
    events = [];
    bus.subscribe((e) => events.push(e));
    boardId = boardsRepo.list(db).find((b) => b.placement === 'main')!.id;
    app = buildApp({ db, bus, clock, config: loadConfig({}) });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  function addTask(draft: Partial<Task> = {}): Task {
    return tasksRepo.insert(db, { boardId, title: 'Call dentist', ...draft }, iso(clock.now()));
  }

  function addNotification(draft: Partial<Notification>, at = clock.now()): Notification {
    return notificationsRepo.insert(db, { level: 2, message: 'Something', ...draft }, iso(at));
  }

  const notificationUpserts = () =>
    events.filter((e) => e.type === 'upsert' && e.entity === 'notification');

  describe('notifications', () => {
    it('GET /api/notifications lists newest first and honours limit', async () => {
      addNotification({ message: 'oldest' }, T0 - 3000);
      addNotification({ message: 'middle' }, T0 - 2000);
      addNotification({ message: 'newest' }, T0 - 1000);

      const all = await app.inject({ method: 'GET', url: '/api/notifications' });
      expect(all.statusCode).toBe(200);
      expect(all.json().map((n: Notification) => n.message)).toEqual(['newest', 'middle', 'oldest']);

      const two = await app.inject({ method: 'GET', url: '/api/notifications?limit=2' });
      expect(two.json().map((n: Notification) => n.message)).toEqual(['newest', 'middle']);

      const bad = await app.inject({ method: 'GET', url: '/api/notifications?limit=zero' });
      expect(bad.statusCode).toBe(400);
    });

    it('POST /api/notifications/:id/ack acknowledges it and its task everywhere', async () => {
      const task = addTask();
      const alarm = alarmsRepo.insert(
        db,
        { taskId: task.id, kind: 'at', at: iso(T0 - 60_000), firedAt: iso(T0 - 60_000) },
        iso(T0)
      );
      const note = addNotification({ taskId: task.id, alarmId: alarm.id });

      const res = await app.inject({ method: 'POST', url: `/api/notifications/${note.id}/ack`, headers: { 'content-type': 'application/json' } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ id: note.id, acknowledgedAt: iso(T0) });

      expect(alarmsRepo.get(db, alarm.id).acknowledgedAt).toBe(iso(T0));
      expect(tasksRepo.get(db, task.id).ackLevel).toBe(2);
      expect(notificationUpserts()).toEqual([
        { type: 'upsert', entity: 'notification', data: expect.objectContaining({ id: note.id, acknowledgedAt: iso(T0) }) },
      ]);

      const missing = await app.inject({ method: 'POST', url: '/api/notifications/nope/ack' , headers: { 'content-type': 'application/json' } });
      expect(missing.statusCode).toBe(404);
    });

    it('acknowledging an acknowledged notification again changes nothing', async () => {
      const task = addTask();
      const note = addNotification({ taskId: task.id });
      const token = signAck(note.id, secretsRepo.get(db, 'server_secret')!);

      await app.inject({ method: 'POST', url: `/api/notifications/${note.id}/ack`, headers: { 'content-type': 'application/json' } });
      const acked = tasksRepo.get(db, task.id);
      const eventCount = events.length;
      clock.advance(60_000);

      const again = await app.inject({ method: 'POST', url: `/api/notifications/${note.id}/ack`, headers: { 'content-type': 'application/json' } });
      expect(again.statusCode).toBe(200);
      expect(again.json()).toMatchObject({ id: note.id, acknowledgedAt: iso(T0) });
      // An ntfy double tap on the Acknowledge action.
      for (let i = 0; i < 2; i++) {
        expect((await app.inject({ method: 'POST', url: `/api/ack/${token}` })).statusCode).toBe(200);
      }

      const after = tasksRepo.get(db, task.id);
      expect(after.version).toBe(acked.version);
      expect(after.ackAt).toBe(acked.ackAt);
      expect(events).toHaveLength(eventCount);
    });

    it('POST /api/notifications/ack-all acknowledges every open notification', async () => {
      const a = addTask({ title: 'A' });
      const b = addTask({ title: 'B' });
      addNotification({ taskId: a.id });
      addNotification({ taskId: a.id });
      addNotification({ taskId: b.id });
      addNotification({ taskId: null, message: 'No task' });
      addNotification({ taskId: null, acknowledgedAt: iso(T0 - 1000) });

      const res = await app.inject({ method: 'POST', url: '/api/notifications/ack-all' , headers: { 'content-type': 'application/json' } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ acknowledged: 4 });

      expect(notificationsRepo.list(db).every((n) => n.acknowledgedAt !== null)).toBe(true);
      expect(notificationUpserts()).toHaveLength(4);
    });

    it('POST /api/notifications/ack-all acknowledges all or nothing', async () => {
      const a = addTask({ title: 'A' });
      const b = addTask({ title: 'B' });
      addNotification({ taskId: a.id });
      addNotification({ taskId: b.id });
      addNotification({ taskId: null, message: 'No task' });
      const rows = () => ({ tasks: tasksRepo.list(db, { scope: 'all' }), notifications: notificationsRepo.list(db) });
      const before = rows();

      // The last write fails: the one for the notification without a task.
      const res = await failing(
        db,
        'UPDATE ON notification',
        () => app.inject({ method: 'POST', url: '/api/notifications/ack-all', headers: { 'content-type': 'application/json' } }),
        'OLD.task_id IS NULL'
      );
      expect(res.statusCode).toBe(500);

      expect(rows()).toEqual(before);
      expect(events).toEqual([]);
    });

    it('POST /api/ack/:token acknowledges with a valid token and rejects bad ones', async () => {
      const task = addTask();
      const note = addNotification({ taskId: task.id });
      const other = addNotification({ taskId: task.id });
      const secret = secretsRepo.get(db, 'server_secret')!;

      const forged = [
        signAck(note.id, 'not-the-secret'),
        `${other.id}.${signAck(note.id, secret).split('.')[1]}`,
        'nonsense',
        '.',
        `${note.id}.`,
        `${'x'.repeat(40)}.${'y'.repeat(43)}`,
      ];
      for (const token of forged) {
        const res = await app.inject({ method: 'POST', url: `/api/ack/${encodeURIComponent(token)}` });
        expect(res.statusCode, token).toBe(401);
      }
      expect(notificationsRepo.get(db, note.id).acknowledgedAt).toBeNull();

      const ok = await app.inject({ method: 'POST', url: `/api/ack/${signAck(note.id, secret)}` });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toEqual({ ok: true });
      expect(notificationsRepo.get(db, note.id).acknowledgedAt).toBe(iso(T0));
      expect(notificationUpserts()).toContainEqual({
        type: 'upsert',
        entity: 'notification',
        data: expect.objectContaining({ id: note.id }),
      });
    });

    it('POST /api/ack/:token ignores whatever body the ntfy client sends', async () => {
      const note = addNotification({ taskId: addTask().id });
      const url = `/api/ack/${signAck(note.id, secretsRepo.get(db, 'server_secret')!)}`;

      for (const [contentType, payload] of [
        ['application/json', ''],
        ['application/json', '{not json'],
        ['text/plain;charset=UTF-8', ''],
        ['application/x-www-form-urlencoded', 'a=b'],
      ]) {
        const res = await app.inject({ method: 'POST', url, headers: { 'content-type': contentType }, payload });
        expect(res.statusCode, contentType).toBe(200);
      }
    });

    it('deleting a task emits deletes for its notifications', async () => {
      const task = addTask({ trashedAt: iso(T0) });
      const note = addNotification({ taskId: task.id });

      const res = await app.inject({ method: 'DELETE', url: `/api/tasks/${task.id}`, headers: { 'content-type': 'application/json' } });
      expect(res.statusCode).toBe(200);
      expect(events).toContainEqual({ type: 'delete', entity: 'notification', id: note.id });
    });

    it('POST /api/tasks/:id/ack emits the acknowledged notifications', async () => {
      const task = addTask();
      const note = addNotification({ taskId: task.id });

      const res = await app.inject({ method: 'POST', url: `/api/tasks/${task.id}/ack`, headers: { 'content-type': 'application/json' } });
      expect(res.statusCode).toBe(200);
      expect(notificationUpserts()).toEqual([
        { type: 'upsert', entity: 'notification', data: expect.objectContaining({ id: note.id, acknowledgedAt: iso(T0) }) },
      ]);
    });
  });

  describe('channels', () => {
    const SECRET_TOKEN = 'tk_live_7f3a9c2e';
    const config = (extra: Record<string, unknown> = {}) => ({
      server: 'https://ntfy.example',
      topic: 'ss-test',
      priorityMap: [2, 3, 4, 5],
      ...extra,
    });
    const put = (payload: object) => app.inject({ method: 'PUT', url: '/api/channels/ntfy', payload, headers: { 'content-type': 'application/json' } });
    const storedToken = () => channelsRepo.findByType(db, 'ntfy')!.config.token;

    it('GET /api/channels/ntfy returns a disabled default before it is configured', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/channels/ntfy' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        type: 'ntfy',
        enabled: false,
        config: { server: 'https://ntfy.sh', topic: '', token: null, hasToken: false, priorityMap: [2, 3, 4, 5] },
      });
    });

    it('GET never returns the token', async () => {
      const saved = await put({ enabled: true, config: config({ token: SECRET_TOKEN }) });
      expect(saved.statusCode).toBe(200);
      expect(storedToken()).toBe(SECRET_TOKEN);
      expect(saved.json().config).toMatchObject({ token: '••••', hasToken: true });

      const reads = [
        saved,
        await app.inject({ method: 'GET', url: '/api/channels/ntfy' }),
        await app.inject({ method: 'GET', url: '/api/bootstrap' }),
      ];
      for (const res of reads) {
        expect(res.statusCode).toBe(200);
        expect(res.payload).not.toContain(SECRET_TOKEN);
      }
      expect(reads[1].json().config).toMatchObject({ token: '••••', hasToken: true });
      expect(JSON.stringify(events)).not.toContain(SECRET_TOKEN);
    });

    it('PUT without a token keeps it, the redaction marker keeps it, null clears it', async () => {
      await put({ enabled: true, config: config({ token: SECRET_TOKEN }) });

      await put({ enabled: true, config: config({ topic: 'renamed' }) });
      expect(storedToken()).toBe(SECRET_TOKEN);
      expect(channelsRepo.findByType(db, 'ntfy')!.config.topic).toBe('renamed');

      await put({ enabled: true, config: config({ token: '••••' }) });
      expect(storedToken()).toBe(SECRET_TOKEN);

      const cleared = await put({ enabled: true, config: config({ token: null }) });
      expect(storedToken()).toBeNull();
      expect(cleared.json().config).toMatchObject({ token: null, hasToken: false });
    });

    it('PUT to another server clears the token unless a new one is sent', async () => {
      await put({ enabled: true, config: config({ token: SECRET_TOKEN }) });

      // The same server, written another way, keeps it
      await put({ enabled: true, config: config({ server: 'https://ntfy.example/' }) });
      expect(storedToken()).toBe(SECRET_TOKEN);

      const moved = await put({ enabled: true, config: config({ server: 'https://other.example' }) });
      expect(storedToken()).toBeNull();
      expect(moved.json().config).toMatchObject({ token: null, hasToken: false });

      await put({ enabled: true, config: config({ token: SECRET_TOKEN }) });
      await put({ enabled: true, config: config({ server: 'https://other.example', token: '••••' }) });
      expect(storedToken()).toBeNull();

      await put({ enabled: true, config: config({ token: SECRET_TOKEN }) });
      await put({ enabled: true, config: config({ server: 'https://other.example', token: 'tk_other' }) });
      expect(storedToken()).toBe('tk_other');
    });

    it('PUT validates the config and the version', async () => {
      expect((await put({ enabled: true, config: config({ server: 'ftp://ntfy.example' }) })).statusCode).toBe(400);
      expect((await put({ enabled: true, config: config({ priorityMap: [2, 3, 4, 9] }) })).statusCode).toBe(400);
      expect((await put({ enabled: true, config: config({ topic: '' }) })).statusCode).toBe(400);
      expect((await put({ enabled: true, config: config({ topic: 'has space' }) })).statusCode).toBe(400);
      expect((await put({ enabled: false, config: config({ topic: '' }) })).statusCode).toBe(200);

      const current = channelsRepo.findByType(db, 'ntfy')!;
      expect((await put({ enabled: true, version: current.version - 1, config: config() })).statusCode).toBe(409);
      expect((await put({ enabled: true, version: current.version, config: config() })).statusCode).toBe(200);
    });

    it('POST /api/channels/ntfy/test sends a test message through the configured server', async () => {
      const bodies: string[] = [];
      const stub: Server = createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          bodies.push(body);
          res.end('{}');
        });
      });
      await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', () => resolve()));
      const port = (stub.address() as AddressInfo).port;

      try {
        const unconfigured = await app.inject({ method: 'POST', url: '/api/channels/ntfy/test' , headers: { 'content-type': 'application/json' } });
        expect(unconfigured.statusCode).toBe(400);

        await put({ enabled: false, config: config({ server: `http://127.0.0.1:${port}` }) });
        const res = await app.inject({ method: 'POST', url: '/api/channels/ntfy/test' , headers: { 'content-type': 'application/json' } });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toEqual({ ok: true });
        expect(JSON.parse(bodies[0])).toMatchObject({ topic: 'ss-test', title: 'Slipstream', priority: 3 });
      } finally {
        await new Promise<void>((resolve) => stub.close(() => resolve()));
      }
    });
  });
});
