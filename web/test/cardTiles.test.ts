import { describe, expect, it } from 'vitest';
import type { Board, FieldDef, Task } from '@slipstream/shared';
import { cardTiles, checklistShown, collapsesSelect, hasValue, SELECT_INLINE_MAX } from '../src/card/tiles.ts';

function field(id: string, key: string, type: FieldDef['type'], builtin = false, enabled = true, position = 0): FieldDef {
  return {
    id, key, label: key, type, config: {}, builtin, enabled, position,
    owner: 'local', createdAt: '', updatedAt: '', version: 1,
  };
}

const library = [
  field('01PRI', 'priority', 'priority', true, true, 0),
  field('01ALM', 'alarms', 'alarms', true, true, 1),
  field('01NOT', 'notes', 'notes', true, true, 2),
  field('01CHK', 'checklist', 'checklist', true, true, 3),
  field('01REP', 'repeat', 'repeat', true, true, 4),
  field('01TIM', 'time_tracked', 'time_tracked', true, true, 5),
  field('01PRO', 'progress', 'progress', true, true, 6),
  field('f-tags', 'tags', 'multiselect', false, true, 7),
  field('f-ref', 'ref', 'text', false, true, 8),
  field('f-off', 'off', 'text', false, false, 9),
  field('f-sum', 'summary', 'longtext', false, true, 10),
  field('f-status', 'status', 'select', false, true, 11),
  field('f-stage', 'stage', 'select', false, true, 12),
];
const fields = new Map(library.map((f) => [f.id, f]));

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1', boardId: 'b1', title: 'T', sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
    timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
    holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
    values: {}, checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
    owner: 'local', createdAt: '', updatedAt: '', version: 1, ...over,
  };
}

function board(cardFields: string[]): Pick<Board, 'cardFields'> {
  return { cardFields };
}

const keys = (t: ReturnType<typeof cardTiles>) => t.map((x) => x.k);

describe('cardTiles', () => {
  it('always shows the core tiles, in the reference order', () => {
    expect(keys(cardTiles(task(), board([]), fields, 0))).toEqual(['title', 'eta', 'priority', 'state', 'link', 'created']);
  });

  it('adds the board card fields, built-ins in their fixed slots and custom fields after', () => {
    const tiles = cardTiles(task(), board(['f-ref', 'builtin:notes', '01CHK', '01PRO', '01TIM', 'f-tags']), fields, 0);
    expect(keys(tiles)).toEqual([
      'title', 'eta', 'priority', 'checklist', 'state', 'link', 'notes', 'created',
      'progress', 'time_tracked', 'field:f-ref', 'field:f-tags',
    ]);
  });

  it('shows any field with a value even when the board does not list it', () => {
    const t = task({
      notes: 'hi',
      checklist: [{ id: 'c', text: 'x', done: false }],
      repeat: { freq: 'day', interval: 1, anchor: 'eta' },
      values: { 'builtin:progress': 40, 'f-ref': 'CHG-1', 'f-off': 'hidden' },
    });
    expect(keys(cardTiles(t, board([]), fields, 1))).toEqual([
      'title', 'eta', 'priority', 'checklist', 'state', 'link', 'alarms', 'notes', 'created', 'progress', 'repeat', 'field:f-ref',
    ]);
  });

  it('keeps tiles added ad hoc, and leaves out disabled and unknown fields', () => {
    expect(keys(cardTiles(task(), board(['nope', 'f-off']), fields, 0, ['f-sum', '01REP']))).toEqual([
      'title', 'eta', 'priority', 'state', 'link', 'created', 'repeat', 'field:f-sum',
    ]);
  });

  it('gives tiles their grid spans', () => {
    const tiles = cardTiles(task({ notes: 'x' }), board(['01CHK', '01ALM', 'f-sum', 'f-ref']), fields, 0);
    const span = Object.fromEntries(tiles.map((t) => [t.k, [t.cols, t.rows]]));
    expect(span.title).toEqual([2, 1]);
    expect(span.checklist).toEqual([2, 2]);
    expect(span.alarms).toEqual([2, 1]);
    expect(span.notes).toEqual([3, 1]);
    expect(span['field:f-sum']).toEqual([2, 1]);
    expect(span['field:f-ref']).toEqual([1, 1]);
  });

  it('decides what counts as a value', () => {
    expect(hasValue(undefined)).toBe(false);
    expect(hasValue(null)).toBe(false);
    expect(hasValue('')).toBe(false);
    expect(hasValue([])).toBe(false);
    expect(hasValue(0)).toBe(true);
    expect(hasValue(false)).toBe(true);
    expect(hasValue(['a'])).toBe(true);
  });

  it('puts the board\'s first select into the State tile, as the reference card does', () => {
    const tiles = cardTiles(task(), board(['f-ref', 'f-status', 'f-stage']), fields, 0);
    // The State tile carries the select's key (the strip's Status chip travels into it)
    expect(keys(tiles)).toEqual(['title', 'eta', 'priority', 'field:f-status', 'link', 'created', 'field:f-ref', 'field:f-stage']);
    expect(tiles.find((t) => t.kind === 'state')?.field?.id).toBe('f-status');
  });

  it('keeps a select the board does not list in its own tile when the task has a value', () => {
    const tiles = cardTiles(task({ values: { 'f-stage': 'x' } }), board(['f-status']), fields, 0);
    expect(tiles.find((t) => t.kind === 'state')?.field?.id).toBe('f-status');
    expect(keys(tiles)).toContain('field:f-stage');
  });

  it('leaves the State tile to itself when the board lists no select', () => {
    const state = cardTiles(task(), board(['f-ref']), fields, 0).find((t) => t.kind === 'state');
    expect(state?.field).toBeUndefined();
    expect(state?.k).toBe('state');
  });

  it('collapses a select with more than six options to its chosen chip and a picker', () => {
    const select = (n: number): FieldDef => ({
      ...fields.get('f-status')!,
      config: { options: Array.from({ length: n }, (_, i) => ({ id: `o${i}`, label: `O${i}`, color: 'teal' as const })) },
    });
    expect(SELECT_INLINE_MAX).toBe(6);
    expect(collapsesSelect(select(6))).toBe(false);
    expect(collapsesSelect(select(7))).toBe(true);
    expect(collapsesSelect(select(11))).toBe(true);
  });

  it('shows a long checklist\'s first five items and a line for the rest, until it is opened up', () => {
    expect(checklistShown(5, false)).toBe(5);
    // More than five: capped, as the reference card does ("+1 more")
    expect(checklistShown(6, false)).toBe(5);
    expect(checklistShown(7, false)).toBe(5);
    expect(checklistShown(12, false)).toBe(5);
    expect(checklistShown(12, true)).toBe(12);
  });
});
