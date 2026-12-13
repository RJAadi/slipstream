import type { DatabaseSync } from '../db/db.ts';
import type { Settings } from '../../../shared/src/types.ts';
import { DEFAULT_SETTINGS } from '../../../shared/src/defaults.ts';

const SETTINGS_KEY = 'settings';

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

  const stored = JSON.parse(row.value) as Settings;

  // Deep merge with defaults
  return {
    theme: { ...DEFAULT_SETTINGS.theme, ...stored.theme },
    display: {
      ...DEFAULT_SETTINGS.display,
      ...stored.display,
      clock: { ...DEFAULT_SETTINGS.display.clock, ...stored.display?.clock },
    },
    behaviour: { ...DEFAULT_SETTINGS.behaviour, ...stored.behaviour },
    attention: { ...DEFAULT_SETTINGS.attention, ...stored.attention },
    quietHours: { ...DEFAULT_SETTINGS.quietHours, ...stored.quietHours },
    cleanup: { ...DEFAULT_SETTINGS.cleanup, ...stored.cleanup },
    backup: { ...DEFAULT_SETTINGS.backup, ...stored.backup },
    security: { ...DEFAULT_SETTINGS.security, ...stored.security },
    onboarding: { ...DEFAULT_SETTINGS.onboarding, ...(stored as any).onboarding },
  };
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
