/**
 * Alarms routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { AlarmCreate, AlarmPatch } from '../../../../shared/src/schemas.ts';
import * as alarmsRepo from '../../repo/alarms.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.get('/api/alarms', async () => {
    return alarmsRepo.list(db);
  });

  app.get('/api/alarms/:id', async (request) => {
    const { id } = request.params as { id: string };
    return alarmsRepo.get(db, id);
  });

  app.post('/api/alarms', async (request) => {
    const draft = AlarmCreate.parse(request.body);
    const now = new Date(clock.now()).toISOString();
    const alarm = alarmsRepo.insert(db, draft as any, now);

    bus.emit({ type: 'upsert', entity: 'alarm', data: alarm });

    return alarm;
  });

  app.patch<{ Params: { id: string } }>('/api/alarms/:id', async (request) => {
    const { id } = request.params;
    const patch = AlarmPatch.parse(request.body);
    const { version, ...rest } = patch;

    const now = new Date(clock.now()).toISOString();
    const alarm = alarmsRepo.update(db, id, rest, version, now);

    bus.emit({ type: 'upsert', entity: 'alarm', data: alarm });

    return alarm;
  });

  app.delete<{ Params: { id: string } }>('/api/alarms/:id', async (request) => {
    const { id } = request.params;

    alarmsRepo.remove(db, id);

    bus.emit({ type: 'delete', entity: 'alarm', id });

    return { ok: true };
  });

  app.post<{ Body: { ids: string[] } }>('/api/alarms/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const alarm = alarmsRepo.get(db, ids[i]);
      alarmsRepo.update(db, ids[i], { position: i } as any, alarm.version, now);
    }

    return { ok: true };
  });
}
