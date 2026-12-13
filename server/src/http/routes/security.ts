/**
 * Security routes: passcode management, signout-all
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import { hashPasscode, verifyPasscode } from '../../security/passcode.ts';

const PasscodeBody = z.object({
  current: z.string().optional(),
  next: z.string().min(4).max(128).nullable(),
});

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db } = deps;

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
      secretsRepo.remove(db, 'passcode_hash');
    } else {
      // Set new passcode
      const newHash = await hashPasscode(next);
      secretsRepo.put(db, 'passcode_hash', newHash);
    }

    return { ok: true };
  });

  app.post('/api/security/signout-all', async () => {
    // Bump session epoch to invalidate all existing sessions
    const currentEpochStr = secretsRepo.get(db, 'session_epoch') || '0';
    const currentEpoch = parseInt(currentEpochStr, 10);
    const newEpoch = currentEpoch + 1;
    secretsRepo.put(db, 'session_epoch', newEpoch.toString());

    return { ok: true };
  });
}
