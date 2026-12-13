import { describe, it, expect } from 'vitest';
import { BUILTIN_FIELDS, type FieldDef } from '@slipstream/shared';
import { canShowOnStrip, LINK_FACE_ID, MAX_FACE_FIELDS } from '../src/board/face.ts';
import { cardFieldChoices, faceFieldChoices, withoutCardField } from '../src/settings/boardFields.ts';
import { moveItem } from '../src/settings/reorder.ts';
import { board, field } from './fixtures/boards.ts';

const meta = { owner: 'test', createdAt: '', updatedAt: '', version: 1 };
const builtins: FieldDef[] = BUILTIN_FIELDS.map((f) => ({ ...meta, ...f }));
const status = field('f-status', 'select', [['o1', 'Open']]);
const cost = field('f-cost', 'number');
const off = { ...field('f-off', 'select', [['o2', 'Old']]), enabled: false };
const fields = new Map([...builtins, status, cost, off].map((f) => [f.id, f]));

describe('canShowOnStrip', () => {
  it('is the fields a strip can show as a chip: link, checklist, progress, repeat, select and multi select', () => {
    const shows = [LINK_FACE_ID, 'builtin:checklist', 'builtin:progress', 'builtin:repeat', 'f-status'];
    for (const id of shows) expect(canShowOnStrip(id, fields), id).toBe(true);
    for (const id of ['builtin:priority', 'builtin:notes', 'builtin:alarms', 'builtin:time_tracked', 'f-cost', 'f-off', 'nope']) {
      expect(canShowOnStrip(id, fields), id).toBe(false);
    }
  });
});

describe('a board’s card and face fields', () => {
  it('offers the enabled fields and Link that the card doesn’t list yet, in library order', () => {
    const b = board('b', 'B', { cardFields: ['builtin:priority', LINK_FACE_ID] });
    const ids = cardFieldChoices(b, fields).map((c) => c.id);
    expect(ids).not.toContain('builtin:priority');
    expect(ids).not.toContain(LINK_FACE_ID);
    expect(ids).not.toContain('f-off');
    expect(ids).toEqual(expect.arrayContaining(['builtin:checklist', 'f-status', 'f-cost']));
    expect(cardFieldChoices(board('c', 'C'), fields).map((c) => c.id)).toContain(LINK_FACE_ID);
    expect(cardFieldChoices(board('c', 'C'), fields).find((c) => c.id === LINK_FACE_ID)?.label).toBe('Link');
  });

  it('offers for the strip only card fields that show as a chip, until there are three', () => {
    const b = board('b', 'B', { cardFields: ['builtin:priority', 'builtin:checklist', 'f-status', 'f-cost', LINK_FACE_ID], faceFields: ['f-status'] });
    expect(faceFieldChoices(b, fields).map((c) => c.id)).toEqual(['builtin:checklist', LINK_FACE_ID]);
    const full = { ...b, faceFields: ['f-status', 'builtin:checklist', LINK_FACE_ID] };
    expect(full.faceFields).toHaveLength(MAX_FACE_FIELDS);
    expect(faceFieldChoices(full, fields)).toEqual([]);
  });

  it('taking a field off the card takes it off the strip too', () => {
    const b = board('b', 'B', { cardFields: ['builtin:checklist', 'f-status'], faceFields: ['f-status', 'builtin:checklist'] });
    expect(withoutCardField(b, 'f-status')).toEqual({ cardFields: ['builtin:checklist'], faceFields: ['builtin:checklist'] });
  });
});

describe('moveItem', () => {
  it('moves one entry to a new index and leaves the input as it was', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(moveItem(ids, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(ids, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(ids, 1, 1)).toEqual(ids);
    // Past either end it stops at the end
    expect(moveItem(ids, 0, -1)).toEqual(ids);
    expect(moveItem(ids, 3, 9)).toEqual(ids);
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
  });
});
