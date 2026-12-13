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
import { systemClock } from './scheduler/clock.ts';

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

  // Seed initial data
  await seed(db, systemClock);

  // Build app
  const bus = new EventBus();
  const app = buildApp({ db, bus, config, clock: systemClock });

  // Graceful shutdown
  const shutdown = async () => {
    console.log('Shutting down...');
    try {
      await app.close();
      db.close();
      process.exit(0);
    } catch (error) {
      console.error('Error during shutdown:', error);
      process.exit(1);
    }
  };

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
