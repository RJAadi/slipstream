import { describe, it, expect, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { openDb, migrate, type DatabaseSync } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import { hashPasscode } from '../src/security/passcode.ts';

const trust = (value: string | undefined) => loadConfig({ TRUST_PROXY: value }).trustProxy;

describe('TRUST_PROXY parsing', () => {
  it('unset, empty, false, off and 0 trust no proxy', () => {
    for (const value of [undefined, '', '   ', 'false', 'off', '0', 'FALSE', ' Off ']) {
      expect(trust(value), JSON.stringify(value)).toBe(false);
    }
  });

  it('true trusts every hop', () => {
    expect(trust('true')).toBe(true);
    expect(trust(' TRUE ')).toBe(true);
  });

  it('a positive whole number is a hop count', () => {
    expect(trust('1')).toEqual({ hops: 1 });
    expect(trust('2')).toEqual({ hops: 2 });
    expect(trust(' 3 ')).toEqual({ hops: 3 });
  });

  it('a comma-separated list of addresses, CIDR ranges and proxy-addr keywords', () => {
    expect(trust('10.0.0.0/8')).toEqual({ addresses: ['10.0.0.0/8'] });
    expect(trust('127.0.0.1, 10.0.0.0/8,fd00::/8 , ::1')).toEqual({
      addresses: ['127.0.0.1', '10.0.0.0/8', 'fd00::/8', '::1'],
    });
    expect(trust('loopback, LinkLocal, uniquelocal')).toEqual({ addresses: ['loopback', 'linklocal', 'uniquelocal'] });
  });

  it('anything else fails loadConfig with one line naming TRUST_PROXY', () => {
    const invalid = [
      'yes',
      'on',
      '-1',
      '1.5',
      '1e3',
      '10.0.0.300',
      '10.0.0.0/33',
      '10.0.0.0/0',
      '10.0.0.0/',
      '10.0.0.0/abc',
      'fe80::/129',
      'fe80::1%eth0',
      '10.0.0.0/8,',
      'true, 10.0.0.1',
      'localhost',
      '9007199254740993',
    ];
    for (const value of invalid) {
      let message = '';
      try {
        loadConfig({ TRUST_PROXY: value });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message, value).toMatch(/^Invalid TRUST_PROXY /);
      expect(message, value).toContain(JSON.stringify(value.trim()));
      expect(message, value).not.toContain('\n');
    }
  });
});

describe('TRUST_PROXY in requests', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  const clock = fakeClock(Date.parse('2026-12-13T10:00:00Z'));

  /** An app with TRUST_PROXY set to `value` and a route that answers with request.ip. */
  async function start(value: string | undefined): Promise<FastifyInstance> {
    db = openDb(':memory:');
    migrate(db);
    await seed(db, clock);
    app = buildApp({ db, bus: new EventBus(), clock, config: loadConfig({ TRUST_PROXY: value }) });
    app.get('/test-ip', async (request) => ({ ip: request.ip, protocol: request.protocol }));
    await app.ready();
    return app;
  }

  /** request.ip for a request from 127.0.0.1 that carries `forwardedFor`. */
  async function ipFor(forwardedFor: string): Promise<string> {
    const res = await app.inject({ method: 'GET', url: '/test-ip', headers: { 'x-forwarded-for': forwardedFor } });
    expect(res.statusCode).toBe(200);
    return res.json().ip;
  }

  afterEach(async () => {
    await app?.close();
    db?.close();
  });

  it('false starts and ignores X-Forwarded-For', async () => {
    await start('false');
    expect(await ipFor('198.51.100.7, 203.0.113.9')).toBe('127.0.0.1');
  });

  it('off and 0 start and ignore X-Forwarded-For', async () => {
    await start('off');
    expect(await ipFor('203.0.113.9')).toBe('127.0.0.1');
    await app.close();
    db.close();
    await start('0');
    expect(await ipFor('203.0.113.9')).toBe('127.0.0.1');
  });

  it('1 trusts one hop: the client is the right-most entry, the one the proxy added', async () => {
    await start('1');
    expect(await ipFor('spoofed, 203.0.113.9')).toBe('203.0.113.9');
    expect(await ipFor('198.51.100.7, 203.0.113.9')).toBe('203.0.113.9');
  });

  it('2 trusts two hops: the second entry from the right', async () => {
    await start('2');
    expect(await ipFor('198.51.100.7, 203.0.113.9')).toBe('198.51.100.7');
    expect(await ipFor('192.0.2.1, 198.51.100.7, 203.0.113.9')).toBe('198.51.100.7');
  });

  it('true trusts every hop: the client is the left-most entry', async () => {
    await start('true');
    expect(await ipFor('198.51.100.7, 203.0.113.9')).toBe('198.51.100.7');
  });

  it('an address list trusts those proxies: the right-most entry not in the list', async () => {
    await start('loopback, 10.0.0.0/8');
    expect(await ipFor('198.51.100.7, 203.0.113.9, 10.1.2.3')).toBe('203.0.113.9');

    // The peer (127.0.0.1) is not in the list: X-Forwarded-For is ignored
    await app.close();
    db.close();
    await start('10.0.0.0/8');
    expect(await ipFor('198.51.100.7, 10.1.2.3')).toBe('127.0.0.1');
  });

  it('every address list loadConfig accepts starts the app', async () => {
    for (const value of ['::1', 'fd00::/8, ::ffff:10.0.0.1', 'linklocal, uniquelocal', '192.168.1.10/32, 10.0.0.0/008']) {
      await start(value);
      expect(await ipFor('203.0.113.9'), value).toBe('127.0.0.1');
      await app.close();
      db.close();
    }
    await start('loopback');
  });

  it('with 1, X-Forwarded-Proto from the proxy sets request.protocol', async () => {
    await start('1');
    const res = await app.inject({ method: 'GET', url: '/test-ip', headers: { 'x-forwarded-proto': 'https' } });
    expect(res.json().protocol).toBe('https');
  });

  it('with 1, the sign-in back-off keys on the proxy-added address, whatever the client puts left of it', async () => {
    await start('1');
    secretsRepo.put(db, 'passcode_hash', await hashPasscode('correct'));
    const login = (forwardedFor: string) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'x-forwarded-for': forwardedFor },
        payload: { passcode: 'wrong' },
      });

    // Five failures, each with a different spoofed left-most entry, from one client
    for (let i = 1; i <= 5; i++) {
      expect((await login(`198.51.100.${i}, 203.0.113.9`)).statusCode).toBe(401);
    }

    // A sixth spoofed value lands in the same bucket: backed off
    expect((await login('198.51.100.6, 203.0.113.9')).statusCode).toBe(429);

    // Another client, by the address the proxy added, has its own bucket
    expect((await login('198.51.100.6, 203.0.113.10')).statusCode).toBe(401);
  });
});
