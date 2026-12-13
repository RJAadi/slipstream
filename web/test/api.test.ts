import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.ts';

function stubFetch(status = 200, body: unknown = { ok: true }) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('api mutations', () => {
  it('send a JSON {} body even when the route takes none', async () => {
    const fetch = stubFetch();
    await api.tasks.land('t1');
    await api.alarms.delete('a1');
    await api.demo.load();
    for (const [, init] of fetch.mock.calls as unknown as [string, RequestInit][]) {
      expect(init.body).toBe('{}');
      expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    }
    expect(fetch.mock.calls.map((c) => [(c as unknown[])[0], ((c as unknown[])[1] as RequestInit).method])).toEqual([
      ['/api/tasks/t1/land', 'POST'],
      ['/api/alarms/a1', 'DELETE'],
      ['/api/demo', 'POST'],
    ]);
  });

  it('send the body routes need', async () => {
    const fetch = stubFetch();
    await api.tasks.hold('t1', '2026-12-13T15:00:00.000Z');
    await api.tasks.pin('t1', true);
    await api.tasks.addAlarm('t1', { kind: 'before_eta', offsetMs: 900000 });
    const bodies = fetch.mock.calls.map((c) => JSON.parse(((c as unknown[])[1] as RequestInit).body as string));
    expect(bodies).toEqual([
      { until: '2026-12-13T15:00:00.000Z' },
      { pinned: true },
      { kind: 'before_eta', offsetMs: 900000 },
    ]);
  });

  it('reach the notification routes: the history, one ack and ack all', async () => {
    const fetch = stubFetch();
    await api.notifications.list(50);
    await api.notifications.ack('n 1');
    await api.notifications.ackAll();
    const calls = fetch.mock.calls as unknown as [string, RequestInit | undefined][];
    expect(calls.map(([url, init]) => [url, init?.method ?? 'GET'])).toEqual([
      ['/api/notifications?limit=50', 'GET'],
      ['/api/notifications/n%201/ack', 'POST'],
      ['/api/notifications/ack-all', 'POST'],
    ]);
    for (const [, init] of calls.slice(1)) {
      expect(init?.body).toBe('{}');
      expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    }
  });

  it('send Settings’ changes as JSON: create, PATCH, delete with a move target, reorder', async () => {
    const fetch = stubFetch();
    await api.sectors.create({ name: 'Infra', color: 'teal', position: 0 });
    await api.fields.patch('f1', { label: 'Stage', version: 2 });
    await api.boards.delete('b1', 'b2');
    await api.boards.delete('b3');
    await api.templates.reorder(['t2', 't1']);
    const calls = fetch.mock.calls as unknown as [string, RequestInit][];
    for (const [, init] of calls) expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(calls.map(([url, init]) => `${init.method} ${url} ${init.body}`)).toEqual([
      'POST /api/sectors {"name":"Infra","color":"teal","position":0}',
      'PATCH /api/fields/f1 {"label":"Stage","version":2}',
      'DELETE /api/boards/b1?moveTasksTo=b2 {}',
      'DELETE /api/boards/b3 {}',
      'POST /api/templates/reorder {"ids":["t2","t1"]}',
    ]);
  });

  it('keep the issues of a 400 invalid', async () => {
    stubFetch(400, { error: 'invalid', issues: [{ code: 'custom', path: ['type'], message: 'Some values are not links' }] });
    const err = await api.fields.patch('f1', { type: 'url', version: 1 }).catch((e) => e);
    expect(err).toMatchObject({ status: 400, code: 'invalid', issues: [{ path: ['type'], message: 'Some values are not links' }] });
  });

  it('turn an error body into an ApiError with its code', async () => {
    stubFetch(400, { error: 'hold_in_past', message: 'Hold until must be in the future' });
    const err = await api.tasks.hold('t1', '2000-01-01T00:00:00.000Z').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, code: 'hold_in_past', detail: 'Hold until must be in the future' });
  });
});
