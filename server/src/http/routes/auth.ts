/**
 * Authentication routes: status, login, logout
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import type { DatabaseSync } from '../../db/db.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import * as settingsRepo from '../../repo/settings.ts';
import { verifyPasscode } from '../../security/passcode.ts';
import { issueSession, readSession, getSessionCookieOptions, SESSION_COOKIE_NAME } from '../../security/session.ts';

const LoginBody = z.object({
  passcode: z.string().max(128),
});

// Per-IP back-off state
interface BackoffState {
  completedFailures: number; // Completed failures (only reset on success or decay)
  // Attempts let through to verification since the last reset (success or decay);
  // before 5 completed failures, at most 5 are let through
  attemptsSinceReset: number;
  lockedUntil: number | null;
  lastFailure: number;
  verifiedInWindow: boolean; // Track if we've verified in current lock window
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
  db: DatabaseSync,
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

/**
 * Extract and validate session, returning session details or null
 */
export function extractAndValidateSession(
  db: DatabaseSync,
  cookie: string | undefined,
  now: number,
  sessionDays: number
): { epoch: number; iat: number } | null {
  if (!cookie) return null;

  const secret = secretsRepo.get(db, 'server_secret');
  if (!secret) return null;

  const epochStr = secretsRepo.get(db, 'session_epoch') || '0';
  const currentEpoch = parseInt(epochStr, 10);

  // Parse the cookie to extract iat and epoch
  const parts = cookie.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64] = parts;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
    const { iat, epoch } = payload;

    if (typeof iat !== 'number' || typeof epoch !== 'number') {
      return null;
    }

    // Validate the session
    const isValid = readSession(cookie, secret, currentEpoch, now, sessionDays);
    if (!isValid) return null;

    return { iat, epoch };
  } catch {
    return null;
  }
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
    const state = backoffMap.get(ip) || {
      completedFailures: 0,
      attemptsSinceReset: 0,
      lockedUntil: null,
      lastFailure: 0,
      verifiedInWindow: false,
    };

    // Check if we're in a lock window
    const isLocked = state.lockedUntil && now < state.lockedUntil;

    // If locked and already verified in this window, return 429
    if (isLocked && state.verifiedInWindow) {
      return reply.status(429).send({ error: 'rate_limited' });
    }

    // If not locked and was locked before, reset verifiedInWindow for new window
    if (!isLocked && state.lockedUntil) {
      state.verifiedInWindow = false;
    }

    // Before 5 completed failures: at most 5 attempts since the last reset reach
    // verification, finished or still in flight, so a parallel burst verifies at most 5
    // After 5 completed failures: claim the window BEFORE await to prevent concurrent verification
    if (state.completedFailures < 5) {
      // Over the cap: 429 without verifying, leaving the state (and its decay) untouched
      if (state.attemptsSinceReset >= 5) {
        return reply.status(429).send({ error: 'rate_limited' });
      }

      // Count the attempt synchronously, before the await, so parallel requests see it
      state.attemptsSinceReset += 1;
      state.lastFailure = now;
      backoffMap.set(ip, state);
    } else {
      // After 5 completed failures: claim the window synchronously BEFORE await
      // Set the next lock window and mark verified BEFORE the verification runs
      state.completedFailures += 1;
      const delay = getBackoffDelay(state.completedFailures);
      state.lockedUntil = now + delay;
      state.verifiedInWindow = true;
      state.lastFailure = now;
      backoffMap.set(ip, state);
    }

    // Verify passcode
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');
    if (!passcodeHash) {
      return reply.status(401).send({ error: 'invalid_passcode' });
    }

    const valid = await verifyPasscode(passcode, passcodeHash);

    if (!valid) {
      // If still in first 5, count the failure now (already claimed window above for >=5).
      // Only while this state is still the IP's: a success during the await deleted it,
      // and writing it back would restore the attempts that success cleared.
      if (state.completedFailures < 5 && backoffMap.get(ip) === state) {
        state.completedFailures += 1;
        const delay = getBackoffDelay(state.completedFailures);
        if (delay > 0) {
          state.lockedUntil = now + delay;
          state.verifiedInWindow = true;
        }
      }
      // For >=5, window already claimed before await; keep it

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
