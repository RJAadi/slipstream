/**
 * Local preferences (localStorage)
 */

import type { Id } from '@slipstream/shared';

interface Prefs {
  openStandby: Id[];
  splitRatio: number;
  browserNotifications: boolean;
}

const DEFAULTS: Prefs = {
  openStandby: [],
  splitRatio: 0.5,
  browserNotifications: false,
};

export function getPrefs(): Prefs {
  try {
    const stored = localStorage.getItem('slipstream:prefs');
    if (stored) {
      return { ...DEFAULTS, ...JSON.parse(stored) };
    }
  } catch {
    // Ignore parse errors
  }
  return DEFAULTS;
}

export function setPrefs(prefs: Partial<Prefs>): void {
  try {
    const current = getPrefs();
    const updated = { ...current, ...prefs };
    localStorage.setItem('slipstream:prefs', JSON.stringify(updated));
  } catch {
    // Ignore storage errors
  }
}
