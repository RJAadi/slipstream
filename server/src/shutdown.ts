/**
 * Graceful shutdown handler with hard deadline
 */

export interface ShutdownDeps {
  scheduler: { stop(): Promise<void> };
  app: { close(): Promise<void> };
  db: { close(): void };
  exit: (code: number) => void;
  log?: (message: string) => void;
  deadlineMs?: number;
}

/**
 * Create a shutdown handler with hard deadline.
 * Returns a function that performs graceful shutdown with timeout.
 * Second call exits immediately.
 */
export function createShutdownHandler(deps: ShutdownDeps): () => Promise<void> {
  const { scheduler, app, db, deadlineMs = 5000 } = deps;
  const log = deps.log || console.log;
  let shutdownInProgress = false;

  return async function shutdown(): Promise<void> {
    // Second signal during shutdown → exit immediately
    if (shutdownInProgress) {
      deps.exit(1);
      return;
    }
    shutdownInProgress = true;

    log('Shutting down...');

    let deadline: NodeJS.Timeout | null = null;

    // Wrap exit to clear timer and resolve
    const wrappedExit = (code: number) => {
      if (deadline) clearTimeout(deadline);
      deps.exit(code);
    };

    // Set up deadline
    deadline = setTimeout(() => {
      console.warn('Shutdown deadline exceeded, forcing exit');
      wrappedExit(1);
    }, deadlineMs);
    deadline.unref(); // Don't keep process alive if shutdown completes normally

    try {
      await scheduler.stop();
      await app.close();
      db.close();
      wrappedExit(0);
    } catch (error) {
      console.error('Error during shutdown:', error);
      wrappedExit(1);
    }
  };
}
