/**
 * Tasks routes
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.ts';
import { TaskCreate, TaskPatch } from '../../../../shared/src/schemas.ts';
import * as tasksRepo from '../../repo/tasks.ts';
import { createTaskService } from '../../services/tasks.ts';
import { serverTimeZone } from '../../scheduler/clock.ts';

/** GET /api/tasks: one value per key (a repeated key is an array, and refused), the scope one of four. */
const TaskListQuery = z.object({
  scope: z.enum(['board', 'archive', 'trash', 'all']).default('board'),
  q: z.string().optional(),
  boardId: z.string().optional(),
});

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock, scheduler, config } = deps;
  const service = createTaskService({ db, bus, clock, scheduler, tz: serverTimeZone(config.tz) });

  app.get('/api/tasks', async (request) => {
    const { scope, q, boardId } = TaskListQuery.parse(request.query);
    return service.list({ scope, q, boardId });
  });

  app.get('/api/tasks/:id', async (request) => {
    const { id } = request.params as { id: string };
    return tasksRepo.get(db, id);
  });

  app.post('/api/tasks', async (request) => {
    const input = TaskCreate.parse(request.body);
    return service.create(input as any);
  });

  app.patch<{ Params: { id: string } }>('/api/tasks/:id', async (request) => {
    const { id } = request.params;
    const patch = TaskPatch.parse(request.body);
    return service.patch(id, patch as any);
  });

  app.delete<{ Params: { id: string } }>('/api/tasks/:id', async (request) => {
    const { id } = request.params;
    service.destroy(id);
    return { ok: true };
  });

  // Task operations
  app.post<{ Params: { id: string } }>('/api/tasks/:id/land', async (request) => {
    const { id } = request.params;
    return service.land(id);
  });

  app.post<{ Params: { id: string } }>('/api/tasks/:id/unland', async (request) => {
    const { id } = request.params;
    return service.unland(id);
  });

  app.post<{ Params: { id: string } }>('/api/tasks/:id/start', async (request) => {
    const { id } = request.params;
    return service.start(id);
  });

  app.post<{ Params: { id: string }; Body: { until: string } }>(
    '/api/tasks/:id/hold',
    async (request) => {
      const { id } = request.params;
      const { until } = request.body as { until: string };
      return service.hold(id, until);
    }
  );

  app.post<{ Params: { id: string } }>('/api/tasks/:id/unhold', async (request) => {
    const { id } = request.params;
    return service.unhold(id);
  });

  app.post<{
    Params: { id: string };
    Body: { boardId: string; beforeId?: string; afterId?: string };
  }>('/api/tasks/:id/move', async (request) => {
    const { id } = request.params;
    const { boardId, beforeId, afterId } = request.body as {
      boardId: string;
      beforeId?: string;
      afterId?: string;
    };
    return service.move(id, { boardId, beforeId, afterId });
  });

  app.post<{ Params: { id: string }; Body: { pinned: boolean } }>(
    '/api/tasks/:id/pin',
    async (request) => {
      const { id } = request.params;
      const { pinned } = request.body as { pinned: boolean };
      return service.pin(id, pinned);
    }
  );

  app.post<{ Params: { id: string } }>('/api/tasks/:id/ack', async (request) => {
    const { id } = request.params;
    return service.ack(id);
  });

  app.post<{ Params: { id: string } }>('/api/tasks/:id/duplicate', async (request) => {
    const { id } = request.params;
    return service.duplicate(id);
  });

  app.post<{ Params: { id: string } }>('/api/tasks/:id/trash', async (request) => {
    const { id } = request.params;
    return service.trash(id);
  });

  app.post<{ Params: { id: string } }>('/api/tasks/:id/restore', async (request) => {
    const { id } = request.params;
    return service.restore(id);
  });

  app.post<{ Params: { id: string } }>('/api/tasks/:id/timer-start', async (request) => {
    const { id } = request.params;
    return service.timerStart(id);
  });

  app.post<{ Params: { id: string } }>('/api/tasks/:id/timer-stop', async (request) => {
    const { id } = request.params;
    return service.timerStop(id);
  });

  // Alarm operations on task
  app.post<{ Params: { id: string } }>('/api/tasks/:id/alarms', async (request) => {
    const { id } = request.params;
    const body = request.body as any;

    // Validate task exists
    tasksRepo.get(db, id);

    const now = new Date(clock.now()).toISOString();
    const alarmsRepo = await import('../../repo/alarms.ts');
    const alarm = alarmsRepo.insert(
      db,
      {
        taskId: id,
        ...body,
      },
      now
    );

    bus.emit({ type: 'upsert', entity: 'alarm', data: alarm });
    scheduler?.poke();

    return alarm;
  });
}
