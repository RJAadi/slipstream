/**
 * How a task card gets opened.
 *
 * - Editing: a strip (click or Enter) lifts itself and sets `#/task/<id>`; the card
 *   host follows the route and explodes the card out of that strip. A deep link to
 *   the same route opens the card with a plain fade.
 * - From elsewhere (a notification): `openTask` opens the task's standby board
 *   when it is tucked, then explodes the card out of its strip when the strip is
 *   on screen, else routes to it.
 * - Creating: `openCreateCard(draft, origin, closeTo)` opens the card in create
 *   mode, grown from `origin` (the button it came from) or faded in when there is
 *   none. Cancelled, it collapses back into `origin`, or into `closeTo` when the
 *   thing it grew from is gone by then (quick add hands over to it and closes).
 */

import { tick } from 'svelte';
import type { Board, Id, Task, TaskDraft } from '@slipstream/shared';
import type { AlarmInput } from '../lib/api.ts';
import { router } from '../lib/router.svelte.ts';
import { standby } from '../standby/standby.svelte.ts';
import { liftStrip, stripOnScreen, type Origin } from './explode.ts';

/** A new task's starting values. Without a (known) board it goes on the default or first main board. */
export type NewTaskDraft = Partial<TaskDraft> & { boardId?: Id; alarms?: AlarmInput[] };

export interface CreateRequest {
  draft: NewTaskDraft;
  origin: Origin | null;
  /** What a cancelled card collapses into instead of `origin` (measured then: it may have moved). */
  closeTo?: HTMLElement | null;
}

class CardRequests {
  /** The open create-mode card, if any. */
  create = $state<CreateRequest | null>(null);

  /** The strip a click asked to open, with the time its lift started. */
  private pending: { id: Id; strip: HTMLElement; liftedAt: number } | null = null;

  /** A strip was clicked: lift it and route to its card. */
  openFromStrip(id: Id, strip: HTMLElement): void {
    // A second press while this task's card is already on its way (inside the lift) changes nothing
    const routed = router.route.name === 'task' && router.route.id === id;
    if (routed || (this.pending?.id === id && performance.now() - this.pending.liftedAt < 1000)) return;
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

  openCreate(draft: NewTaskDraft, origin: CreateRequest['origin'] = null, closeTo: HTMLElement | null = null): void {
    this.create = { draft, origin, closeTo };
  }
}

export const cardRequests = new CardRequests();

/** Open the full task form (the task card in create mode). */
export function openCreateCard(draft: NewTaskDraft, origin: CreateRequest['origin'] = null, closeTo: HTMLElement | null = null): void {
  cardRequests.openCreate(draft, origin, closeTo);
}

/** How long a standby board takes to open in the split (its grid rows ease over 450 ms). */
const STANDBY_OPEN_MS = 460;

/** A task's strip on a board (not a copy in a card, quick add or a drag). */
function stripOf(id: Id): HTMLElement | null {
  return (
    Array.from(document.querySelectorAll<HTMLElement>('.task[data-id]')).find(
      (el) => el.dataset.id === id && !el.closest('.qa, .xo, .drag-layer')
    ) ?? null
  );
}

/**
 * Open task `id`'s card from outside the boards (a notification, the
 * notifications panel). A tucked standby board it is on opens first; the card
 * then grows out of the task's strip when that is on screen, else fades in.
 * A task that is no longer here is said so by the card host.
 */
export async function openTask(app: { tasksById: Map<Id, Task>; boards: Board[] }, id: Id): Promise<void> {
  const task = app.tasksById.get(id);
  const board = task ? app.boards.find((b) => b.id === task.boardId) : undefined;
  if (board?.placement === 'standby' && !standby.isOpen(board.id)) {
    standby.set(board.id, true);
    await new Promise((resolve) => setTimeout(resolve, STANDBY_OPEN_MS));
  }
  await tick();
  const strip = stripOf(id);
  strip?.scrollIntoView?.({ block: 'nearest' });
  if (stripOnScreen(strip)) cardRequests.openFromStrip(id, strip);
  else router.navigate({ name: 'task', id });
}
