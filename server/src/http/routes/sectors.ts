/**
 * Sectors routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import type { Sector } from '../../../../shared/src/types.ts';
import { SectorCreate, SectorPatch } from '../../../../shared/src/schemas.ts';
import { z } from 'zod';
import { tx } from '../../db/db.ts';
import * as sectorsRepo from '../../repo/sectors.ts';
import * as catalogService from '../../services/catalog.ts';
import { isValidReorder } from '../reorder.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock, scheduler } = deps;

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

    catalogService.deleteSector({ db, bus, clock, scheduler }, id);

    return { ok: true };
  });

  app.post('/api/sectors/reorder', async (request) => {
    const { ids } = z.object({ ids: z.array(z.string()) }).parse(request.body);
    const existing = sectorsRepo.list(db);

    if (!isValidReorder(ids, existing.map((s) => s.id))) {
      const error = new Error('Invalid reorder: must be a permutation of all sector ids') as any;
      error.statusCode = 400;
      error.code = 'invalid_order';
      throw error;
    }

    const now = new Date(clock.now()).toISOString();
    const reordered: Sector[] = tx(db, () =>
      ids.map((id, position) => sectorsRepo.update(db, id, { position }, sectorsRepo.get(db, id).version, now))
    );

    const changed = reordered.filter((s, i) => s.position !== existing.find((e) => e.id === s.id)!.position);
    for (const sector of changed) bus.emit({ type: 'upsert', entity: 'sector', data: sector });

    return { ok: true };
  });
}
