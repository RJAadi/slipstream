import type { Id } from '../../../shared/src/types.ts';

// Error classes
export class VersionConflictError extends Error {
  public readonly currentVersion: number;

  constructor(currentVersion: number) {
    super(`Version conflict: current version is ${currentVersion}`);
    this.name = 'VersionConflictError';
    this.currentVersion = currentVersion;
  }
}

export class NotFoundError extends Error {
  constructor(entity: string, id: Id) {
    super(`${entity} not found: ${id}`);
    this.name = 'NotFoundError';
  }
}

// JSON column definitions per table
const JSON_COLUMNS: Record<string, Set<string>> = {
  board: new Set(['face_fields', 'card_fields']),
  sector: new Set([]),
  field: new Set(['config']),
  task: new Set(['values', 'checklist', 'repeat', 'time_tracked']),
  alarm: new Set([]),
  notification: new Set(['deliveries']),
  template: new Set(['defaults']),
  channel: new Set(['config']),
};

// Boolean column definitions per table (stored as INTEGER 0/1)
const BOOLEAN_COLUMNS: Record<string, Set<string>> = {
  board: new Set(['overdue_first', 'notify_at_eta']),
  field: new Set(['builtin', 'enabled']),
  task: new Set(['pinned', 'notify_at_eta']),
  notification: new Set(['late']),
  channel: new Set(['enabled']),
};

/**
 * Convert snake_case to camelCase
 */
function snakeToCamel(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

/**
 * Convert camelCase to snake_case
 */
function camelToSnake(str: string): string {
  return str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/**
 * Convert a database row to a camelCase object with parsed JSON columns
 */
export function rowToObject<T>(tableName: string, row: Record<string, unknown>): T {
  const jsonCols = JSON_COLUMNS[tableName] || new Set();
  const boolCols = BOOLEAN_COLUMNS[tableName] || new Set();
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(row)) {
    const camelKey = snakeToCamel(key);

    // Handle JSON columns
    if (jsonCols.has(key)) {
      result[camelKey] = value === null ? null : JSON.parse(value as string);
    }
    // Handle boolean columns (NULL stays null: "inherit" for nullable ones)
    else if (boolCols.has(key)) {
      result[camelKey] = value === null ? null : value === 1;
    }
    // Regular columns
    else {
      result[camelKey] = value;
    }
  }

  return result as T;
}

/**
 * Convert a camelCase object to a database row with stringified JSON columns
 */
export function objectToRow(tableName: string, obj: Record<string, unknown>): Record<string, unknown> {
  const jsonCols = JSON_COLUMNS[tableName] || new Set();
  const boolCols = BOOLEAN_COLUMNS[tableName] || new Set();
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    const snakeKey = camelToSnake(key);

    // Handle JSON columns
    if (jsonCols.has(snakeKey)) {
      result[snakeKey] = value === null ? null : JSON.stringify(value);
    }
    // Handle boolean columns (NULL stays NULL: "inherit" for nullable ones)
    else if (boolCols.has(snakeKey)) {
      result[snakeKey] = value === null ? null : value ? 1 : 0;
    }
    // Regular columns
    else {
      result[snakeKey] = value;
    }
  }

  return result;
}

/**
 * Build a SET clause for UPDATE statements from a patch object
 */
export function buildSetClause(tableName: string, patch: Record<string, unknown>): {
  setClause: string;
  values: unknown[];
} {
  const row = objectToRow(tableName, patch);
  const keys = Object.keys(row);

  if (keys.length === 0) {
    throw new Error('Cannot update with empty patch');
  }

  const setClause = keys.map((key) => `"${key}" = ?`).join(', ');
  const values = keys.map((key) => row[key]);

  return { setClause, values };
}
