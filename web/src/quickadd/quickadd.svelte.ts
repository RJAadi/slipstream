/**
 * Whether quick add is open, and what opened it: the FAB, or `n` (on a strip
 * or a board, whose board the task then goes on). It stays open until its
 * close has finished playing.
 */

import type { Id } from '@slipstream/shared';

export interface QuickAddRequest {
  /** The board it was opened from, if any. */
  boardId: Id | null;
  /** Where focus goes back to when it closes (else the FAB). */
  returnFocus: HTMLElement | null;
}

class QuickAddRequests {
  request = $state<QuickAddRequest | null>(null);

  open(request: QuickAddRequest): void {
    if (!this.request) this.request = request;
  }

  closed(): void {
    this.request = null;
  }
}

export const quickAdd = new QuickAddRequests();

/** The board an element is on (a strip, a board's header, a tucked standby header), outside any open card. */
export function boardOf(el: Element | null): Id | null {
  if (!el || el.closest('.xo')) return null;
  return el.closest<HTMLElement>('[data-board-id]')?.dataset.boardId ?? null;
}
