/**
 * The drag in progress, as the boards draw it: which strip is lifted (its
 * slot collapses), where the placeholder gap is, and which tucked standby
 * header the pointer rests on. The pointer handling itself is in `drag.ts`;
 * this is only what it tells the boards.
 */

import type { Id } from '@slipstream/shared';

export interface DropSlot {
  boardId: Id;
  /** Where the gap is among the board's active strips, not counting the lifted one. */
  index: number;
}

export class DragSession {
  /** The task being dragged, once the drag has started. */
  taskId = $state<Id | null>(null);
  /** The gap's height: the lifted strip's. */
  height = $state(0);
  /** Where the task would land. It stays put while the pointer is between boards. */
  slot = $state<DropSlot | null>(null);
  /** The tucked standby board whose header the pointer rests on; the gap hides meanwhile. */
  tucked = $state<Id | null>(null);

  get active(): boolean {
    return this.taskId !== null;
  }

  /** The board the gap shows on now, if any. */
  get target(): Id | null {
    return this.tucked ? null : (this.slot?.boardId ?? null);
  }

  start(taskId: Id, height: number, slot: DropSlot): void {
    this.taskId = taskId;
    this.height = height;
    this.slot = slot;
    this.tucked = null;
  }

  place(slot: DropSlot | null): void {
    if (slot?.boardId === this.slot?.boardId && slot?.index === this.slot?.index) return;
    this.slot = slot;
  }

  clear(): void {
    this.taskId = null;
    this.slot = null;
    this.tucked = null;
  }
}

/** The one drag at a time. */
export const drag = new DragSession();
