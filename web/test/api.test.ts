import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, onSignedOut } from '../src/lib/api.ts';

function stubFetch(status = 200, body: unknown = { ok: true }) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
  onSignedOut(null);
});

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

describe('signed out', () => {
  it('a 401 unauthorized from any call tells the signed-out handler, and still rejects', async () => {
    const handler = vi.fn();
    onSignedOut(handler);
    stubFetch(401, { error: 'unauthorized' });
    await expect(api.bootstrap.get()).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    await expect(api.tasks.land('t1')).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('a wrong passcode is a 401 too, but not a sign-out', async () => {
    const handler = vi.fn();
    onSignedOut(handler);
    stubFetch(401, { error: 'invalid_passcode' });
    await expect(api.auth.login('nope')).rejects.toMatchObject({ code: 'invalid_passcode' });
    stubFetch(401, { error: 'invalid_current' });
    await expect(api.security.passcode({ current: 'x', next: 'yyyy' })).rejects.toMatchObject({ code: 'invalid_current' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps the wait a 429 gives', async () => {
    stubFetch(429, { error: 'rate_limited', retryAfterMs: 4000 });
    await expect(api.auth.login('nope')).rejects.toMatchObject({ status: 429, code: 'rate_limited', retryAfterMs: 4000 });
  });
});

describe('the Settings routes of Task 19', () => {
  it('reach auth, security, backups, cleanup, channels, about and delete forever', async () => {
    const fetch = stubFetch();
    await api.auth.status();
    await api.auth.login('1234');
    await api.security.passcode({ next: null, current: 'old1' });
    await api.security.signOutAll();
    await api.backups.list();
    await api.backups.create();
    await api.backups.remove('slipstream-20261213-120000.json');
    await api.backups.restore({ name: 'slipstream-20261213-120000.json' });
    await api.backups.restoreFile('{"format":"slipstream-backup"}');
    await api.cleanup.run(true);
    await api.channels.ntfy.get();
    await api.channels.ntfy.put({ enabled: false, version: 2, config: { server: 'https://ntfy.sh', topic: '', priorityMap: [2, 3, 4, 5] } });
    await api.channels.ntfy.test();
    await api.about.get();
    await api.tasks.destroy('t 1');
    const calls = fetch.mock.calls as unknown as [string, RequestInit | undefined][];
    expect(calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}${init?.body !== undefined ? ` ${init.body}` : ''}`)).toEqual([
      'GET /api/auth/status',
      'POST /api/auth/login {"passcode":"1234"}',
      'POST /api/security/passcode {"next":null,"current":"old1"}',
      'POST /api/security/signout-all {}',
      'GET /api/backups',
      'POST /api/backups {}',
      'DELETE /api/backups/slipstream-20261213-120000.json {}',
      'POST /api/backups/restore {"name":"slipstream-20261213-120000.json"}',
      'POST /api/backups/restore {"format":"slipstream-backup"}',
      'POST /api/cleanup {"dryRun":true}',
      'GET /api/channels/ntfy',
      'PUT /api/channels/ntfy {"enabled":false,"version":2,"config":{"server":"https://ntfy.sh","topic":"","priorityMap":[2,3,4,5]}}',
      'POST /api/channels/ntfy/test {}',
      'GET /api/about',
      'DELETE /api/tasks/t%201 {}',
    ]);
    for (const [, init] of calls) if (init?.method) expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(api.backups.downloadUrl('slipstream-20261213-120000.json')).toBe('/api/backups/slipstream-20261213-120000.json');
  });
});
