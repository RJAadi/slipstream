import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventStreamRegistry } from '../src/http/eventStreamRegistry.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import { hashPasscode } from '../src/security/passcode.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { FastifyInstance } from 'fastify';
import * as http from 'node:http';

describe('events signout', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let bus: EventBus;
  const clock = fakeClock(Date.now());

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);
    bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    await seed(db, clock, config.passcode);
    app = buildApp({ db, bus, config, clock , eventStreamRegistry: new EventStreamRegistry(db, clock) });
    await app.ready();
  });

  afterEach(async () => {
    if (app) await app.close();
    if (db) db.close();
  });

  it('› signout-all ends streams of old sessions', async () => {
    // Set a passcode
    const hash = await hashPasscode('test1234');
    secretsRepo.put(db, 'passcode_hash', hash);

    // Login to get a session cookie
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: { passcode: 'test1234' },
    });
    expect(loginResponse.statusCode).toBe(200);

    const setCookie = loginResponse.headers['set-cookie'] as string;
    const sessionCookie = setCookie.split(';')[0];

    // Start listening on ephemeral port
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected address object');
    }
    const port = address.port;

    // Open an event stream with the session cookie
    const streamPromise = new Promise<{ ended: boolean }>((resolve) => {
      const req = http.get(
        `http://127.0.0.1:${port}/api/events`,
        {
          headers: {
            cookie: sessionCookie,
          },
        },
        (res) => {
          let ended = false;

          res.on('end', () => {
            ended = true;
            resolve({ ended });
          });

          // Socket can be aborted on forced close, which is expected
          res.on('error', (err: any) => {
            if (err.code === 'ECONNRESET' || err.message === 'aborted') {
              resolve({ ended: true });
            } else {
              resolve({ ended: false });
            }
          });
        }
      );

      req.on('error', (err: any) => {
        if (err.code === 'ECONNRESET' || err.message === 'aborted') {
          resolve({ ended: true });
        } else {
          resolve({ ended: false });
        }
      });
    });

    // Wait for connection to be established
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Verify stream is subscribed
    const subscriberCount = (bus as any).subscribers.size;
    expect(subscriberCount).toBeGreaterThan(0);

    // Call signout-all
    const signoutResponse = await app.inject({
      method: 'POST',
      url: '/api/security/signout-all',
      headers: {
        'content-type': 'application/json',
        cookie: sessionCookie,
      },
    });
    expect(signoutResponse.statusCode).toBe(200);

    // Stream should end
    const result = await streamPromise;
    expect(result.ended).toBe(true);

    // Verify stream is no longer subscribed
    expect((bus as any).subscribers.size).toBe(0);

    // Try to open a new stream with the old cookie - should get 401
    const oldCookieResponse = await app.inject({
      method: 'GET',
      url: '/api/events',
      headers: {
        cookie: sessionCookie,
      },
    });
    expect(oldCookieResponse.statusCode).toBe(401);
  }, 10000);
});
