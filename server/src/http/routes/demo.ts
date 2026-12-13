/**
 * Demo route: load demo data
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { loadDemo } from '../../seed.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  app.post('/api/demo', async () => {
    const { db, bus, clock } = deps;

    await loadDemo(db, clock);

    // Emit reset event
    bus.emit({ type: 'reset' });

    return { ok: true };
  });
}
