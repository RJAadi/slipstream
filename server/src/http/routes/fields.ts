/**
 * Fields routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import type { FieldDef } from '../../../../shared/src/types.ts';
import { FieldCreate, FieldPatch } from '../../../../shared/src/schemas.ts';
import { z } from 'zod';
import { tx } from '../../db/db.ts';
import * as fieldsRepo from '../../repo/fields.ts';
import * as catalogService from '../../services/catalog.ts';
import { assertValuesAreLinks } from '../../services/fieldValues.ts';
import { isValidReorder, reorderRows } from '../reorder.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock, scheduler } = deps;

  app.get('/api/fields', async () => {
    return fieldsRepo.list(db);
  });

  app.get('/api/fields/:id', async (request) => {
    const { id } = request.params as { id: string };
    return fieldsRepo.get(db, id);
  });

  app.post('/api/fields', async (request) => {
    const draft = FieldCreate.parse(request.body);
    const now = new Date(clock.now()).toISOString();
    const field = fieldsRepo.insert(db, draft, now);

    bus.emit({ type: 'upsert', entity: 'field', data: field });

    return field;
  });

  app.patch<{ Params: { id: string } }>('/api/fields/:id', async (request) => {
    const { id } = request.params;
    const patch = FieldPatch.parse(request.body);
    const { version, ...rest } = patch;
    if (rest.type === 'url' && fieldsRepo.get(db, id).type !== 'url') assertValuesAreLinks(db, id);

    const now = new Date(clock.now()).toISOString();
    const field = fieldsRepo.update(db, id, rest, version, now);

    bus.emit({ type: 'upsert', entity: 'field', data: field });

    return field;
  });

  app.delete<{ Params: { id: string } }>('/api/fields/:id', async (request) => {
    const { id } = request.params;

    catalogService.deleteField({ db, bus, clock, scheduler }, id);

    return { ok: true };
  });

  app.post('/api/fields/reorder', async (request) => {
    const { ids } = z.object({ ids: z.array(z.string()) }).parse(request.body);
    const existing = fieldsRepo.list(db);

    if (!isValidReorder(ids, existing.map((f) => f.id))) {
      const error = new Error('Invalid reorder: must be a permutation of all field ids') as any;
      error.statusCode = 400;
      error.code = 'invalid_order';
      throw error;
    }

    const now = new Date(clock.now()).toISOString();
    // Only the rows whose place changes are written, so the others keep their version
    const moved: FieldDef[] = tx(db, () =>
      reorderRows(ids, existing, (f, position) => fieldsRepo.update(db, f.id, { position }, f.version, now))
    );
    for (const field of moved) bus.emit({ type: 'upsert', entity: 'field', data: field });

    return { ok: true, moved };
  });
}
