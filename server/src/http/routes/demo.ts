/**
 * Demo route: load demo data
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import { loadDemo } from '../../seed.ts';
import { serverTimeZone } from '../../scheduler/clock.ts';

export function register(app: FastifyInstance, deps: AppDeps): void {
  app.post('/api/demo', async () => {
    const { db, bus, clock, config, scheduler } = deps;

    await loadDemo(db, clock, serverTimeZone(config.tz));

    // Emit reset event
    bus.emit({ type: 'reset' });
    // The demo loads tasks that are overdue already: they are notified now, not on the next tick
    scheduler?.poke();

    return { ok: true };
  });
}
