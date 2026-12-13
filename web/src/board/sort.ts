/** The names of the sort modes, as the board's sort chip shows them. */

import type { SortMode } from '@slipstream/shared';

export const SORT_LABELS: Record<SortMode, string> = {
  eta: 'ETA',
  priority: 'Priority',
  blend: 'ETA + priority',
  manual: 'Manual',
};

/** "sorted by ETA + priority", for the task card's header. */
export function sortedBy(mode: SortMode): string {
  return `sorted by ${SORT_LABELS[mode]}`;
}
