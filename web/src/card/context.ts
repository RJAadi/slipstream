/**
 * What every tile of an open task card can read and do. TaskCard provides it
 * with getters, so tiles read live values (the task, the clock) reactively.
 */

import { getContext, setContext } from 'svelte';
import type { Alarm, Board, FieldDef, Id, Level, Sector, Task } from '@slipstream/shared';
import type { AlarmInput } from '../lib/api.ts';
import type { ClockOpts } from '../board/when.ts';

/** Task operations that are routes of their own rather than field edits. */
export type TaskOp = 'land' | 'unland' | 'start' | 'unhold' | 'ack' | 'timer-start' | 'timer-stop';

/** The task fields a card edits directly (everything else goes through an operation). */
export type TaskFields = Partial<
  Pick<
    Task,
    | 'title'
    | 'sectorId'
    | 'link'
    | 'notes'
    | 'eta'
    | 'etaMode'
    | 'timerDurationMs'
    | 'notifyAtEta'
    | 'priority'
    | 'status'
    | 'values'
    | 'checklist'
    | 'repeat'
  >
>;

export interface CardEdits {
  /** True while the card is a new task's form: edits change a local draft. */
  readonly creating: boolean;
  patch(fields: TaskFields): Promise<void>;
  op(op: TaskOp): Promise<void>;
  hold(untilMs: number): Promise<void>;
  addAlarm(draft: AlarmInput): Promise<void>;
  removeAlarm(id: Id): Promise<void>;
}

export interface CardContext {
  readonly task: Task;
  readonly board: Board;
  readonly sector: Sector | undefined;
  readonly alarms: Alarm[];
  readonly fields: ReadonlyMap<Id, FieldDef>;
  readonly now: number;
  readonly clock: ClockOpts;
  /**
   * The zone the server works out repeats in when the task lands: the Settings
   * time zone, else the server's. Times worked out in it still show in `clock.tz`.
   */
  readonly repeatZone: string;
  /** Raw attention level of the task right now. */
  readonly level: Level;
  readonly dueSoonWindowMs: number;
  readonly notifyAtEta: boolean;
  readonly reduced: boolean;
  readonly edit: CardEdits;
}

const KEY = Symbol('task-card');

export function provideCard(ctx: CardContext): void {
  setContext(KEY, ctx);
}

export function useCard(): CardContext {
  return getContext<CardContext>(KEY);
}
