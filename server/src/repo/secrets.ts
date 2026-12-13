import type { DatabaseSync } from '../db/db.ts';

/**
 * Get a secret by key
 */
export function get(db: DatabaseSync, key: string): string | null {
  const stmt = db.prepare('SELECT value FROM secret WHERE key = ?');
  const row = stmt.get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

/**
 * Put (upsert) a secret
 */
export function put(db: DatabaseSync, key: string, value: string): void {
  const stmt = db.prepare(
    'INSERT INTO secret (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  stmt.run(key, value);
}

/**
 * Remove a secret by key
 */
export function remove(db: DatabaseSync, key: string): void {
  const stmt = db.prepare('DELETE FROM secret WHERE key = ?');
  stmt.run(key);
}
