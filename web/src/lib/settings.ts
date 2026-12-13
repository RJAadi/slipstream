/**
 * A change to the settings, as PATCH /api/settings takes it: any keys of any
 * section (and of display.clock), merged over the settings as the server does.
 */

import type { Settings } from '@slipstream/shared';

export type SettingsChange = {
  [K in keyof Settings]?: K extends 'display'
    ? Partial<Omit<Settings['display'], 'clock'>> & { clock?: Partial<Settings['display']['clock']> }
    : Partial<Settings[K]>;
};

/** `change` over `base`, section by section and display.clock key by key, as the server merges a PATCH. */
export function mergeSettings(base: Settings, change: SettingsChange): Settings {
  const merged = { ...base } as Record<string, unknown>;
  for (const [section, values] of Object.entries(change)) {
    if (!values) continue;
    const current = base[section as keyof Settings] as Record<string, unknown>;
    merged[section] = { ...current, ...values };
  }
  const clock = change.display?.clock;
  if (clock) merged.display = { ...(merged.display as Settings['display']), clock: { ...base.display.clock, ...clock } };
  return merged as unknown as Settings;
}
