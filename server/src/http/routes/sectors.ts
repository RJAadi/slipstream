/**
 * Sectors routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { SectorCreate, SectorPatch } from '../../../../shared/src/schemas.ts';
import * as sectorsRepo from '../../repo/sectors.ts';
import * as catalogService from '../../services/catalog.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.get('/api/sectors', async () => {
    return sectorsRepo.list(db);
  });

  app.get('/api/sectors/:id', async (request) => {
    const { id } = request.params as { id: string };
    return sectorsRepo.get(db, id);
  });

  app.post('/api/sectors', async (request) => {
    const draft = SectorCreate.parse(request.body);
    const now = new Date(clock.now()).toISOString();
    const sector = sectorsRepo.insert(db, draft, now);

    bus.emit({ type: 'upsert', entity: 'sector', data: sector });

    return sector;
  });

  app.patch<{ Params: { id: string } }>('/api/sectors/:id', async (request) => {
    const { id } = request.params;
    const patch = SectorPatch.parse(request.body);
    const { version, ...rest } = patch;

    const now = new Date(clock.now()).toISOString();
    const sector = sectorsRepo.update(db, id, rest, version, now);

    bus.emit({ type: 'upsert', entity: 'sector', data: sector });

    return sector;
  });

  app.delete<{ Params: { id: string } }>('/api/sectors/:id', async (request) => {
    const { id } = request.params;

    catalogService.deleteSector(db, id, clock);

    bus.emit({ type: 'delete', entity: 'sector', id });

    return { ok: true };
  });

  app.post<{ Body: { ids: string[] } }>('/api/sectors/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const sector = sectorsRepo.get(db, ids[i]);
      sectorsRepo.update(db, ids[i], { position: i }, sector.version, now);
    }

    return { ok: true };
  });
}
