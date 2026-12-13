/**
 * Which standby boards are open in the split below the main boards, and how
 * tall the split is. Both are kept in the local prefs, so they survive a reload.
 */

import type { Id } from '@slipstream/shared';
import { getPrefs, setPrefs } from '../lib/prefs.ts';

/** The splitter keeps both the main boards and the open standby boards usable. */
export const MIN_SPLIT = 0.25;
export const MAX_SPLIT = 0.75;

/** However tall the split, the main boards keep this much height (px): a header and a strip clear of the FAB. */
export const MAIN_MIN = 240;

export const clampSplit = (ratio: number) => Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, ratio));

/** The tallest split a window of `area` px under the top bar (and banner) allows: MAX_SPLIT, or less to keep MAIN_MIN. */
export const maxSplitFor = (area: number) => Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, (area - MAIN_MIN) / area));

export class StandbyView {
  /** Open boards, in the order they were opened. */
  open = $state<Id[]>([]);
  /** The split's share of the window under the top bar; null until the splitter is first dragged. */
  ratio = $state<number | null>(null);

  constructor() {
    const prefs = getPrefs();
    this.open = Array.isArray(prefs.openStandby) ? prefs.openStandby.filter((id) => typeof id === 'string') : [];
    this.ratio = typeof prefs.splitRatio === 'number' ? clampSplit(prefs.splitRatio) : null;
  }

  isOpen(id: Id): boolean {
    return this.open.includes(id);
  }

  set(id: Id, open: boolean): void {
    if (open === this.isOpen(id)) return;
    this.open = open ? [...this.open, id] : this.open.filter((x) => x !== id);
    setPrefs({ openStandby: this.open });
  }

  tuckAll(): void {
    if (!this.open.length) return;
    this.open = [];
    setPrefs({ openStandby: [] });
  }

  /** Forget boards that are gone or no longer on standby. */
  keepOnly(ids: ReadonlySet<Id>): void {
    const kept = this.open.filter((id) => ids.has(id));
    if (kept.length === this.open.length) return;
    this.open = kept;
    setPrefs({ openStandby: kept });
  }

  /** Set the split while the splitter moves; `save` once it is let go. */
  resize(ratio: number | null, save = true): void {
    this.ratio = ratio === null ? null : clampSplit(ratio);
    if (save) setPrefs({ splitRatio: this.ratio });
  }
}

export const standby = new StandbyView();
