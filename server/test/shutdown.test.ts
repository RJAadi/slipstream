import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createShutdownHandler } from '../src/shutdown.ts';

describe('shutdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('› close that never resolves → no exit at 4999ms, exit(1) at 5000ms', async () => {
    const scheduler = { stop: vi.fn().mockResolvedValue(undefined) };
    const app = { close: vi.fn().mockReturnValue(new Promise(() => {})) }; // Never resolves
    const db = { close: vi.fn() };
    const processExit = vi.fn();
    const log = vi.fn();

    const shutdown = createShutdownHandler({
      scheduler,
      app,
      db,
      exit: processExit,
      log,
      deadlineMs: 5000,
    });

    // Start shutdown (don't await, it will hang)
    void shutdown();

    // Advance time to just before deadline
    await vi.advanceTimersByTimeAsync(4999);

    // Should not have exited yet
    expect(processExit).not.toHaveBeenCalled();

    // Advance 1ms more to reach deadline
    await vi.advanceTimersByTimeAsync(1);

    // Should have called exit(1) exactly once
    expect(processExit).toHaveBeenCalledWith(1);
    expect(processExit).toHaveBeenCalledTimes(1);
    expect(scheduler.stop).toHaveBeenCalled();
    expect(app.close).toHaveBeenCalled();
    // db.close not called because app.close never resolved
    expect(db.close).not.toHaveBeenCalled();
  });

  it('› close that resolves → exit(0) and no pending timers', async () => {
    const scheduler = { stop: vi.fn().mockResolvedValue(undefined) };
    const app = { close: vi.fn().mockResolvedValue(undefined) };
    const db = { close: vi.fn() };
    const processExit = vi.fn();
    const log = vi.fn();

    const shutdown = createShutdownHandler({
      scheduler,
      app,
      db,
      exit: processExit,
      log,
    });

    // Start shutdown
    const shutdownPromise = shutdown();

    // Advance timers to let promises resolve
    await vi.advanceTimersByTimeAsync(100);

    // Wait for shutdown to complete
    await shutdownPromise;

    // Should have called exit(0)
    expect(processExit).toHaveBeenCalledWith(0);
    expect(scheduler.stop).toHaveBeenCalled();
    expect(app.close).toHaveBeenCalled();
    expect(db.close).toHaveBeenCalled();

    // No pending timers
    expect(vi.getTimerCount()).toBe(0);
  });

  it('› second signal during shutdown exits immediately', async () => {
    const scheduler = { stop: vi.fn().mockResolvedValue(undefined) };
    const app = { close: vi.fn().mockReturnValue(new Promise(() => {})) }; // Never resolves
    const db = { close: vi.fn() };
    const processExit = vi.fn();
    const log = vi.fn();

    const shutdown = createShutdownHandler({
      scheduler,
      app,
      db,
      exit: processExit,
      log,
    });

    // Start shutdown (but don't await it, it will hang)
    void shutdown();

    // Advance a bit to let first shutdown start
    await vi.advanceTimersByTimeAsync(100);

    // Verify first shutdown started but hasn't exited yet
    expect(processExit).not.toHaveBeenCalled();

    // Call shutdown again (second signal) and await it
    await shutdown();

    // Second call should have exited immediately with code 1
    expect(processExit).toHaveBeenCalledWith(1);
    expect(processExit).toHaveBeenCalledTimes(1);
  });
});
