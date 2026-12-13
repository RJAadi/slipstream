/**
 * How a task card gets opened.
 *
 * - Editing: a strip (click or Enter) lifts itself and sets `#/task/<id>`; the card
 *   host follows the route and explodes the card out of that strip. A deep link to
 *   the same route opens the card with a plain fade.
 * - Creating: `openCreateCard(draft, origin)` opens the card in create mode, grown
 *   from `origin` (the button it came from) or faded in when there is none.
 */

import type { Id, TaskDraft } from '@slipstream/shared';
import type { AlarmInput } from '../lib/api.ts';
import { router } from '../lib/router.svelte.ts';
import { liftStrip, type Origin } from './explode.ts';

export type NewTaskDraft = Partial<TaskDraft> & { boardId: Id; alarms?: AlarmInput[] };

export interface CreateRequest {
  draft: NewTaskDraft;
  origin: Origin | null;
}

class CardRequests {
  /** The open create-mode card, if any. */
  create = $state<CreateRequest | null>(null);

  /** The strip a click asked to open, with the time its lift started. */
  private pending: { id: Id; strip: HTMLElement; liftedAt: number } | null = null;

  /** A strip was clicked: lift it and route to its card. */
  openFromStrip(id: Id, strip: HTMLElement): void {
    liftStrip(strip);
    this.pending = { id, strip, liftedAt: performance.now() };
    router.navigate({ name: 'task', id });
  }

  /** The strip a click opened this card from, if it was a click; consumed once. */
  takeStrip(id: Id): { strip: HTMLElement; liftedAt: number } | null {
    const p = this.pending;
    this.pending = null;
    return p && p.id === id ? { strip: p.strip, liftedAt: p.liftedAt } : null;
  }

  openCreate(draft: NewTaskDraft, origin: CreateRequest['origin'] = null): void {
    this.create = { draft, origin };
  }
}

export const cardRequests = new CardRequests();

/** Open the full task form (the task card in create mode). */
export function openCreateCard(draft: NewTaskDraft, origin: CreateRequest['origin'] = null): void {
  cardRequests.openCreate(draft, origin);
}
