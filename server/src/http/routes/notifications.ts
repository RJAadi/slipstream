/**
 * Notification routes: history, acknowledgements and the signed ack callback
 * used by the ntfy "Acknowledge" action.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RouteDeps } from '../app.ts';
import * as notificationsRepo from '../../repo/notifications.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import { createNotificationService } from '../../services/notifications.ts';
import { verifyAck } from '../../notify/acktoken.ts';

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

export function register(app: FastifyInstance, deps: RouteDeps): void {
  const { db, bus, clock, scheduler, tz } = deps;
  const service = createNotificationService({ db, bus, clock, scheduler, tz });

  app.get('/api/notifications', async (request) => {
    const { limit } = ListQuery.parse(request.query);
    return notificationsRepo.listRecent(db, limit);
  });

  app.post('/api/notifications/ack-all', async () => {
    return service.ackAll();
  });

  app.post<{ Params: { id: string } }>('/api/notifications/:id/ack', async (request) => {
    return service.ack(request.params.id);
  });

  // Called by an ntfy client's "Acknowledge" action; the signed token is the
  // credential. Clients differ in the body and content type they send, so this
  // scope reads any body as text and ignores it.
  app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'string' }, (_request, _body, done) => done(null));

    scope.post<{ Params: { token: string } }>('/api/ack/:token', async (request, reply) => {
      const secret = secretsRepo.get(db, 'server_secret');
      const id = secret ? verifyAck(request.params.token, secret) : null;
      if (!id) {
        return reply.status(401).send({ error: 'invalid_token' });
      }
      service.ack(id);
      return { ok: true };
    });
  });
}
