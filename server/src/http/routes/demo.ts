/**
 * Demo route: load demo data
 */

import type { FastifyInstance } from 'fastify';
import type { RouteDeps } from '../app.ts';
import { loadDemo } from '../../seed.ts';

export function register(app: FastifyInstance, deps: RouteDeps): void {
  app.post('/api/demo', async () => {
    const { db, bus, clock, tz, scheduler } = deps;

    await loadDemo(db, clock, tz);

    // Emit reset event
    bus.emit({ type: 'reset' });
    // The demo loads tasks that are overdue already: they are notified now, not on the next tick
    scheduler?.poke();

    return { ok: true };
  });
}
