/**
 * Server entry point
 */

import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './config.ts';
import { openDb, migrate } from './db/db.ts';
import { seed } from './seed.ts';
import { buildApp } from './http/app.ts';
import { EventBus } from './events.ts';
import { systemClock, serverTimeZone } from './scheduler/clock.ts';
import { createScheduler } from './scheduler/scheduler.ts';
import { createDispatcher } from './notify/dispatcher.ts';
import { backupDirFor } from './backup/backup.ts';
import { createShutdownHandler } from './shutdown.ts';
import { EventStreamRegistry } from './http/eventStreamRegistry.ts';

async function main() {
  // Load configuration
  const config = loadConfig(process.env);

  // Ensure data directory exists
  if (!existsSync(config.dataDir)) {
    mkdirSync(config.dataDir, { recursive: true });
  }

  // Open and migrate database
  const dbPath = join(config.dataDir, 'slipstream.db');
  const db = openDb(dbPath);
  migrate(db);

  // Seed initial data (including env passcode if provided)
  await seed(db, systemClock, config.passcode);

  // Scheduler and notification delivery
  const bus = new EventBus();
  const tz = serverTimeZone(config.tz);
  const dispatcher = createDispatcher({ db, bus, clock: systemClock, publicUrl: config.publicUrl, tz });
  const scheduler = createScheduler({
    db,
    bus,
    clock: systemClock,
    dispatcher,
    tz,
    backupDir: backupDirFor(config.dataDir),
  });

  // Event stream registry
  const eventStreamRegistry = new EventStreamRegistry(db, systemClock);

  // Build app
  const app = buildApp({ db, bus, config, clock: systemClock, scheduler, dispatcher, eventStreamRegistry });

  // Catch up on anything missed while the server was down, then keep running.
  void scheduler.start();

  // Graceful shutdown
  const shutdown = createShutdownHandler({
    scheduler,
    app,
    db,
    exit: (code: number) => process.exit(code),
  });

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  // Start listening
  try {
    await app.listen({ port: config.port, host: config.host });
    console.log(`Slipstream listening on http://${config.host}:${config.port}`);
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
