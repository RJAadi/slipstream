/**
 * A board's fields in Settings → Boards: the card lists fields in order, and up
 * to three of them show on the board's strips (face fields).
 */

import type { Board, FieldDef, Id } from '@slipstream/shared';
import { canShowOnStrip, LINK_FACE_ID, MAX_FACE_FIELDS, resolveField } from '../board/face.ts';

/** A field a board can list: a library field, or the task's own Link. */
export interface FieldChoice {
  id: Id;
  label: string;
  type: FieldDef['type'] | 'link';
}

/** What a card or face entry stands for; null for an id no field has (any more), or a disabled field. */
export function fieldChoice(id: Id, fields: ReadonlyMap<Id, FieldDef>): FieldChoice | null {
  if (id === LINK_FACE_ID) return { id, label: 'Link', type: 'link' };
  const field = resolveField(id, fields);
  return field && field.enabled ? { id, label: field.label, type: field.type } : null;
}

/** The enabled fields (and Link) the board's card doesn't list yet, in library order, Link after the built-ins. */
export function cardFieldChoices(board: Board, fields: ReadonlyMap<Id, FieldDef>): FieldChoice[] {
  const listed = new Set(board.cardFields.map((id) => resolveField(id, fields)?.id ?? id));
  const library = [...fields.values()].filter((f) => f.enabled && !listed.has(f.id)).sort((a, b) => a.position - b.position);
  const choices: FieldChoice[] = library.map((f) => ({ id: f.id, label: f.label, type: f.type }));
  if (!listed.has(LINK_FACE_ID)) {
    const after = choices.findIndex((c) => !fields.get(c.id)?.builtin);
    choices.splice(after < 0 ? choices.length : after, 0, { id: LINK_FACE_ID, label: 'Link', type: 'link' });
  }
  return choices;
}

/** The card fields that could go on the strip and aren't there yet; none once three are. */
export function faceFieldChoices(board: Board, fields: ReadonlyMap<Id, FieldDef>): FieldChoice[] {
  if (board.faceFields.length >= MAX_FACE_FIELDS) return [];
  return board.cardFields
    .filter((id) => !board.faceFields.includes(id) && canShowOnStrip(id, fields))
    .flatMap((id) => fieldChoice(id, fields) ?? []);
}

/** The board's lists with a field taken off the card, and so off the strip. */
export function withoutCardField(board: Board, id: Id): Pick<Board, 'cardFields' | 'faceFields'> {
  return { cardFields: board.cardFields.filter((f) => f !== id), faceFields: board.faceFields.filter((f) => f !== id) };
}
