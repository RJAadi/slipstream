/**
 * Channels routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import * as channelsRepo from '../../repo/channels.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.get('/api/channels', async () => {
    return channelsRepo.list(db);
  });

  app.get('/api/channels/:id', async (request) => {
    const { id } = request.params as { id: string };
    return channelsRepo.get(db, id);
  });

  app.post('/api/channels', async (request) => {
    const draft = request.body as any;
    const now = new Date(clock.now()).toISOString();
    const channel = channelsRepo.insert(db, draft, now);

    bus.emit({ type: 'upsert', entity: 'channel', data: channel });

    return channel;
  });

  app.patch<{ Params: { id: string } }>('/api/channels/:id', async (request) => {
    const { id } = request.params;
    const { version, ...patch } = request.body as any;

    const now = new Date(clock.now()).toISOString();
    const channel = channelsRepo.update(db, id, patch, version, now);

    bus.emit({ type: 'upsert', entity: 'channel', data: channel });

    return channel;
  });

  app.delete<{ Params: { id: string } }>('/api/channels/:id', async (request) => {
    const { id } = request.params;

    channelsRepo.remove(db, id);

    bus.emit({ type: 'delete', entity: 'channel', id });

    return { ok: true };
  });

  app.post<{ Body: { ids: string[] } }>('/api/channels/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const channel = channelsRepo.get(db, ids[i]);
      channelsRepo.update(db, ids[i], { position: i } as any, channel.version, now);
    }

    return { ok: true };
  });
}
