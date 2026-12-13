/**
 * Tasks routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { TaskCreate, TaskPatch } from '../../../../shared/src/schemas.ts';
import * as tasksRepo from '../../repo/tasks.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.get('/api/tasks', async () => {
    return tasksRepo.list(db);
  });

  app.get('/api/tasks/:id', async (request) => {
    const { id } = request.params as { id: string };
    return tasksRepo.get(db, id);
  });

  app.post('/api/tasks', async (request) => {
    const draft = TaskCreate.parse(request.body);
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.insert(db, draft, now);

    bus.emit({ type: 'upsert', entity: 'task', data: task });

    return task;
  });

  app.patch<{ Params: { id: string } }>('/api/tasks/:id', async (request) => {
    const { id } = request.params;
    const patch = TaskPatch.parse(request.body);
    const { version, ...rest } = patch;

    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.update(db, id, rest, version, now);

    bus.emit({ type: 'upsert', entity: 'task', data: task });

    return task;
  });

  app.delete<{ Params: { id: string } }>('/api/tasks/:id', async (request) => {
    const { id } = request.params;

    tasksRepo.remove(db, id);

    bus.emit({ type: 'delete', entity: 'task', id });

    return { ok: true };
  });

  app.post<{ Body: { ids: string[] } }>('/api/tasks/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const task = tasksRepo.get(db, ids[i]);
      tasksRepo.update(db, ids[i], { position: i } as any, task.version, now);
    }

    return { ok: true };
  });
}
