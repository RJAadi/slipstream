import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { performShutdown, resetShutdownState } from '../src/main.ts';

describe('shutdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetShutdownState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetShutdownState();
  });

  it('› close that never resolves → exit(1) after deadline', async () => {
    const scheduler = { stop: vi.fn().mockResolvedValue(undefined) };
    const app = { close: vi.fn().mockReturnValue(new Promise(() => {})) }; // Never resolves
    const db = { close: vi.fn() };
    const processExit = vi.fn();

    // Start shutdown
    const shutdownPromise = performShutdown(scheduler, app, db, processExit);

    // Advance time past the 5s deadline
    await vi.advanceTimersByTimeAsync(5100);

    // Wait for shutdown to complete
    await shutdownPromise;

    // Should have called exit(1)
    expect(processExit).toHaveBeenCalledWith(1);
    expect(scheduler.stop).toHaveBeenCalled();
    expect(app.close).toHaveBeenCalled();
    // db.close not called because app.close never resolved
    expect(db.close).not.toHaveBeenCalled();
  }, 10000);

  it('› close that resolves → exit(0) and cleanup completes', async () => {
    const scheduler = { stop: vi.fn().mockResolvedValue(undefined) };
    const app = { close: vi.fn().mockResolvedValue(undefined) };
    const db = { close: vi.fn() };
    const processExit = vi.fn();

    // Start shutdown
    const shutdownPromise = performShutdown(scheduler, app, db, processExit);

    // Advance timers to let promises resolve
    await vi.advanceTimersByTimeAsync(100);

    // Wait for shutdown to complete
    await shutdownPromise;

    // Should have called exit(0)
    expect(processExit).toHaveBeenCalledWith(0);
    expect(scheduler.stop).toHaveBeenCalled();
    expect(app.close).toHaveBeenCalled();
    expect(db.close).toHaveBeenCalled();
  });

  it('› second signal during shutdown exits immediately', async () => {
    const scheduler = { stop: vi.fn().mockResolvedValue(undefined) };
    const app = { close: vi.fn().mockReturnValue(new Promise(() => {})) }; // Never resolves
    const db = { close: vi.fn() };
    const processExit = vi.fn();

    // Start shutdown (but don't await it, it will hang)
    void performShutdown(scheduler, app, db, processExit);

    // Advance a bit to let first shutdown start
    await vi.advanceTimersByTimeAsync(100);

    // Verify first shutdown started but hasn't exited yet
    expect(processExit).not.toHaveBeenCalled();

    // Call shutdown again (second signal) and await it
    await performShutdown(scheduler, app, db, processExit);

    // Second call should have exited immediately with code 1
    expect(processExit).toHaveBeenCalledWith(1);
    expect(processExit).toHaveBeenCalledTimes(1);
  });
});
