import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import { hashPasscode } from '../src/security/passcode.ts';
import { clearBackoff } from '../src/http/routes/auth.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { FastifyInstance } from 'fastify';

describe('auth', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  const clock = fakeClock(Date.now());

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);

    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });

    await seed(db, clock, config.passcode);
    app = buildApp({ db, bus, config, clock });
    await app.ready();
  });

  afterEach(async () => {
    if (app) await app.close();
    if (db) db.close();
    clearBackoff(); // Clear back-off state between tests
  });

  it('› no passcode → api open', async () => {
    // No passcode hash in DB → API is open
    const response = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
    });

    expect(response.statusCode).toBe(200);
    const bootstrap = JSON.parse(response.payload);
    expect(bootstrap.auth.required).toBe(false);
    expect(bootstrap.auth.exposedWithoutPasscode).toBe(false); // host is 127.0.0.1

    // Other API routes work without session
    const tasksResponse = await app.inject({
      method: 'GET',
      url: '/api/tasks',
    });
    expect(tasksResponse.statusCode).toBe(200);
  });

  it('› with passcode → 401 without cookie, 200 after login', async () => {
    // Set a passcode hash
    const hash = await hashPasscode('test1234');
    secretsRepo.put(db, 'passcode_hash', hash);

    // Restart app to pick up the passcode
    await app.close();
    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Bootstrap now requires auth
    const bootstrapResponse = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
    });
    expect(bootstrapResponse.statusCode).toBe(401);

    // Protected routes return 401
    const tasksResponse = await app.inject({
      method: 'GET',
      url: '/api/tasks',
    });
    expect(tasksResponse.statusCode).toBe(401);

    // /api/health is exempt
    const healthResponse = await app.inject({
      method: 'GET',
      url: '/api/health',
    });
    expect(healthResponse.statusCode).toBe(200);

    // Login with correct passcode
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'test1234' },
    });
    expect(loginResponse.statusCode).toBe(200);
    const loginData = JSON.parse(loginResponse.payload);
    expect(loginData.ok).toBe(true);

    // Extract session cookie
    const setCookie = loginResponse.headers['set-cookie'] as string;
    expect(setCookie).toBeDefined();
    expect(setCookie).toContain('slipstream_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Max-Age=');

    // Now can access protected routes with cookie
    const authenticatedResponse = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: {
        cookie: setCookie.split(';')[0], // Just the name=value part
      },
    });
    expect(authenticatedResponse.statusCode).toBe(200);
  });

  it('› wrong passcode 401 and back-off after 5', async () => {
    // Set a passcode hash
    const hash = await hashPasscode('correct');
    secretsRepo.put(db, 'passcode_hash', hash);

    // Restart app
    await app.close();
    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Wrong passcode returns 401
    const wrongResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'wrong' },
    });
    expect(wrongResponse.statusCode).toBe(401);

    // 5 more failures trigger back-off
    for (let i = 0; i < 4; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { passcode: 'wrong' },
      });
    }

    // 6th attempt should be blocked by back-off (1s delay after 5 failures)
    const blockedResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'wrong' },
    });
    expect(blockedResponse.statusCode).toBe(429);

    // Advance clock past back-off
    clock.advance(1100);

    // Should work again
    const retryResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'wrong' },
    });
    expect(retryResponse.statusCode).toBe(401);

    // Correct passcode resets back-off
    const correctResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'correct' },
    });
    expect(correctResponse.statusCode).toBe(200);
  });

  it('› signout-all invalidates existing cookie', async () => {
    // Set a passcode hash
    const hash = await hashPasscode('test1234');
    secretsRepo.put(db, 'passcode_hash', hash);

    // Restart app
    await app.close();
    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Login
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'test1234' },
    });
    const setCookie = loginResponse.headers['set-cookie'] as string;
    const cookie = setCookie.split(';')[0];

    // Verify session works
    const checkResponse = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { cookie },
    });
    expect(checkResponse.statusCode).toBe(200);

    // Signout all
    const signoutResponse = await app.inject({
      method: 'POST',
      url: '/api/security/signout-all',
      headers: {
        cookie,
        'content-type': 'application/json',
      },
    });
    expect(signoutResponse.statusCode).toBe(200);

    // Old cookie should no longer work
    const invalidResponse = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { cookie },
    });
    expect(invalidResponse.statusCode).toBe(401);

    // Can login again and get new cookie
    const newLoginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'test1234' },
    });
    expect(newLoginResponse.statusCode).toBe(200);
  });

  it('› remove passcode requires current', async () => {
    // Set a passcode hash
    const hash = await hashPasscode('current123');
    secretsRepo.put(db, 'passcode_hash', hash);

    // Restart app
    await app.close();
    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Login
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'current123' },
    });
    const setCookie = loginResponse.headers['set-cookie'] as string;
    const cookie = setCookie.split(';')[0];

    // Try to remove without current → 401
    const noCurrentResponse = await app.inject({
      method: 'POST',
      url: '/api/security/passcode',
      headers: {
        cookie,
        'content-type': 'application/json',
      },
      payload: { next: null },
    });
    expect(noCurrentResponse.statusCode).toBe(401);

    // Try with wrong current → 401
    const wrongCurrentResponse = await app.inject({
      method: 'POST',
      url: '/api/security/passcode',
      headers: {
        cookie,
        'content-type': 'application/json',
      },
      payload: { current: 'wrong', next: null },
    });
    expect(wrongCurrentResponse.statusCode).toBe(401);

    // Remove with correct current → 200
    const removeResponse = await app.inject({
      method: 'POST',
      url: '/api/security/passcode',
      headers: {
        cookie,
        'content-type': 'application/json',
      },
      payload: { current: 'current123', next: null },
    });
    expect(removeResponse.statusCode).toBe(200);

    // Verify passcode hash is removed
    const storedHash = secretsRepo.get(db, 'passcode_hash');
    expect(storedHash).toBeNull();

    // API should now be open (need to restart app)
    await app.close();
    const bus2 = new EventBus();
    const config2 = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus: bus2, config: config2, clock });
    await app.ready();

    const openResponse = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
    });
    expect(openResponse.statusCode).toBe(200);
  });

  it('› env passcode seeded once', async () => {
    // Fresh DB with env passcode
    db = openDb(':memory:');
    migrate(db);

    const bus = new EventBus();
    const config = loadConfig({
      PORT: '4780',
      HOST: '127.0.0.1',
      DATA_DIR: './data',
      SLIPSTREAM_PASSCODE: 'env-secret',
    });

    // Seed should hash and store the env passcode
    await seed(db, clock, config.passcode);

    const hash = secretsRepo.get(db, 'passcode_hash');
    expect(hash).toBeTruthy();
    expect(hash).toContain('scrypt$');

    // Build app with passcode
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Should require auth
    const bootstrapResponse = await app.inject({
      method: 'GET',
      url: '/api/bootstrap',
    });
    expect(bootstrapResponse.statusCode).toBe(401);

    // Can login with env passcode
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'env-secret' },
    });
    expect(loginResponse.statusCode).toBe(200);

    // Seed again should not replace hash
    const originalHash = hash;
    await seed(db, clock, config.passcode);
    const hashAfter = secretsRepo.get(db, 'passcode_hash');
    expect(hashAfter).toBe(originalHash);
  });

  it('› form-encoded POST → 415', async () => {
    // Set up with passcode
    const hash = await hashPasscode('test1234');
    secretsRepo.put(db, 'passcode_hash', hash);

    await app.close();
    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Login
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'test1234' },
    });
    const setCookie = loginResponse.headers['set-cookie'] as string;
    const cookie = setCookie.split(';')[0];

    // Get boards to create a task
    const boardsResponse = await app.inject({
      method: 'GET',
      url: '/api/boards',
      headers: { cookie },
    });
    const boards = JSON.parse(boardsResponse.payload);

    // Try form-encoded POST (mutation without JSON content-type)
    const formResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: {
        cookie,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: `boardId=${boards[0].id}&title=Test`,
    });
    expect(formResponse.statusCode).toBe(415);
  });

  it('› /api/ack/:token works without session', async () => {
    // Set up with passcode
    const hash = await hashPasscode('test1234');
    secretsRepo.put(db, 'passcode_hash', hash);

    await app.close();
    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Create a notification to ack (need to do this via authenticated path)
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'test1234' },
    });
    const setCookie = loginResponse.headers['set-cookie'] as string;
    const cookie = setCookie.split(';')[0];

    // Create a task with ETA to generate a notification (through the scheduler)
    // For this test, we'll create a notification directly via the repo
    const { ulid } = await import('ulid');
    const notificationId = ulid();
    const now = new Date(clock.now()).toISOString();

    db.prepare(`
      INSERT INTO notification (id, owner, created_at, updated_at, version, task_id, alarm_id, level, message, late, acknowledged_at, deliveries)
      VALUES (?, 'system', ?, ?, 1, NULL, NULL, 2, 'Test notification', 0, NULL, '{}')
    `).run(notificationId, now, now);

    // Generate ack token
    const { signAck } = await import('../src/notify/acktoken.ts');
    const secret = secretsRepo.get(db, 'server_secret');
    const token = signAck(notificationId, secret!);

    // POST to /api/ack/:token without session or cookie
    const ackResponse = await app.inject({
      method: 'POST',
      url: `/api/ack/${token}`,
      // No body, no Content-Type, no cookie
    });
    expect(ackResponse.statusCode).toBe(200);
  });

  it('› POST with empty body and Content-Type: application/json works', async () => {
    // Set up with passcode
    const hash = await hashPasscode('test1234');
    secretsRepo.put(db, 'passcode_hash', hash);

    await app.close();
    const bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    app = buildApp({ db, bus, config, clock });
    await app.ready();

    // Login
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'test1234' },
    });
    const setCookie = loginResponse.headers['set-cookie'] as string;
    const cookie = setCookie.split(';')[0];

    // Create a task
    const boardsResponse = await app.inject({
      method: 'GET',
      url: '/api/boards',
      headers: { cookie },
    });
    const boards = JSON.parse(boardsResponse.payload);

    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { cookie },
      payload: { boardId: boards[0].id, title: 'Test task' },
    });
    expect(createResponse.statusCode).toBe(200);
    const task = JSON.parse(createResponse.payload);

    // POST with empty body and Content-Type: application/json (like /api/tasks/:id/land)
    const landResponse = await app.inject({
      method: 'POST',
      url: `/api/tasks/${task.id}/land`,
      headers: {
        cookie,
        'content-type': 'application/json',
      },
      payload: '', // Empty body
    });
    expect(landResponse.statusCode).toBe(200);
  });
});
