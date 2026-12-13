import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb, migrate } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { EventStreamRegistry } from '../src/http/eventStreamRegistry.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { seed } from '../src/seed.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { FastifyInstance } from 'fastify';
import * as http from 'node:http';

describe('events shutdown', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let bus: EventBus;
  const clock = fakeClock(Date.now());

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);
    bus = new EventBus();
    const config = loadConfig({ PORT: '4780', HOST: '127.0.0.1', DATA_DIR: './data' });
    await seed(db, clock, config.passcode);
    app = buildApp({ db, bus, config, clock , eventStreamRegistry: new EventStreamRegistry(db, clock) });
  });

  afterEach(async () => {
    if (app) await app.close();
    if (db) db.close();
  });

  it('› open event streams end when app closes', async () => {
    // Start listening on ephemeral port
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected address object');
    }
    const port = address.port;

    // Open an event stream
    const streamPromise = new Promise<{ receivedShutdown: boolean; ended: boolean }>((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/api/events`, (res) => {
        let receivedShutdown = false;
        let ended = false;

        res.on('data', (chunk) => {
          const text = chunk.toString();
          if (text.includes('event: shutdown')) {
            receivedShutdown = true;
          }
        });

        res.on('end', () => {
          ended = true;
          resolve({ receivedShutdown, ended });
        });

        res.on('error', reject);
      });

      req.on('error', reject);
    });

    // Wait for connection to be established
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Verify stream is subscribed to bus
    const subscriberCount = (bus as any).subscribers.size;
    expect(subscriberCount).toBeGreaterThan(0);

    // Close the app
    const closeStart = Date.now();
    await app.close();
    const closeEnd = Date.now();

    // Assert close completes within 1000ms
    expect(closeEnd - closeStart).toBeLessThan(1000);

    // Wait for stream to end
    const result = await streamPromise;
    expect(result.ended).toBe(true);
    expect(result.receivedShutdown).toBe(true);

    // Verify stream is no longer subscribed to bus
    expect((bus as any).subscribers.size).toBe(0);
  });
});
