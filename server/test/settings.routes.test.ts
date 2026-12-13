import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestDb } from './helpers.ts';
import { seed } from '../src/seed.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { ServerEvent, Settings } from '../../shared/src/types.ts';
import { DEFAULT_SETTINGS } from '../../shared/src/defaults.ts';

describe('settings routes', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let events: ServerEvent[];

  beforeEach(async () => {
    db = createTestDb();
    const clock = fakeClock(Date.UTC(2026, 11, 14, 12, 0));
    await seed(db, clock);
    const bus = new EventBus();
    events = [];
    bus.subscribe((e) => events.push(e));
    app = buildApp({ db, bus, clock, config: loadConfig({}) });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  const patch = (payload: object) =>
    app.inject({ method: 'PATCH', url: '/api/settings', headers: { 'content-type': 'application/json' }, payload });

  it('PATCH /api/settings deep-merges the patch over the stored settings and emits them', async () => {
    const first = await patch({ display: { clock: { hour12: true } }, quietHours: { enabled: true } });
    expect(first.statusCode).toBe(200);
    const second = await patch({ display: { density: 'compact' }, attention: { alarmRepeatMs: 60_000 } });
    expect(second.statusCode).toBe(200);

    const expected: Settings = {
      ...DEFAULT_SETTINGS,
      display: { ...DEFAULT_SETTINGS.display, density: 'compact', clock: { ...DEFAULT_SETTINGS.display.clock, hour12: true } },
      quietHours: { ...DEFAULT_SETTINGS.quietHours, enabled: true },
      attention: { ...DEFAULT_SETTINGS.attention, alarmRepeatMs: 60_000 },
    };
    expect(second.json()).toEqual(expected);
    expect((await app.inject({ method: 'GET', url: '/api/settings' })).json()).toEqual(expected);
    expect(events.at(-1)).toEqual({ type: 'settings', data: expected });

    expect((await patch({ unknown: true })).statusCode).toBe(400);
  });

  it('PATCH /api/settings takes a session length of 1 to 365 whole days only', async () => {
    for (const sessionDays of [0, -1, 366, 1.5]) {
      const refused = await patch({ security: { sessionDays } });
      expect(refused.statusCode, `sessionDays ${sessionDays}`).toBe(400);
      expect(refused.json().error).toBe('invalid');
    }
    expect((await app.inject({ method: 'GET', url: '/api/settings' })).json().security.sessionDays).toBe(30);

    for (const sessionDays of [1, 365]) {
      const saved = await patch({ security: { sessionDays } });
      expect(saved.statusCode).toBe(200);
      expect(saved.json().security.sessionDays).toBe(sessionDays);
    }
  });
});
