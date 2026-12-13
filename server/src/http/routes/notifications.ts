/**
 * Notifications routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import * as notificationsRepo from '../../repo/notifications.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.get('/api/notifications', async () => {
    return notificationsRepo.list(db);
  });

  app.get('/api/notifications/:id', async (request) => {
    const { id } = request.params as { id: string };
    return notificationsRepo.get(db, id);
  });

  app.patch<{ Params: { id: string } }>('/api/notifications/:id', async (request) => {
    const { id } = request.params;
    const { version, ...patch } = request.body as any;

    const now = new Date(clock.now()).toISOString();
    const notification = notificationsRepo.update(db, id, patch, version, now);

    bus.emit({ type: 'upsert', entity: 'notification' as any, data: notification });

    return notification;
  });

  app.delete<{ Params: { id: string } }>('/api/notifications/:id', async (request) => {
    const { id } = request.params;

    notificationsRepo.remove(db, id);

    bus.emit({ type: 'delete', entity: 'notification' as any, id });

    return { ok: true };
  });

  app.post<{ Body: { ids: string[] } }>('/api/notifications/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const notification = notificationsRepo.get(db, ids[i]);
      notificationsRepo.update(db, ids[i], { position: i } as any, notification.version, now);
    }

    return { ok: true };
  });
}
