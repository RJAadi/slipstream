/**
 * Authentication routes: status, login, logout
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import * as settingsRepo from '../../repo/settings.ts';
import { verifyPasscode } from '../../security/passcode.ts';
import { issueSession, readSession, getSessionCookieOptions, SESSION_COOKIE_NAME } from '../../security/session.ts';

const LoginBody = z.object({
  passcode: z.string().max(128),
});

// Per-IP back-off state
interface BackoffState {
  failures: number;
  lockedUntil: number | null;
  lastFailure: number;
}

function getBackoffDelay(failures: number): number {
  if (failures < 5) return 0;
  // 1s doubling: 1s, 2s, 4s, 8s, 16s, 30s (capped)
  const delay = Math.pow(2, failures - 5) * 1000;
  return Math.min(delay, 30000);
}

/**
 * Validate a session cookie
 */
export function validateSession(
  db: any,
  cookie: string | undefined,
  now: number,
  sessionDays: number
): boolean {
  if (!cookie) return false;

  const secret = secretsRepo.get(db, 'server_secret');
  if (!secret) return false;

  const epochStr = secretsRepo.get(db, 'session_epoch') || '0';
  const epoch = parseInt(epochStr, 10);

  return readSession(cookie, secret, epoch, now, sessionDays);
}

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, clock } = deps;

  // Back-off map inside register, not at module level
  const backoffMap = new Map<string, BackoffState>();
  const BACKOFF_DECAY_MS = 15 * 60 * 1000; // 15 min
  const MAX_BACKOFF_ENTRIES = 1000;

  function cleanupBackoff(now: number) {
    // Remove entries older than 15 min
    for (const [ip, state] of backoffMap.entries()) {
      if (now - state.lastFailure > BACKOFF_DECAY_MS) {
        backoffMap.delete(ip);
      }
    }

    // Cap at 1000 entries, evict oldest
    if (backoffMap.size > MAX_BACKOFF_ENTRIES) {
      const sorted = Array.from(backoffMap.entries()).sort((a, b) => a[1].lastFailure - b[1].lastFailure);
      const toRemove = sorted.slice(0, backoffMap.size - MAX_BACKOFF_ENTRIES);
      for (const [ip] of toRemove) {
        backoffMap.delete(ip);
      }
    }
  }

  app.get('/api/auth/status', async (request) => {
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');
    const required = passcodeHash !== null;

    // Check if authenticated by reading session cookie
    let authenticated = false;
    if (required) {
      const cookie = request.cookies[SESSION_COOKIE_NAME];
      const settings = settingsRepo.get(db);
      authenticated = validateSession(db, cookie, clock.now(), settings.security.sessionDays);
    }

    return { required, authenticated };
  });

  app.post('/api/auth/login', async (request, reply) => {
    const { passcode } = LoginBody.parse(request.body);
    const ip = request.ip;
    const now = clock.now();

    cleanupBackoff(now);

    // Get or create back-off state
    const state = backoffMap.get(ip) || { failures: 0, lockedUntil: null, lastFailure: 0 };

    // Check if currently locked from previous attempts
    if (state.lockedUntil && now < state.lockedUntil) {
      return reply.status(429).send({ error: 'rate_limited' });
    }

    // If lockout expired, reset the counter
    if (state.lockedUntil && now >= state.lockedUntil) {
      state.failures = 0;
      state.lockedUntil = null;
    }

    // Count attempt synchronously BEFORE the await (so concurrent requests see it)
    state.failures += 1;
    state.lastFailure = now;
    backoffMap.set(ip, state);

    // If this pushes us over the threshold, return 429 without verifying
    // (at most 5 attempts reach verification)
    if (state.failures > 5) {
      return reply.status(429).send({ error: 'rate_limited' });
    }

    // Verify passcode
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');
    if (!passcodeHash) {
      return reply.status(401).send({ error: 'invalid_passcode' });
    }

    const valid = await verifyPasscode(passcode, passcodeHash);

    if (!valid) {
      // Set lockout after failed verification
      const delay = getBackoffDelay(state.failures);
      if (delay > 0) {
        state.lockedUntil = now + delay;
        backoffMap.set(ip, state);
      }

      return reply.status(401).send({ error: 'invalid_passcode' });
    }

    // Success: reset back-off and issue session
    backoffMap.delete(ip);

    const secret = secretsRepo.get(db, 'server_secret');
    if (!secret) {
      return reply.status(500).send({ error: 'internal_error' });
    }

    const epochStr = secretsRepo.get(db, 'session_epoch') || '0';
    const epoch = parseInt(epochStr, 10);
    const settings = settingsRepo.get(db);
    const sessionDays = settings.security.sessionDays;

    const sessionValue = issueSession(secret, epoch, sessionDays, now);
    const cookieOptions = getSessionCookieOptions(sessionDays);

    reply.setCookie(SESSION_COOKIE_NAME, sessionValue, cookieOptions);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    // Clear the session cookie
    reply.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
    });
    return { ok: true };
  });
}
