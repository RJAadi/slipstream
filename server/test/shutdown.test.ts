import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createShutdownHandler, type ShutdownDeps } from '../src/shutdown.ts';

describe('shutdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** Fakes for every dependency; `close` is the app's close. */
  function setup(close: () => Promise<void>) {
    const deps = {
      scheduler: { stop: vi.fn(async () => {}) },
      app: { close: vi.fn(close) },
      db: { close: vi.fn() },
      exit: vi.fn(),
      log: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    } satisfies ShutdownDeps;
    return { ...deps, shutdown: createShutdownHandler(deps) };
  }

  const never = () => new Promise<void>(() => {});

  it('› a close that resolves → scheduler, app, db in order, exit(0), no timer left', async () => {
    const { shutdown, scheduler, app, db, exit, log } = setup(async () => {});

    await shutdown();

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    const order = [scheduler.stop, app.close, db.close].map((fn) => fn.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(vi.getTimerCount()).toBe(0);
    expect(log.warn).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  it('› a close that never resolves → no exit at 4999 ms, exit(1) once at 5000 ms', async () => {
    const { shutdown, db, exit, log } = setup(never);

    void shutdown();
    await vi.advanceTimersByTimeAsync(4999);
    expect(exit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(db.close).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('› the deadline timer is unref’d, so it never keeps the process alive', async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const { shutdown } = setup(never);

    void shutdown();

    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
    expect((setTimeoutSpy.mock.results[0].value as NodeJS.Timeout).hasRef()).toBe(false);
  });

  it('› a close that finishes after the deadline doesn’t exit a second time', async () => {
    let finish!: () => void;
    const { shutdown, exit } = setup(() => new Promise<void>((resolve) => (finish = resolve)));

    const done = shutdown();
    await vi.advanceTimersByTimeAsync(5000);
    finish();
    await done;

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('› a close that rejects → exit(1), the error logged, no timer left', async () => {
    const { shutdown, exit, log } = setup(async () => {
      throw new Error('close failed');
    });

    await shutdown();

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('› a second signal during shutdown → exit(1) immediately', async () => {
    const { shutdown, exit } = setup(never);

    void shutdown();
    await vi.advanceTimersByTimeAsync(100);
    expect(exit).not.toHaveBeenCalled();

    void shutdown();

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
