import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { systemClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { FastifyInstance } from 'fastify';
import type { Bootstrap } from '../../shared/src/types.ts';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('app', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let tempDir: string;

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);

    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });

    // Create temp dir for static files
    tempDir = mkdtempSync(join(tmpdir(), 'slipstream-test-'));
    writeFileSync(join(tempDir, 'index.html'), '<html><body>Test</body></html>');

    await seed(db, systemClock);
    app = buildApp({ db, bus, config, clock: systemClock, webRoot: tempDir });
    await app.ready();
  });

  afterEach(async () => {
    if (app) await app.close();
    if (db) db.close();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it('health', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.statusCode).toBe(200);
    const data = JSON.parse(response.payload);
    // The app version, without npm's npm_package_version (plain `node server/dist/main.js`)
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    expect(data).toEqual({ ok: true, version });
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('bootstrap shape after seed', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
    });

    expect(response.statusCode).toBe(200);
    const data: Bootstrap = JSON.parse(response.payload);

    expect(data.boards).toHaveLength(2);
    expect(data.sectors).toHaveLength(5);
    expect(data.fields).toHaveLength(7);
    expect(data.auth.required).toBe(false);
  });

  it('bootstrap carries the server zone (TZ), whatever Settings says', async () => {
    const zoned = openDb(':memory:');
    migrate(zoned);
    await seed(zoned, systemClock);
    const config = loadConfig({ DATA_DIR: './data', TZ: 'America/New_York' });
    const zonedApp = buildApp({ db: zoned, bus: new EventBus(), config, clock: systemClock });
    await zonedApp.ready();
    try {
      const bootstrap = async (): Promise<Bootstrap> => (await zonedApp.inject({ method: 'GET', url: '/api/bootstrap' })).json();
      expect((await bootstrap()).serverTimeZone).toBe('America/New_York');

      // A Settings zone changes what the server uses, not the zone it falls back to on System
      const patched = await zonedApp.inject({ method: 'PATCH', url: '/api/settings', payload: { display: { timeZone: 'Asia/Tokyo' } } });
      expect(patched.statusCode).toBe(200);
      expect((await bootstrap()).serverTimeZone).toBe('America/New_York');
    } finally {
      await zonedApp.close();
      zoned.close();
    }
  });

  it('the server zone in the deps is the one the routes use (worked out once, in main)', async () => {
    const zoned = openDb(':memory:');
    migrate(zoned);
    await seed(zoned, systemClock);
    // The config says New York; the zone main worked out (and passes) says Tokyo
    const config = loadConfig({ DATA_DIR: './data', TZ: 'America/New_York' });
    const zonedApp = buildApp({ db: zoned, bus: new EventBus(), config, clock: systemClock, tz: 'Asia/Tokyo' });
    await zonedApp.ready();
    try {
      const bootstrap: Bootstrap = (await zonedApp.inject({ method: 'GET', url: '/api/bootstrap' })).json();
      expect.soft(bootstrap.serverTimeZone).toBe('Asia/Tokyo');
      const boardId = bootstrap.boards.find((b) => b.placement === 'main')!.id;

      // A daily 09:00 repeat lands into the next 09:00 in that zone (00:00 UTC), not New York's (14:00 UTC)
      const created = await zonedApp.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: {
          boardId,
          title: 'Water the plants',
          eta: new Date(systemClock.now() + 3_600_000).toISOString(),
          repeat: { freq: 'day', interval: 1, anchor: 'landed', time: '09:00' },
        },
      });
      expect(created.statusCode, created.payload).toBe(200);
      const landed = await zonedApp.inject({ method: 'POST', url: `/api/tasks/${created.json().id}/land`, payload: {} });
      expect(landed.statusCode).toBe(200);
      const tasks: Bootstrap['tasks'] = (await zonedApp.inject({ method: 'GET', url: '/api/tasks' })).json();
      const next = tasks.find((t) => t.title === 'Water the plants' && t.status !== 'landed');
      expect(next?.eta?.slice(11, 16)).toBe('00:00');
    } finally {
      await zonedApp.close();
      zoned.close();
    }
  });

  it('the event stream tells proxies not to buffer it', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as { port: number };
    const abort = new AbortController();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/events`, { signal: abort.signal });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/event-stream');
      expect(res.headers.get('cache-control')).toBe('no-cache');
      // nginx buffers proxied responses unless told otherwise
      expect(res.headers.get('x-accel-buffering')).toBe('no');
    } finally {
      abort.abort();
    }
  });

  it('SSE delivers upsert after POST /api/sectors', async () => {
    // Listen on a real port for SSE
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as any).port;

    // AbortController for cleanup
    const abortController = new AbortController();

    try {
      // Open SSE connection
      const eventSource = new Promise<any>((resolve, reject) => {
        let buffer = '';
        let connected = false;

        fetch(`http://127.0.0.1:${port}/api/events`, { signal: abortController.signal })
          .then(response => {
            if (!response.body) {
              reject(new Error('No response body'));
              return;
            }
            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            const readChunk = (): void => {
              reader.read().then(({ done, value }) => {
                if (done) return;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                  if (line.startsWith(': ')) {
                    // Connection established
                    connected = true;
                    continue;
                  }
                  if (line.startsWith('data: ')) {
                    const data = JSON.parse(line.slice(6));
                    resolve(data);
                    return;
                  }
                }

                readChunk();
              }).catch(reject);
            };

            readChunk();
          })
          .catch(reject);
      });

      // Wait a bit for connection to establish
      await new Promise(resolve => setTimeout(resolve, 100));

      // Create a sector via real HTTP
      const createResponse = await fetch(`http://127.0.0.1:${port}/api/sectors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Test', color: 'teal', position: 0 }),
      });

      expect(createResponse.status).toBe(200);

      // Wait for the SSE event
      const event = await eventSource;
      expect(event.type).toBe('upsert');
      expect(event.entity).toBe('sector');
      expect(event.data.name).toBe('Test');
    } finally {
      // Clean up
      abortController.abort();
    }
  });

  it('unknown /api route 404 JSON; non-api GET serves index.html', async () => {
    // Unknown API route should return JSON 404
    const apiResponse = await app.inject({
      method: 'GET',
      url: '/api/unknown',
    });

    expect(apiResponse.statusCode).toBe(404);
    expect(apiResponse.headers['content-type']).toContain('application/json');

    // Non-API route should serve index.html
    const staticResponse = await app.inject({
      method: 'GET',
      url: '/some/path',
    });

    expect(staticResponse.statusCode).toBe(200);
    expect(staticResponse.payload).toContain('<html>');
  });

  it('no response may be framed by another page: the app, its files, the API and its errors', async () => {
    writeFileSync(join(tempDir, 'app.js'), 'console.log(1)');
    const responses = [
      await app.inject({ method: 'GET', url: '/' }),
      await app.inject({ method: 'GET', url: '/some/path' }),
      await app.inject({ method: 'GET', url: '/app.js' }),
      await app.inject({ method: 'GET', url: '/api/health' }),
      await app.inject({ method: 'GET', url: '/api/bootstrap' }),
      await app.inject({ method: 'GET', url: '/api/unknown' }),
      await app.inject({ method: 'POST', url: '/api/tasks', headers: { 'content-type': 'application/json' }, payload: {} }),
      await app.inject({ method: 'POST', url: '/api/tasks', payload: 'x' }),
      await app.inject({ method: 'GET', url: '/api/bootstrap', headers: { host: 'rebind.attacker.example' } }),
    ];
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200, 404, 400, 415, 403]);
    for (const res of responses) {
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    }
  });

  it('an encoded /api path that matches no route is a JSON 404, not index.html', async () => {
    for (const url of ['/%61pi/unknown', '/%61%70%69/unknown?x=1', '/api%2Funknown']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.headers['content-type'], url).toContain('application/json');
    }
    // Other encoded paths still get the app.
    const page = await app.inject({ method: 'GET', url: '/some%20path' });
    expect(page.statusCode).toBe(200);
    expect(page.payload).toContain('<html>');
  });

  it('a 400 invalid echoes at most 20 issues, and says when there were more', async () => {
    const huge = await app.inject({ method: 'POST', url: '/api/boards/reorder', payload: { ids: Array(10_000).fill(5) } });
    expect(huge.statusCode).toBe(400);
    const body = huge.json();
    expect(body.error).toBe('invalid');
    expect(body.issues.length).toBeLessThanOrEqual(20);
    expect(body.issues[0].path).toEqual(['ids', 0]);
    expect(body.truncated).toBe(true);
    expect(huge.payload.length).toBeLessThan(10_000);

    // A short list comes back whole, with no flag
    const few = await app.inject({ method: 'POST', url: '/api/boards/reorder', payload: { ids: [5, 6] } });
    expect(few.statusCode).toBe(400);
    expect(few.json().issues).toHaveLength(2);
    expect(few.json()).not.toHaveProperty('truncated');
  });

  it('bad PORT env throws', () => {
    expect(() => loadConfig({ PORT: 'not-a-number' })).toThrow();
  });

  it('request.ip honors X-Forwarded-For only when TRUST_PROXY is set', async () => {
    // Without TRUST_PROXY: X-Forwarded-For is ignored
    const dbNoProxy = openDb(':memory:');
    migrate(dbNoProxy);
    await seed(dbNoProxy, systemClock);
    const configNoProxy = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    const appNoProxy = buildApp({ db: dbNoProxy, bus: new EventBus(), config: configNoProxy, clock: systemClock });

    let capturedIp: string | undefined;
    appNoProxy.get('/test-ip', (request, reply) => {
      capturedIp = request.ip;
      reply.send({ ip: request.ip });
    });

    await appNoProxy.ready();

    const resNoProxy = await appNoProxy.inject({
      method: 'GET',
      url: '/test-ip',
      headers: { 'X-Forwarded-For': '203.0.113.42' },
    });

    expect(resNoProxy.statusCode).toBe(200);
    expect(capturedIp).not.toBe('203.0.113.42');
    expect(capturedIp).toBe('127.0.0.1');

    await appNoProxy.close();
    dbNoProxy.close();

    // With TRUST_PROXY=1: X-Forwarded-For is honored
    const dbWithProxy = openDb(':memory:');
    migrate(dbWithProxy);
    await seed(dbWithProxy, systemClock);
    const configWithProxy = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data', TRUST_PROXY: '1' });
    const appWithProxy = buildApp({ db: dbWithProxy, bus: new EventBus(), config: configWithProxy, clock: systemClock });

    appWithProxy.get('/test-ip-proxy', (request, reply) => {
      capturedIp = request.ip;
      reply.send({ ip: request.ip });
    });

    await appWithProxy.ready();

    const resWithProxy = await appWithProxy.inject({
      method: 'GET',
      url: '/test-ip-proxy',
      headers: { 'X-Forwarded-For': '203.0.113.42' },
    });

    expect(resWithProxy.statusCode).toBe(200);
    expect(capturedIp).toBe('203.0.113.42');

    await appWithProxy.close();
    dbWithProxy.close();
  });
});
