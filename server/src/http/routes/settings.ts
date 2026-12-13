/**
 * Settings routes
 */

import type { FastifyInstance } from 'fastify';
import type { RouteDeps } from '../app.ts';
import { SettingsPatch } from '../../../../shared/src/schemas.ts';
import * as settingsRepo from '../../repo/settings.ts';

export function register(app: FastifyInstance, deps: RouteDeps): void {
  const { db, bus, clock, eventStreams } = deps;

  app.get('/api/settings', async () => {
    return settingsRepo.get(db);
  });

  app.patch('/api/settings', async (request) => {
    const patch = SettingsPatch.parse(request.body);

    // Deep merge over the current settings
    const current = settingsRepo.get(db);
    const updated = settingsRepo.mergeWithDefaults(patch, current);

    settingsRepo.put(db, updated);

    // Turning Notify at ETA on, or keeping notifications longer, must not announce every task already overdue
    if (
      updated.attention.notifyAtEta !== current.attention.notifyAtEta ||
      updated.cleanup.notificationRetentionMs !== current.cleanup.notificationRetentionMs
    ) {
      settingsRepo.putEtaRulesChangedAt(db, clock.now());
    }

    // A new session length moves every session's expiry: the server checks
    // iat + the current length, and the cookie lives for the longest length.
    // Before the event, so a stream whose session it ends receives nothing more.
    if (updated.security.sessionDays !== current.security.sessionDays) eventStreams.revalidate();

    // Emit settings event
    bus.emit({ type: 'settings', data: updated });

    return updated;
  });
}
