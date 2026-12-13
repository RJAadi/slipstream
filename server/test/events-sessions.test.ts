import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock, type Clock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import { exportAll } from '../src/backup/backup.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import { issueSession } from '../src/security/session.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import { createTestDb, openStream, type LiveStream } from './helpers.ts';

const JSON_HEADERS = { 'content-type': 'application/json' };
/** All a stream receives before it opens; a stream the secrets end gets nothing more. */
const CONNECTED_ONLY = ': connected\n\n';
const RESET_FRAME = `data: ${JSON.stringify({ type: 'reset' })}\n\n`;
const HASH = 'scrypt$16384$8$1$c2FsdC1vbmU=$aGFzaC1vbmU=';
const DAY = 86_400_000;

describe('event streams and sessions', () => {
  let dataDir: string;
  let db: DatabaseSync;
  let bus: EventBus;
  let app: FastifyInstance;
  let port: number;
  let clock: ReturnType<typeof fakeClock>;
  /** Moves the app's now() without running the clock's timers, as a wall-clock jump does. */
  let wallSkew: number;
  const streams: LiveStream[] = [];

  beforeEach(async () => {
    clock = fakeClock(Date.UTC(2026, 11, 13, 9, 0));
    wallSkew = 0;
    const appClock: Clock = {
      now: () => clock.now() + wallSkew,
      setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
      clearTimeout: (handle) => clock.clearTimeout(handle),
    };
    dataDir = mkdtempSync(join(tmpdir(), 'slipstream-events-'));
    db = createTestDb();
    await seed(db, clock);
    bus = new EventBus();
    app = buildApp({ db, bus, clock: appClock, config: loadConfig({ DATA_DIR: dataDir }) });
  });

  afterEach(async () => {
    vi.useRealTimers();
    for (const stream of streams.splice(0)) stream.destroy();
    await app.close();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  /** Listens on an ephemeral port; hooks must be added before this. */
  async function start() {
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as { port: number }).port;
  }

  async function stream(cookie?: string): Promise<LiveStream> {
    const opened = await openStream(port, cookie);
    streams.push(opened);
    return opened;
  }

  /** POST /api/security/passcode; returns the session cookie it sets, if any. */
  async function passcode(body: { current?: string; next: string | null }, cookie?: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/security/passcode',
      headers: cookie ? { ...JSON_HEADERS, cookie } : JSON_HEADERS,
      payload: body,
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers['set-cookie'];
    const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    return first?.split(';')[0];
  }

  /** POST /api/auth/login; returns the session cookie. */
  async function login(passcodeValue: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: JSON_HEADERS,
      payload: { passcode: passcodeValue },
    });
    expect(res.statusCode).toBe(200);
    return (res.headers['set-cookie'] as string).split(';')[0];
  }

  async function patchSettings(patch: object, cookie?: string) {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: cookie ? { ...JSON_HEADERS, cookie } : JSON_HEADERS,
      payload: patch,
    });
    expect(res.statusCode).toBe(200);
  }

  async function restore(file: unknown, cookie?: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      headers: cookie ? { ...JSON_HEADERS, cookie } : JSON_HEADERS,
      payload: file as object,
    });
    expect(res.statusCode).toBe(200);
    return res.json() as { ok: boolean; safetyBackup: string; reauth: boolean };
  }

  const eventsWith = (cookie?: string) =>
    app.inject({ method: 'GET', url: '/api/events', headers: cookie ? { cookie } : {} });

  /** The status a plain protected route gives this cookie (never hangs, unlike a stream). */
  const statusWith = async (cookie?: string) =>
    (await app.inject({ method: 'GET', url: '/api/settings', headers: cookie ? { cookie } : {} })).statusCode;

  /** The stream ended cleanly (no ECONNRESET) and got nothing after `: connected`. */
  async function expectEndedSilently(s: LiveStream) {
    await s.ended;
    expect(s.text).toBe(CONNECTED_ONLY);
  }

  it('› setting the first passcode ends the streams opened without a session', async () => {
    await start();
    const s = await stream();
    expect(bus.subscriberCount).toBe(1);

    const cookie = await passcode({ next: 'first-pass' });

    await expectEndedSilently(s);
    expect(bus.subscriberCount).toBe(0);
    expect((await eventsWith()).statusCode).toBe(401);
    await stream(cookie);
    expect(bus.subscriberCount).toBe(1);
  });

  it('› changing the passcode ends the old-cookie streams; a stream on the new cookie stays open', async () => {
    await start();
    const oldCookie = await passcode({ next: 'first-pass' });
    const old = await stream(oldCookie);
    expect(bus.subscriberCount).toBe(1);

    const newCookie = await passcode({ current: 'first-pass', next: 'second-pass' }, oldCookie);

    await expectEndedSilently(old);
    expect(bus.subscriberCount).toBe(0);
    expect((await eventsWith(oldCookie)).statusCode).toBe(401);

    const fresh = await stream(newCookie);
    expect(bus.subscriberCount).toBe(1);
    bus.emit({ type: 'reset' });
    await fresh.receive(RESET_FRAME);
    expect(fresh.closed).toBe(false);
    expect(old.text).toBe(CONNECTED_ONLY);
  });

  it('› removing the passcode ends the streams of old sessions', async () => {
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    const s = await stream(cookie);
    expect(bus.subscriberCount).toBe(1);

    await passcode({ current: 'first-pass', next: null }, cookie);

    await expectEndedSilently(s);
    expect(bus.subscriberCount).toBe(0);
    // Without a passcode a stream needs no session.
    await stream();
    expect(bus.subscriberCount).toBe(1);
  });

  it('› signout-all ends the streams of old sessions, and the old cookie gets 401', async () => {
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    const first = await stream(cookie);
    const second = await stream(cookie);
    expect(bus.subscriberCount).toBe(2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/security/signout-all',
      headers: { ...JSON_HEADERS, cookie },
    });
    expect(res.statusCode).toBe(200);

    await expectEndedSilently(first);
    await expectEndedSilently(second);
    expect(bus.subscriberCount).toBe(0);
    expect((await eventsWith(cookie)).statusCode).toBe(401);
  });

  it.each([
    ['server_secret', (secrets: Record<string, string>) => (secrets.server_secret = 'another-server-secret-0123456789')],
    ['session_epoch', (secrets: Record<string, string>) => (secrets.session_epoch = '7')],
  ])('› a restore that changes %s ends the streams of old sessions before the reset', async (_key, change) => {
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    const file = structuredClone(exportAll(db, { includeSecrets: true, now: clock.now() }));
    change(file.data.secrets as Record<string, string>);
    const s = await stream(cookie);
    expect(bus.subscriberCount).toBe(1);

    expect((await restore(file, cookie)).reauth).toBe(true);

    await expectEndedSilently(s);
    expect(bus.subscriberCount).toBe(0);
    expect((await eventsWith(cookie)).statusCode).toBe(401);
  });

  it('› a restore that installs a passcode ends the streams opened without a session', async () => {
    await start();
    const file = structuredClone(exportAll(db, { includeSecrets: true, now: clock.now() }));
    file.data.secrets = { ...file.data.secrets, passcode_hash: HASH };
    const s = await stream();
    expect(bus.subscriberCount).toBe(1);

    expect((await restore(file)).reauth).toBe(true);

    await expectEndedSilently(s);
    expect(bus.subscriberCount).toBe(0);
    expect((await eventsWith()).statusCode).toBe(401);
  });

  it('› a restore that keeps the secrets keeps the streams that still pass, and they get the reset', async () => {
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    const file = exportAll(db, { includeSecrets: false, now: clock.now() });
    const epoch = secretsRepo.get(db, 'session_epoch');
    const s = await stream(cookie);

    expect((await restore(file, cookie)).reauth).toBe(false);

    await s.receive(RESET_FRAME);
    expect(s.closed).toBe(false);
    expect(bus.subscriberCount).toBe(1);
    // The secrets and the epoch are as they were, so the cookie still signs in.
    expect(secretsRepo.get(db, 'session_epoch')).toBe(epoch);
    expect(await statusWith(cookie)).toBe(200);
  });

  it.each([
    ['higher', (before: number) => before + 5],
    ['lower', () => 0],
  ])(
    '› a restore with secrets signs out every earlier cookie, the backup’s epoch %s than the current one',
    async (_which, backupEpoch) => {
      await start();
      const cookie = await passcode({ next: 'first-pass' });
      const before = Number(secretsRepo.get(db, 'session_epoch'));
      const file = structuredClone(exportAll(db, { includeSecrets: true, now: clock.now() }));
      const epoch = backupEpoch(before);
      file.data.secrets = { ...file.data.secrets, session_epoch: String(epoch) };
      // A cookie from the backup's timeline: its server_secret, its epoch.
      const backupCookie = `slipstream_session=${issueSession(file.data.secrets.server_secret!, epoch, 30, clock.now())}`;
      const s = await stream(cookie);

      expect((await restore(file, cookie)).reauth).toBe(true);

      expect(secretsRepo.get(db, 'session_epoch')).toBe(String(Math.max(before, epoch) + 1));
      await expectEndedSilently(s);
      expect(await statusWith(cookie)).toBe(401);
      expect(await statusWith(backupCookie)).toBe(401);
      // Signing in again works.
      expect(await statusWith(await login('first-pass'))).toBe(200);
    }
  );

  it('› a restore that writes secrets but leaves no passcode needs no sign-in', async () => {
    await start();
    const file = structuredClone(exportAll(db, { includeSecrets: true, now: clock.now() }));
    file.data.secrets = { ...file.data.secrets, server_secret: 'another-server-secret-0123456789' };
    const before = Number(secretsRepo.get(db, 'session_epoch'));
    const s = await stream();

    expect((await restore(file)).reauth).toBe(false);

    expect(secretsRepo.get(db, 'session_epoch')).toBe(String(before + 1));
    await s.receive(RESET_FRAME);
    expect(s.closed).toBe(false);
  });

  it('› a stream ends once its session passes expiry', async () => {
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    const s = await stream(cookie);
    const { sessionDays } = settingsRepo.get(db).security;

    clock.advance(sessionDays * DAY - 1);
    expect(bus.subscriberCount).toBe(1);

    clock.advance(1);
    expect(bus.subscriberCount).toBe(0);
    await expectEndedSilently(s);
    expect(await statusWith(cookie)).toBe(401);
  });

  it('› shortening sessionDays ends the now-expired streams, and the others end at the new expiry', async () => {
    await start();
    const oldCookie = await passcode({ next: 'first-pass' });
    const old = await stream(oldCookie);
    clock.advance(2 * DAY);
    const freshCookie = await login('first-pass');
    const fresh = await stream(freshCookie);
    expect(bus.subscriberCount).toBe(2);

    await patchSettings({ security: { sessionDays: 1 } }, freshCookie);

    // The expired stream ends before the settings event goes out.
    await expectEndedSilently(old);
    await fresh.receive('"type":"settings"');
    expect(fresh.closed).toBe(false);
    expect(bus.subscriberCount).toBe(1);

    clock.advance(DAY - 1);
    expect(bus.subscriberCount).toBe(1);
    clock.advance(1);
    expect(bus.subscriberCount).toBe(0);
    await fresh.ended;
  });

  it('› a ping re-checks the session: past expiry, its timer not yet fired, the stream ends with no ping', async () => {
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    // Only the ping interval is faked; the sockets run on real I/O.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const s = await stream(cookie);
    vi.advanceTimersByTime(25_000);
    await s.receive(': ping\n\n');

    wallSkew = settingsRepo.get(db).security.sessionDays * DAY;
    expect(bus.subscriberCount).toBe(1);

    vi.advanceTimersByTime(25_000);
    expect(bus.subscriberCount).toBe(0);
    await s.ended;
    expect(s.text).toBe(': connected\n\n: ping\n\n');
  });

  it('› lengthening sessionDays keeps a stream open past its old expiry', async () => {
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    const s = await stream(cookie);
    const { sessionDays } = settingsRepo.get(db).security;

    await patchSettings({ security: { sessionDays: sessionDays * 2 } }, cookie);

    clock.advance(sessionDays * DAY);
    expect(bus.subscriberCount).toBe(1);
    expect(s.closed).toBe(false);
    clock.advance(sessionDays * DAY);
    expect(bus.subscriberCount).toBe(0);
    await s.ended;
  });

  it('› the epoch is never bumped past MAX_SAFE_INTEGER, and a passcode change that needs it changes nothing', async () => {
    await start();
    secretsRepo.put(db, 'session_epoch', String(Number.MAX_SAFE_INTEGER - 1));
    const cookie = await passcode({ next: 'first-pass' });
    expect(secretsRepo.get(db, 'session_epoch')).toBe(String(Number.MAX_SAFE_INTEGER));
    const hash = secretsRepo.get(db, 'passcode_hash');
    const s = await stream(cookie);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    const signout = await app.inject({
      method: 'POST',
      url: '/api/security/signout-all',
      headers: { ...JSON_HEADERS, cookie },
    });
    const change = await app.inject({
      method: 'POST',
      url: '/api/security/passcode',
      headers: { ...JSON_HEADERS, cookie },
      payload: { current: 'first-pass', next: 'second-pass' },
    });

    expect([signout.statusCode, change.statusCode]).toEqual([500, 500]);
    expect(errors).toHaveBeenCalledTimes(2);
    errors.mockRestore();
    expect(secretsRepo.get(db, 'session_epoch')).toBe(String(Number.MAX_SAFE_INTEGER));
    expect(secretsRepo.get(db, 'passcode_hash')).toBe(hash);
    expect(await statusWith(cookie)).toBe(200);
    expect(s.closed).toBe(false);
  });

  it('› a stream whose session stops passing after the session check gets 401, not a stream', async () => {
    // A sign-out that lands between the onRequest session check and the handler.
    app.addHook('preHandler', async (request) => {
      if (request.url === '/api/events') secretsRepo.put(db, 'session_epoch', '99');
    });
    await start();
    const cookie = await passcode({ next: 'first-pass' });
    await expect(openStream(port, cookie)).rejects.toThrow('status 401');
    expect(bus.subscriberCount).toBe(0);
  });
});
