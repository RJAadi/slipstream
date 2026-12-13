import { openDb, migrate, type DatabaseSync } from '../src/db/db.ts';

export function createTestDb(): DatabaseSync {
  const db = openDb(':memory:');
  migrate(db);
  return db;
}

export function createISOTimestamp(): string {
  return new Date().toISOString();
}
