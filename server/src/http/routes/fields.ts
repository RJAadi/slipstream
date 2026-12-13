/**
 * Fields routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { FieldCreate, FieldPatch } from '../../../../shared/src/schemas.ts';
import * as fieldsRepo from '../../repo/fields.ts';
import * as catalogService from '../../services/catalog.ts';
import { assertValuesAreLinks } from '../../services/fieldValues.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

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

    const field = fieldsRepo.get(db, id);
    if (field.builtin) {
      const error = new Error('Cannot delete built-in field') as any;
      error.statusCode = 400;
      throw error;
    }

    catalogService.deleteField(db, id, clock);

    bus.emit({ type: 'delete', entity: 'field', id });

    return { ok: true };
  });

  app.post<{ Body: { ids: string[] } }>('/api/fields/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const field = fieldsRepo.get(db, ids[i]);
      fieldsRepo.update(db, ids[i], { position: i }, field.version, now);
    }

    return { ok: true };
  });
}
