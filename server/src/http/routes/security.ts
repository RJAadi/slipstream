/**
 * Security routes: passcode management, signout-all
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import * as settingsRepo from '../../repo/settings.ts';
import { hashPasscode, verifyPasscode } from '../../security/passcode.ts';
import { issueSession, getSessionCookieOptions, SESSION_COOKIE_NAME } from '../../security/session.ts';

const PasscodeBody = z.object({
  current: z.string().optional(),
  next: z.string().min(4).max(128).nullable(),
});

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, clock } = deps;

  app.post('/api/security/passcode', async (request, reply) => {
    const { current, next } = PasscodeBody.parse(request.body);

    const existingHash = secretsRepo.get(db, 'passcode_hash');
    const hadPasscode = !!existingHash;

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
      secretsRepo.remove(db, 'passcode_hash');

      // Bump epoch to invalidate all sessions
      const currentEpochStr = secretsRepo.get(db, 'session_epoch') || '0';
      const currentEpoch = parseInt(currentEpochStr, 10);
      const oldEpoch = currentEpoch;
      secretsRepo.put(db, 'session_epoch', (currentEpoch + 1).toString());

      // End streams from old epoch
      const endStreams = (app as any).endStreamsForEpochs;
      if (endStreams) {
        endStreams(new Set([oldEpoch]));
      }

      // Clear the requester's cookie
      reply.clearCookie(SESSION_COOKIE_NAME, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
      });
    } else {
      // Set new passcode
      const newHash = await hashPasscode(next);
      secretsRepo.put(db, 'passcode_hash', newHash);

      // Bump epoch to invalidate all old sessions
      const currentEpochStr = secretsRepo.get(db, 'session_epoch') || '0';
      const currentEpoch = parseInt(currentEpochStr, 10);
      const oldEpoch = currentEpoch;
      const newEpoch = currentEpoch + 1;
      secretsRepo.put(db, 'session_epoch', newEpoch.toString());

      // End streams: if setting first passcode, end all no-session streams;
      // otherwise end streams from old epoch
      const endStreams = (app as any).endStreamsForEpochs;
      if (endStreams) {
        if (!hadPasscode) {
          endStreams('all-without-session');
        } else {
          endStreams(new Set([oldEpoch]));
        }
      }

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
    // Bump session epoch to invalidate all existing sessions
    const currentEpochStr = secretsRepo.get(db, 'session_epoch') || '0';
    const currentEpoch = parseInt(currentEpochStr, 10);
    const oldEpoch = currentEpoch;
    const newEpoch = currentEpoch + 1;
    secretsRepo.put(db, 'session_epoch', newEpoch.toString());

    // End all streams from old epoch
    const endStreams = (app as any).endStreamsForEpochs;
    if (endStreams) {
      endStreams(new Set([oldEpoch]));
    }

    return { ok: true };
  });
}
