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
import * as settingsRepo from '../../repo/settings.ts';
import * as boardsService from '../../services/boards.ts';
import * as catalogService from '../../services/catalog.ts';
import { isValidReorder, reorderRows } from '../reorder.ts';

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
    catalogService.assertKeepsMainBoard(db, id, rest.placement);

    const now = new Date(clock.now()).toISOString();
    const board = tx(db, () => {
      const before = boardsRepo.get(db, id);
      const updated = boardsRepo.update(db, id, rest, version, now);
      // As in Settings: a board's Notify at ETA turned on doesn't announce its tasks already overdue
      if (updated.notifyAtEta !== before.notifyAtEta) settingsRepo.putEtaRulesChangedAt(db, clock.now());
      return updated;
    });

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
    // Only the rows whose place changes are written, so the others keep their version
    const moved: Board[] = tx(db, () =>
      reorderRows(ids, existing, (b, position) => boardsRepo.update(db, b.id, { position }, b.version, now))
    );
    for (const board of moved) bus.emit({ type: 'upsert', entity: 'board', data: board });

    return { ok: true, moved };
  });
}
