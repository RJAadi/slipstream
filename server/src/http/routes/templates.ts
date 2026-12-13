/**
 * Templates routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { TemplateCreate, TemplatePatch } from '../../../../shared/src/schemas.ts';
import * as templatesRepo from '../../repo/templates.ts';
import { assertUrlValues } from '../../services/fieldValues.ts';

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

  app.post<{ Body: { ids: string[] } }>('/api/templates/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const template = templatesRepo.get(db, ids[i]);
      templatesRepo.update(db, ids[i], { position: i } as any, template.version, now);
    }

    return { ok: true };
  });
}
