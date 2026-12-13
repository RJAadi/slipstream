/**
 * Boards routes
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import type { Board } from '../../../../shared/src/types.ts';
import { BoardCreate, BoardManualOrder, BoardPatch } from '../../../../shared/src/schemas.ts';
import { z } from 'zod';
import { tx } from '../../db/db.ts';
import * as boardsRepo from '../../repo/boards.ts';
import * as boardsService from '../../services/boards.ts';
import * as catalogService from '../../services/catalog.ts';
import { isValidReorder } from '../reorder.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, clock, scheduler } = deps;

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

      catalogService.deleteBoard({ db, bus, clock, scheduler }, id, moveTasksTo || null);

      return { ok: true };
    }
  );

  // Manual, in the order given (the order on screen), so the board doesn't jump
  app.post<{ Params: { id: string } }>('/api/boards/:id/manual-order', async (request) => {
    const { ids } = BoardManualOrder.parse(request.body);
    return boardsService.setManualOrder({ db, bus, clock }, request.params.id, ids);
  });

  app.post('/api/boards/reorder', async (request) => {
    const { ids } = z.object({ ids: z.array(z.string()) }).parse(request.body);
    const existing = boardsRepo.list(db);

    if (!isValidReorder(ids, existing.map((b) => b.id))) {
      const error = new Error('Invalid reorder: must be a permutation of all board ids') as any;
      error.statusCode = 400;
      error.code = 'invalid_order';
      throw error;
    }

    const now = new Date(clock.now()).toISOString();
    const reordered: Board[] = tx(db, () =>
      ids.map((id, position) => boardsRepo.update(db, id, { position }, boardsRepo.get(db, id).version, now))
    );

    const changed = reordered.filter((b, i) => b.position !== existing.find((e) => e.id === b.id)!.position);
    for (const board of changed) bus.emit({ type: 'upsert', entity: 'board', data: board });

    return { ok: true };
  });
}
