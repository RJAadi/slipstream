/**
 * Local preferences (localStorage)
 */

import type { Id } from '@slipstream/shared';

interface Prefs {
  /** The standby boards open in the split, in the order they were opened. */
  openStandby: Id[];
  /**
   * The share of the window under the top bar that open standby boards take,
   * once the splitter has been dragged; null is the default height.
   */
  splitRatio: number | null;
  browserNotifications: boolean;
}

const DEFAULTS: Prefs = {
  openStandby: [],
  splitRatio: null,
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
