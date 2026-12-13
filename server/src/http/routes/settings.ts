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

    // Get current settings
    const current = settingsRepo.get(db);

    // Deep merge
    const updated = {
      theme: { ...current.theme, ...patch.theme },
      display: {
        ...current.display,
        ...patch.display,
        clock: { ...current.display.clock, ...patch.display?.clock },
      },
      behaviour: { ...current.behaviour, ...patch.behaviour },
      attention: { ...current.attention, ...patch.attention },
      quietHours: { ...current.quietHours, ...patch.quietHours },
      cleanup: { ...current.cleanup, ...patch.cleanup },
      backup: { ...current.backup, ...patch.backup },
      security: { ...current.security, ...patch.security },
      onboarding: { ...current.onboarding, ...patch.onboarding },
    };

    settingsRepo.put(db, updated);

    // Emit settings event
    bus.emit({ type: 'settings', data: updated });

    return updated;
  });
}
