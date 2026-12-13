import * as http from 'node:http';
import { openDb, migrate, type DatabaseSync } from '../src/db/db.ts';
import { vi } from 'vitest';

export function createTestDb(): DatabaseSync {
  const db = openDb(':memory:');
  migrate(db);
  return db;
}

export function createISOTimestamp(): string {
  return new Date().toISOString();
}

/**
 * Runs `fn` while a trigger aborts every `statement` (e.g. 'DELETE ON board').
 * Used to test transaction rollback by forcing a failure partway through.
 *
 * @param when - Optional WHEN clause to conditionally fire the trigger
 */
export async function failing<T>(
  db: DatabaseSync,
  statement: string,
  fn: () => Promise<T>,
  when?: string
): Promise<T> {
  const whenClause = when ? `WHEN ${when}` : '';
  db.exec(
    `CREATE TRIGGER forced_failure BEFORE ${statement} ${whenClause} BEGIN SELECT RAISE(ABORT, 'forced failure'); END`
  );
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return await fn();
  } finally {
    errors.mockRestore();
    db.exec('DROP TRIGGER forced_failure');
  }
}

/**
 * Synchronous version of failing() for non-async functions.
 * Sets up a trigger, runs `fn`, then cleans up. The trigger stays active
 * during `fn`, which is expected to throw.
 */
export function failingSync<T>(db: DatabaseSync, statement: string, fn: () => T, when?: string): T {
  const whenClause = when ? `WHEN ${when}` : '';
  db.exec(
    `CREATE TRIGGER forced_failure BEFORE ${statement} ${whenClause} BEGIN SELECT RAISE(ABORT, 'forced failure'); END`
  );
  try {
    return fn();
  } finally {
    db.exec('DROP TRIGGER forced_failure');
  }
}

/** A live `GET /api/events` stream over a real keep-alive connection. */
export interface LiveStream {
  /** Everything received so far. */
  readonly text: string;
  /** True once the response has ended or the connection broke. */
  readonly closed: boolean;
  /** Resolves on a clean end of the response; rejects if the connection breaks first (ECONNRESET, aborted). */
  readonly ended: Promise<void>;
  /** Resolves once the received text contains `needle`. */
  receive(needle: string): Promise<void>;
  destroy(): void;
}

/**
 * Opens `/api/events` on 127.0.0.1:`port` and resolves once `: connected` has
 * arrived. Rejects with the status code when the server answers anything but 200.
 */
export function openStream(port: number, cookie?: string): Promise<LiveStream> {
  const agent = new http.Agent({ keepAlive: true });
  let text = '';
  let closed = false;
  const waiters: { needle: string; resolve: () => void }[] = [];
  let resolveEnded!: () => void;
  let rejectEnded!: (error: Error) => void;
  const ended = new Promise<void>((resolve, reject) => {
    resolveEnded = resolve;
    rejectEnded = reject;
  });
  // A test that never awaits `ended` doesn't leave an unhandled rejection behind.
  ended.catch(() => {});

  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/events', agent, headers: cookie ? { cookie } : {} },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          agent.destroy();
          reject(new Error(`status ${res.statusCode}`));
          return;
        }
        const stream: LiveStream = {
          get text() {
            return text;
          },
          get closed() {
            return closed;
          },
          ended,
          receive(needle) {
            if (text.includes(needle)) return Promise.resolve();
            return new Promise((resolveWaiter) => waiters.push({ needle, resolve: resolveWaiter }));
          },
          destroy() {
            req.destroy();
            agent.destroy();
          },
        };
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          text += chunk;
          for (const waiter of [...waiters]) {
            if (!text.includes(waiter.needle)) continue;
            waiters.splice(waiters.indexOf(waiter), 1);
            waiter.resolve();
          }
          if (text.includes(': connected\n\n')) resolve(stream);
        });
        // Each of these also rejects the open itself if `: connected` never came.
        res.on('end', () => {
          closed = true;
          resolveEnded();
          reject(new Error('the stream ended before : connected'));
        });
        res.on('error', (error) => {
          closed = true;
          rejectEnded(error);
          reject(error);
        });
        res.on('close', () => {
          if (closed) return;
          closed = true;
          const error = new Error('the connection closed before the response ended');
          rejectEnded(error);
          reject(error);
        });
      }
    );
    req.on('error', (error) => {
      closed = true;
      rejectEnded(error);
      reject(error);
    });
  });
}
