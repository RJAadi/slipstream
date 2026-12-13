/**
 * Templates routes
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import type { Template } from '../../../../shared/src/types.ts';
import { TemplateCreate, TemplatePatch } from '../../../../shared/src/schemas.ts';
import { tx } from '../../db/db.ts';
import * as templatesRepo from '../../repo/templates.ts';
import { assertUrlValues } from '../../services/fieldValues.ts';
import { isValidReorder, reorderRows } from '../reorder.ts';

const Reorder = z.object({ ids: z.array(z.string()) });

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.get('/api/templates', async () => {
    return templatesRepo.list(db);
  });

  app.get('/api/templates/:id', async (request) => {
    const { id } = request.params as { id: string };
    return templatesRepo.get(db, id);
  });

  app.post('/api/templates', async (request) => {
    const draft = TemplateCreate.parse(request.body);
    assertUrlValues(db, draft.defaults?.values, ['defaults', 'values']);
    const now = new Date(clock.now()).toISOString();
    const template = templatesRepo.insert(db, draft, now);

    bus.emit({ type: 'upsert', entity: 'template', data: template });

    return template;
  });

  app.patch<{ Params: { id: string } }>('/api/templates/:id', async (request) => {
    const { id } = request.params;
    const patch = TemplatePatch.parse(request.body);
    const { version, ...rest } = patch;
    assertUrlValues(db, rest.defaults?.values, ['defaults', 'values']);

    const now = new Date(clock.now()).toISOString();
    const template = templatesRepo.update(db, id, rest, version, now);

    bus.emit({ type: 'upsert', entity: 'template', data: template });

    return template;
  });

  app.delete<{ Params: { id: string } }>('/api/templates/:id', async (request) => {
    const { id } = request.params;

    templatesRepo.remove(db, id);

    bus.emit({ type: 'delete', entity: 'template', id });

    return { ok: true };
  });

  /** Gives the templates `ids` positions 0, 1, 2…, all or none, then emits each one that changed. */
  app.post('/api/templates/reorder', async (request) => {
    const { ids } = Reorder.parse(request.body);
    const existing = templatesRepo.list(db);

    if (!isValidReorder(ids, existing.map((t) => t.id))) {
      const error = new Error('Invalid reorder: must be a permutation of all template ids') as any;
      error.statusCode = 400;
      error.code = 'invalid_order';
      throw error;
    }

    const now = new Date(clock.now()).toISOString();
    // Only the rows whose place changes are written, so the others keep their version
    const moved: Template[] = tx(db, () =>
      reorderRows(ids, existing, (t, position) => templatesRepo.update(db, t.id, { position }, t.version, now))
    );
    for (const template of moved) bus.emit({ type: 'upsert', entity: 'template', data: template });

    return { ok: true, moved };
  });
}
