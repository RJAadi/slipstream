/**
 * Cleanup route (Settings → Cleanup rules → "Clean up now"). `dryRun: true`
 * returns the counts for the preview; `dryRun: false` applies the rules.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import * as settingsRepo from '../../repo/settings.ts';
import { runCleanup } from '../../backup/cleanup.ts';

// Required, so a request has to say whether it deletes.
const CleanupRequest = z.object({ dryRun: z.boolean() });

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.post('/api/cleanup', async (request) => {
    const { dryRun } = CleanupRequest.parse(request.body);
    return runCleanup(db, settingsRepo.get(db), clock.now(), { dryRun, bus });
  });
}
