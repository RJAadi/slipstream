import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import { createTestDb, openStream, type LiveStream } from './helpers.ts';

describe('events shutdown', () => {
  let dataDir: string;
  let db: DatabaseSync;
  let bus: EventBus;
  let app: FastifyInstance;
  let stream: LiveStream | undefined;
  const clock = fakeClock(Date.UTC(2026, 11, 13, 9, 0));

  beforeEach(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'slipstream-events-'));
    db = createTestDb();
    await seed(db, clock);
    bus = new EventBus();
    app = buildApp({ db, bus, clock, config: loadConfig({ DATA_DIR: dataDir }) });
    await app.listen({ port: 0, host: '127.0.0.1' });
  });

  afterEach(async () => {
    stream?.destroy();
    await app.close();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('› open event streams end when app closes', async () => {
    const { port } = app.server.address() as { port: number };
    stream = await openStream(port);
    expect(bus.subscriberCount).toBe(1);

    const started = performance.now();
    await app.close();
    expect(performance.now() - started).toBeLessThan(1000);

    // A clean end (no ECONNRESET), after one final shutdown frame.
    await stream.ended;
    expect(stream.text).toBe(': connected\n\nevent: shutdown\ndata: {}\n\n');
    expect(bus.subscriberCount).toBe(0);
  });
});
