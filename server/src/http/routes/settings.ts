/**
 * Settings routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { SettingsPatch } from '../../../../shared/src/schemas.ts';
import * as settingsRepo from '../../repo/settings.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus } = deps;

  app.get('/api/settings', async () => {
    return settingsRepo.get(db);
  });

  app.patch('/api/settings', async (request) => {
    const patch = SettingsPatch.parse(request.body);

    // Deep merge over the current settings
    const updated = settingsRepo.mergeWithDefaults(patch, settingsRepo.get(db));

    settingsRepo.put(db, updated);

    // Emit settings event
    bus.emit({ type: 'settings', data: updated });

    return updated;
  });
}
