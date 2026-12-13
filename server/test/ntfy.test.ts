import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestDb } from './helpers.ts';
import { seed } from '../src/seed.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { sendNtfy } from '../src/notify/ntfy.ts';
import { createDispatcher } from '../src/notify/dispatcher.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as channelsRepo from '../src/repo/channels.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import type { ServerEvent } from '../../shared/src/types.ts';

interface Received {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('ntfy', () => {
  let stub: Server;
  let base: string;
  let received: Received[];
  let status: number;

  beforeAll(async () => {
    stub = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        received.push({ method: req.method, url: req.url, headers: req.headers, body });
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(status === 200 ? '{"id":"msg1"}' : '{"error":"forbidden"}');
      });
    });
    base = `http://127.0.0.1:${await listen(stub)}`;
  });

  afterAll(async () => {
    await close(stub);
  });

  beforeEach(() => {
    received = [];
    status = 200;
  });

  it('posts topic/title/priority/click/action with bearer token', async () => {
    const result = await sendNtfy(
      { server: base, topic: 'ss-test', token: 'tk_test_token' },
      {
        title: 'Call dentist',
        body: 'Call dentist — ETA 10:00',
        priority: 4,
        clickUrl: 'https://ss.example/#/task/T1',
        ackUrl: 'https://ss.example/api/ack/N1.sig',
      },
      fetch
    );

    expect(result).toEqual({ ok: true });
    expect(received).toHaveLength(1);
    expect(received[0].method).toBe('POST');
    expect(received[0].url).toBe('/');
    expect(received[0].headers.authorization).toBe('Bearer tk_test_token');
    expect(received[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(received[0].body)).toEqual({
      topic: 'ss-test',
      title: 'Call dentist',
      message: 'Call dentist — ETA 10:00',
      priority: 4,
      click: 'https://ss.example/#/task/T1',
      actions: [
        {
          action: 'http',
          label: 'Acknowledge',
          url: 'https://ss.example/api/ack/N1.sig',
          method: 'POST',
          clear: true,
        },
      ],
    });
  });

  it('omits the token, click and actions when they are not set', async () => {
    const result = await sendNtfy(
      { server: base, topic: 'ss-test', token: null },
      { title: 'Slipstream', body: 'Test', priority: 3 },
      fetch
    );

    expect(result).toEqual({ ok: true });
    expect(received[0].headers.authorization).toBeUndefined();
    expect(JSON.parse(received[0].body)).toEqual({
      topic: 'ss-test',
      title: 'Slipstream',
      message: 'Test',
      priority: 3,
    });
  });

  it('reports an HTTP error status instead of throwing', async () => {
    status = 403;
    const result = await sendNtfy(
      { server: base, topic: 'ss-test', token: 'wrong' },
      { title: 'Slipstream', body: 'Test', priority: 3 },
      fetch
    );

    expect(result).toEqual({ ok: false, error: 'HTTP 403: {"error":"forbidden"}' });
  });

  it('network error recorded in deliveries, not thrown', async () => {
    const dead = createServer();
    const deadPort = await listen(dead);
    await close(dead);

    const db = createTestDb();
    const clock = fakeClock(Date.UTC(2026, 11, 14, 12, 0));
    await seed(db, clock);
    const bus = new EventBus();
    const events: ServerEvent[] = [];
    bus.subscribe((e) => events.push(e));
    const now = new Date(clock.now()).toISOString();

    channelsRepo.insert(
      db,
      {
        enabled: true,
        config: {
          server: `http://127.0.0.1:${deadPort}`,
          topic: 'ss-test',
          token: null,
          priorityMap: [2, 3, 4, 5],
        },
      },
      now
    );
    const boardId = boardsRepo.list(db)[0].id;
    const task = tasksRepo.insert(db, { boardId, title: 'Call dentist' }, now);
    const note = notificationsRepo.insert(
      db,
      { taskId: task.id, level: 2, message: 'Call dentist — alarm' },
      now
    );

    const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz: 'UTC' });
    await expect(dispatcher.deliver(note, task)).resolves.toBeUndefined();

    const stored = notificationsRepo.get(db, note.id);
    expect(stored.deliveries.ntfy).toMatchObject({ ok: false, at: now });
    expect(stored.deliveries.ntfy.error).toMatch(/ECONNREFUSED/);
    expect(events).toContainEqual({
      type: 'upsert',
      entity: 'notification',
      data: expect.objectContaining({ id: note.id, deliveries: stored.deliveries }),
    });

    db.close();
  });
});
