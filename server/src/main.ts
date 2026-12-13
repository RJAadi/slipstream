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

let shutdownInProgress = false;

/**
 * Perform graceful shutdown with hard deadline
 */
export async function performShutdown(
  scheduler: { stop(): Promise<void> },
  app: { close(): Promise<void> },
  db: { close(): void },
  exit: (code: number) => void
): Promise<void> {
  // Second signal during shutdown → exit immediately
  if (shutdownInProgress) {
    exit(1);
    return;
  }
  shutdownInProgress = true;

  console.log('Shutting down...');

  let deadlineExceeded = false;

  // Set up 5s deadline
  const deadline = setTimeout(() => {
    console.warn('Shutdown deadline exceeded, forcing exit');
    deadlineExceeded = true;
    exit(1);
  }, 5000);
  deadline.unref(); // Don't keep process alive if shutdown completes normally

  try {
    await Promise.race([
      (async () => {
        await scheduler.stop();
        await app.close();
        db.close();
      })(),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('deadline')), 5000);
      }),
    ]);

    // Clean shutdown completed
    if (!deadlineExceeded) {
      clearTimeout(deadline);
      exit(0);
    }
  } catch (error) {
    if (!deadlineExceeded) {
      if (error instanceof Error && error.message === 'deadline') {
        // Deadline reached
        exit(1);
      } else {
        // Other error during shutdown
        console.error('Error during shutdown:', error);
        clearTimeout(deadline);
        exit(1);
      }
    }
  }
}

/**
 * Reset shutdown state (for testing)
 */
export function resetShutdownState(): void {
  shutdownInProgress = false;
}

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

  // Build app
  const app = buildApp({ db, bus, config, clock: systemClock, scheduler, dispatcher });

  // Catch up on anything missed while the server was down, then keep running.
  void scheduler.start();

  // Graceful shutdown
  const shutdown = async () => {
    await performShutdown(
      scheduler,
      app,
      db,
      (code: number) => process.exit(code)
    );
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
