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
