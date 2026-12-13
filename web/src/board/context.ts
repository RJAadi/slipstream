/**
 * What the holding and landed strips of a board need besides their task.
 */

import type { FieldDef, Id, Sector } from '@slipstream/shared';
import type { ClockOpts } from './when.ts';

export interface StripContext {
  sectorsById: ReadonlyMap<Id, Sector>;
  sectors: Sector[];
  fieldsById: ReadonlyMap<Id, FieldDef>;
  /** The board's face fields, in order. */
  faceFields: Id[];
  now: number;
  clock: ClockOpts;
  reduced: boolean;
}
