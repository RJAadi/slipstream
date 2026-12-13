import type { z } from 'zod';
import type { DatabaseSync } from '../db/db.ts';
import type { Settings } from '../../../shared/src/types.ts';
import type { SettingsPatch } from '../../../shared/src/schemas.ts';
import { DEFAULT_SETTINGS } from '../../../shared/src/defaults.ts';

const SETTINGS_KEY = 'settings';

/** Stored settings: any subset of the keys, as older rows and backups may have. */
export type StoredSettings = z.infer<typeof SettingsPatch>;

/**
 * `stored` deep-merged over `defaults` (DEFAULT_SETTINGS unless given), so
 * every key is present: each section, and display.clock, key by key. A PATCH
 * passes the current settings as `defaults`.
 */
export function mergeWithDefaults(stored: StoredSettings, defaults: Settings = DEFAULT_SETTINGS): Settings {
  const d = defaults;
  return {
    theme: { ...d.theme, ...stored.theme },
    display: { ...d.display, ...stored.display, clock: { ...d.display.clock, ...stored.display?.clock } },
    behaviour: { ...d.behaviour, ...stored.behaviour },
    attention: { ...d.attention, ...stored.attention },
    quietHours: { ...d.quietHours, ...stored.quietHours },
    cleanup: { ...d.cleanup, ...stored.cleanup },
    backup: { ...d.backup, ...stored.backup },
    security: { ...d.security, ...stored.security },
    onboarding: { ...d.onboarding, ...stored.onboarding },
  };
}

/**
 * Get settings, merging over defaults for any missing keys
 */
export function get(db: DatabaseSync): Settings {
  const stmt = db.prepare('SELECT value FROM setting WHERE key = ?');
  const row = stmt.get(SETTINGS_KEY) as { value: string } | undefined;

  if (!row) {
    // No settings in database, return defaults
    return DEFAULT_SETTINGS;
  }

  return mergeWithDefaults(JSON.parse(row.value) as StoredSettings);
}

/**
 * Put (upsert) settings
 */
export function put(db: DatabaseSync, settings: Settings): void {
  const value = JSON.stringify(settings);
  const stmt = db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  stmt.run(SETTINGS_KEY, value);
}

/** A periodic scheduler job: the daily cleanup or the scheduled backup. */
export type Job = 'cleanup' | 'backup';

const lastRunKey = (job: Job) => `last_run:${job}`;

/**
 * When `job` last ran (epoch ms), or null if it never has. The marker is a row
 * of its own beside the settings row: it isn't part of Settings, so backups
 * don't carry it and a restore leaves it in place.
 */
export function getLastRun(db: DatabaseSync, job: Job): number | null {
  return getInstant(db, lastRunKey(job));
}

export function putLastRun(db: DatabaseSync, job: Job, now: number): void {
  putInstant(db, lastRunKey(job), now);
}

const ETA_RULES_KEY = 'eta_rules_changed_at';

/**
 * When the rules for ETA notifications last changed (epoch ms): Notify at ETA,
 * globally or on a board, or the notification retention. Null if they never
 * have. A row beside the settings row, like the last-run markers.
 */
export function getEtaRulesChangedAt(db: DatabaseSync): number | null {
  return getInstant(db, ETA_RULES_KEY);
}

export function putEtaRulesChangedAt(db: DatabaseSync, now: number): void {
  putInstant(db, ETA_RULES_KEY, now);
}

function getInstant(db: DatabaseSync, key: string): number | null {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return null;
  try {
    const ms = Date.parse(JSON.parse(row.value));
    return Number.isNaN(ms) ? null : ms;
  } catch {
    return null;
  }
}

function putInstant(db: DatabaseSync, key: string, now: number): void {
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(new Date(now).toISOString()));
}
