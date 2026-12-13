import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createEventStreamRegistry, type EventStream, type EventStreamRegistry } from '../src/http/eventStreamRegistry.ts';
import { fakeClock, type Clock } from '../src/scheduler/clock.ts';
import { issueSession } from '../src/security/session.ts';
import { seed } from '../src/seed.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import { createTestDb } from './helpers.ts';

const DAY = 86_400_000;

describe('event stream registry', () => {
  let db: DatabaseSync;
  let clock: ReturnType<typeof fakeClock>;
  let registry: EventStreamRegistry;

  beforeEach(async () => {
    db = createTestDb();
    clock = fakeClock(Date.UTC(2026, 11, 13, 9, 0));
    await seed(db, clock);
    registry = createEventStreamRegistry({ db, clock });
  });

  afterEach(() => {
    db.close();
  });

  /** A session cookie value as the session check stores it, signed with the current server_secret. */
  function currentSession(): string {
    const epoch = parseInt(secretsRepo.get(db, 'session_epoch') || '0', 10);
    return issueSession(secretsRepo.get(db, 'server_secret')!, epoch, settingsRepo.get(db).security.sessionDays, clock.now());
  }

  const fakeStream = (session: string | null) => ({ session, end: vi.fn() }) satisfies EventStream;

  it('› a session signed with the old server_secret fails once server_secret changes, the epoch unchanged', () => {
    const stream = fakeStream(currentSession());
    registry.add(stream);
    registry.revalidate();
    expect(stream.end).not.toHaveBeenCalled();
    expect(registry.size).toBe(1);

    // Only the secret changes: a check that signed the stored session again would pass it.
    const epoch = secretsRepo.get(db, 'session_epoch');
    secretsRepo.put(db, 'server_secret', 'secret-b-0123456789abcdef');
    expect(secretsRepo.get(db, 'session_epoch')).toBe(epoch);
    registry.revalidate();

    expect(stream.end).toHaveBeenCalledTimes(1);
    expect(stream.end).toHaveBeenCalledWith();
    expect(registry.size).toBe(0);
  });

  it.each([
    ['expired', 1],
    ['still valid, sessionDays doubled since', 2],
  ])('› an expiry timer that fires after its stream was removed does nothing (session %s)', (_which, factor) => {
    // A clock whose clearTimeout doesn't stop the timer, as when its callback is already queued.
    const leaky: Clock = {
      now: () => clock.now(),
      setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
      clearTimeout: () => {},
    };
    const streams = createEventStreamRegistry({ db, clock: leaky });
    const { sessionDays } = settingsRepo.get(db).security;
    const stream = fakeStream(currentSession());
    streams.add(stream);
    streams.remove(stream);
    const settings = settingsRepo.get(db);
    settingsRepo.put(db, { ...settings, security: { ...settings.security, sessionDays: sessionDays * factor } });

    clock.advance(sessionDays * DAY);

    expect(stream.end).not.toHaveBeenCalled();
    expect(streams.size).toBe(0);
  });
});
