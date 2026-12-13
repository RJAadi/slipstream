/**
 * Security routes: passcode management, signout-all
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RouteDeps } from '../app.ts';
import { tx } from '../../db/db.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import * as settingsRepo from '../../repo/settings.ts';
import { hashPasscode, verifyPasscode } from '../../security/passcode.ts';
import { issueSession, getSessionCookieOptions, SESSION_COOKIE_NAME } from '../../security/session.ts';

const PasscodeBody = z.object({
  current: z.string().optional(),
  next: z.string().min(4).max(128).nullable(),
});

export function register(app: FastifyInstance, deps: RouteDeps): void {
  const { db, clock, eventStreams } = deps;

  /**
   * Signs out every session: runs `change` (a passcode write, if any) and
   * bumps session_epoch in one transaction, then ends every event stream the
   * new secrets no longer allow. Returns the new epoch. It throws, changing
   * nothing, rather than store an epoch past Number.MAX_SAFE_INTEGER, where
   * the + 1 would be lost.
   */
  function bumpSessionEpoch(change?: () => void): number {
    const epoch = tx(db, () => {
      change?.();
      const next = parseInt(secretsRepo.get(db, 'session_epoch') || '0', 10) + 1;
      if (!Number.isSafeInteger(next)) {
        throw new Error('session_epoch is at Number.MAX_SAFE_INTEGER; refusing to bump it');
      }
      secretsRepo.put(db, 'session_epoch', next.toString());
      return next;
    });
    eventStreams.revalidate();
    return epoch;
  }

  app.post('/api/security/passcode', async (request, reply) => {
    const { current, next } = PasscodeBody.parse(request.body);

    const existingHash = secretsRepo.get(db, 'passcode_hash');

    // If a passcode exists, current is required
    if (existingHash && !current) {
      return reply.status(401).send({ error: 'current_required' });
    }

    // Verify current passcode if one exists
    if (existingHash && current) {
      const valid = await verifyPasscode(current, existingHash);
      if (!valid) {
        return reply.status(401).send({ error: 'invalid_current' });
      }
    }

    // Set or remove passcode
    if (next === null) {
      // Remove passcode
      bumpSessionEpoch(() => secretsRepo.remove(db, 'passcode_hash'));

      // Clear the requester's cookie
      reply.clearCookie(SESSION_COOKIE_NAME, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
      });
    } else {
      // Set new passcode
      const newHash = await hashPasscode(next);
      const newEpoch = bumpSessionEpoch(() => secretsRepo.put(db, 'passcode_hash', newHash));

      // Issue a new session for the requester
      const secret = secretsRepo.get(db, 'server_secret');
      if (!secret) {
        return reply.status(500).send({ error: 'internal_error' });
      }

      const settings = settingsRepo.get(db);
      const sessionDays = settings.security.sessionDays;
      const sessionValue = issueSession(secret, newEpoch, sessionDays, clock.now());
      const cookieOptions = getSessionCookieOptions(sessionDays);

      reply.setCookie(SESSION_COOKIE_NAME, sessionValue, cookieOptions);
    }

    return { ok: true };
  });

  app.post('/api/security/signout-all', async () => {
    bumpSessionEpoch();
    return { ok: true };
  });
}
