/**
 * Authentication routes: status, login, logout
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import * as settingsRepo from '../../repo/settings.ts';
import { verifyPasscode } from '../../security/passcode.ts';
import { issueSession, getSessionCookieOptions, SESSION_COOKIE_NAME } from '../../security/session.ts';

const LoginBody = z.object({
  passcode: z.string(),
});

// Per-IP back-off state
interface BackoffState {
  failures: number;
  lockedUntil: number | null;
}

const backoffMap = new Map<string, BackoffState>();

function getBackoffDelay(failures: number): number {
  if (failures < 5) return 0;
  // 1s doubling: 1s, 2s, 4s, 8s, 16s, 30s (capped)
  const delay = Math.pow(2, failures - 5) * 1000;
  return Math.min(delay, 30000);
}

/**
 * Clear back-off state (for testing)
 */
export function clearBackoff(): void {
  backoffMap.clear();
}

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, clock } = deps;

  app.get('/api/auth/status', async (request) => {
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');
    const required = passcodeHash !== null;

    // Check if authenticated by reading session cookie
    let authenticated = false;
    if (required) {
      const cookie = request.cookies[SESSION_COOKIE_NAME];
      const secret = secretsRepo.get(db, 'server_secret');
      const epochStr = secretsRepo.get(db, 'session_epoch') || '0';
      const epoch = parseInt(epochStr, 10);

      if (secret && cookie) {
        const { readSession } = await import('../../security/session.ts');
        authenticated = readSession(cookie, secret, epoch);
      }
    }

    return { required, authenticated };
  });

  app.post('/api/auth/login', async (request, reply) => {
    const { passcode } = LoginBody.parse(request.body);
    const ip = request.ip;

    // Check back-off
    const state = backoffMap.get(ip) || { failures: 0, lockedUntil: null };
    const now = clock.now();
    const isLocked = state.lockedUntil && now < state.lockedUntil;

    // Verify passcode (always verify, even if locked)
    const passcodeHash = secretsRepo.get(db, 'passcode_hash');
    if (!passcodeHash) {
      return reply.status(401).send({ error: 'invalid_passcode' });
    }

    const valid = await verifyPasscode(passcode, passcodeHash);

    if (!valid) {
      // If currently locked, return 429
      if (isLocked) {
        return reply.status(429).send({ error: 'rate_limited' });
      }

      // Record failure and apply back-off
      state.failures += 1;
      const delay = getBackoffDelay(state.failures);
      if (delay > 0) {
        state.lockedUntil = now + delay;
      }
      backoffMap.set(ip, state);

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

    const sessionValue = issueSession(secret, epoch, sessionDays);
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
