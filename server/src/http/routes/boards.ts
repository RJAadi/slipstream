/**
 * Boards routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { BoardCreate, BoardPatch } from '../../../../shared/src/schemas.ts';
import * as boardsRepo from '../../repo/boards.ts';
import * as catalogService from '../../services/catalog.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock } = deps;

  app.get('/api/boards', async () => {
    return boardsRepo.list(db);
  });

  app.get('/api/boards/:id', async (request) => {
    const { id } = request.params as { id: string };
    return boardsRepo.get(db, id);
  });

  app.post('/api/boards', async (request) => {
    const draft = BoardCreate.parse(request.body);
    const now = new Date(clock.now()).toISOString();
    const board = boardsRepo.insert(db, draft, now);

    bus.emit({ type: 'upsert', entity: 'board', data: board });

    return board;
  });

  app.patch<{ Params: { id: string } }>('/api/boards/:id', async (request) => {
    const { id } = request.params;
    const patch = BoardPatch.parse(request.body);
    const { version, ...rest } = patch;

    const now = new Date(clock.now()).toISOString();
    const board = boardsRepo.update(db, id, rest, version, now);

    bus.emit({ type: 'upsert', entity: 'board', data: board });

    return board;
  });

  app.delete<{ Params: { id: string }; Querystring: { moveTasksTo?: string } }>(
    '/api/boards/:id',
    async (request) => {
      const { id } = request.params;
      const { moveTasksTo } = request.query;

      catalogService.deleteBoard(db, id, moveTasksTo || null, clock);

      bus.emit({ type: 'delete', entity: 'board', id });

      return { ok: true };
    }
  );

  app.post<{ Body: { ids: string[] } }>('/api/boards/reorder', async (request) => {
    const { ids } = request.body;
    const now = new Date(clock.now()).toISOString();

    for (let i = 0; i < ids.length; i++) {
      const board = boardsRepo.get(db, ids[i]);
      boardsRepo.update(db, ids[i], { position: i }, board.version, now);
    }

    return { ok: true };
  });
}
