/**
 * The Host check against DNS rebinding: a page whose name resolves to the
 * server's address must not reach the API with its own name as the Host.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDb, migrate, type DatabaseSync } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { systemClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import { hashPasscode } from '../src/security/passcode.ts';
import { hostCheck } from '../src/http/hostCheck.ts';

describe('Host check', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let webRoot: string;

  async function start(env: Record<string, string>): Promise<void> {
    db = openDb(':memory:');
    migrate(db);
    await seed(db, systemClock);
    webRoot = mkdtempSync(join(tmpdir(), 'slipstream-host-'));
    writeFileSync(join(webRoot, 'index.html'), '<html><body>Slipstream</body></html>');
    const config = loadConfig({ PORT: '4780', DATA_DIR: './data', ...env });
    app = buildApp({ db, bus: new EventBus(), config, clock: systemClock, webRoot });
    await app.ready();
  }

  afterEach(async () => {
    await app?.close();
    db?.close();
    if (webRoot) rmSync(webRoot, { recursive: true, force: true });
  });

  const get = (url: string, host: string) => app.inject({ method: 'GET', url, headers: { host } });
  const post = (url: string, host: string, payload: object = {}) =>
    app.inject({ method: 'POST', url, headers: { host, 'content-type': 'application/json' }, payload });
  const refused = (res: { statusCode: number; json(): any }) => {
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'invalid_host' });
  };

  describe('on a loopback bind', () => {
    it('refuses a rebinding name before any route runs, the ack route and the page included', async () => {
      await start({ HOST: '127.0.0.1' });
      const boardId = (await get('/api/boards', 'localhost:4780')).json()[0].id;
      const before = tasksRepo.list(db, { scope: 'all' }).length;

      const host = 'rebind.attacker.example:4780';
      refused(await get('/api/bootstrap', host));
      refused(await post('/api/tasks', host, { boardId, title: 'Planted' }));
      refused(await post('/api/settings', host));
      refused(await app.inject({ method: 'POST', url: '/api/ack/some-token', headers: { host } }));
      refused(await get('/', host));
      refused(await get('/api/no-such-route', host));
      refused(await get('/api/health', host));

      expect(tasksRepo.list(db, { scope: 'all' })).toHaveLength(before);
    });

    it('answers localhost, 127.0.0.1 and [::1] on any port', async () => {
      await start({ HOST: '127.0.0.1' });
      for (const host of ['localhost:4780', 'localhost', 'LOCALHOST:8080', '127.0.0.1:4780', '127.0.0.1', '[::1]:4780']) {
        expect((await get('/api/bootstrap', host)).statusCode, host).toBe(200);
      }
      expect((await get('/', 'localhost:4780')).payload).toContain('Slipstream');
    });

    it('refuses other names and addresses, and Host values that are not a host', async () => {
      await start({ HOST: '127.0.0.1' });
      for (const host of ['localhost.', 'app.localhost', '10.0.0.5:4780', '192.168.1.20', 'user@localhost', 'localhost/x']) {
        refused(await get('/api/bootstrap', host));
      }
      // inject always sends a Host, so the missing one is checked on the rule itself
      const allow = hostCheck({ host: '127.0.0.1', publicUrl: null })!;
      expect(allow(undefined)).toBe(false);
      expect(allow('')).toBe(false);
    });

    it('answers the PUBLIC_URL host when it is set', async () => {
      await start({ HOST: '127.0.0.1', PUBLIC_URL: 'https://slipstream.example.com/' });
      for (const host of ['slipstream.example.com', 'Slipstream.Example.com:443', 'localhost:4780']) {
        expect((await get('/api/bootstrap', host)).statusCode, host).toBe(200);
      }
      refused(await get('/api/bootstrap', 'other.example.com'));
    });

    it.each(['::1', 'localhost'])('counts HOST=%s as a loopback bind too', async (HOST) => {
      await start({ HOST });
      refused(await get('/api/bootstrap', 'rebind.attacker.example'));
      expect((await get('/api/bootstrap', 'localhost:4780')).statusCode).toBe(200);
    });

    it('runs before the session check', async () => {
      await start({ HOST: '127.0.0.1' });
      secretsRepo.put(db, 'passcode_hash', await hashPasscode('correct horse'));
      refused(await get('/api/bootstrap', 'rebind.attacker.example'));
      expect((await get('/api/bootstrap', 'localhost:4780')).statusCode).toBe(401);
    });
  });

  describe('on another bind', () => {
    it('answers every name without PUBLIC_URL', async () => {
      await start({ HOST: '0.0.0.0' });
      for (const host of ['nas.local:4780', '192.168.1.20:4780', 'slipstream.lan', 'localhost:4780']) {
        expect((await get('/api/bootstrap', host)).statusCode, host).toBe(200);
      }
    });

    it('with PUBLIC_URL, answers its host, the loopback names and IP addresses only', async () => {
      await start({ HOST: '0.0.0.0', PUBLIC_URL: 'https://slipstream.example.com' });
      for (const host of ['slipstream.example.com', 'localhost:4780', '127.0.0.1:4780', '[::1]:4780', '10.42.0.17:4780', '[fd00::17]:4780']) {
        expect((await get('/api/health', host)).statusCode, host).toBe(200);
      }
      refused(await get('/api/bootstrap', 'nas.local:4780'));
      refused(await get('/api/bootstrap', 'rebind.attacker.example'));
    });
  });
});
