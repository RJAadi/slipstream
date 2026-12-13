import { describe, it, expect } from 'vitest';
import type { FieldDef, Task } from '@slipstream/shared';
import { BUILTIN_FIELDS, FLUENT_COLOR_KEYS } from '@slipstream/shared';
import { chipSegment, faceChips, repeatLabel, repeatPhrase, LINK_FACE_ID } from '../src/board/face.ts';
import { FLUENT_PRIMARY } from '../src/theme/fluent.ts';

const meta = { owner: 'local', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1 };
const builtins: FieldDef[] = BUILTIN_FIELDS.map((f) => ({ ...meta, ...f }));
const status: FieldDef = {
  ...meta,
  id: 'f-status',
  key: 'status',
  label: 'Status',
  type: 'select',
  config: {
    options: [
      { id: 'o-booked', label: 'Booked', color: 'teal' },
      { id: 'o-waiting', label: 'Waiting', color: 'lavender' },
    ],
  },
  builtin: false,
  enabled: true,
  position: 7,
};
const fields = new Map([...builtins, status].map((f) => [f.id, f]));

function task(over: Partial<Task>): Task {
  return {
    ...meta,
    id: 't',
    boardId: 'b',
    title: 'T',
    sectorId: null,
    link: null,
    notes: null,
    eta: null,
    etaMode: 'eta',
    timerDurationMs: null,
    dueSoonWindowMs: null,
    notifyAtEta: null,
    priority: 1,
    status: 'todo',
    pinned: false,
    holdUntil: null,
    manualRank: 'a0',
    ackLevel: 0,
    ackAt: null,
    landedAt: null,
    archivedAt: null,
    trashedAt: null,
    values: {},
    checklist: [],
    repeat: null,
    repeatParentId: null,
    timeTracked: { runningSince: null, accumulatedMs: 0 },
    ...over,
  };
}

const rich = task({
  status: 'in_progress',
  link: 'https://tickets.example.com/CHG-4471',
  checklist: [
    { id: '1', text: 'a', done: true },
    { id: '2', text: 'b', done: false },
    { id: '3', text: 'c', done: false },
  ],
  values: { 'f-status': 'o-waiting', 'builtin:progress': 45 },
});

describe('faceChips', () => {
  it('renders no field chips when the board has no face fields', () => {
    expect(faceChips(task({ checklist: rich.checklist, link: rich.link }), [], fields)).toEqual([]);
  });

  it('builds the chips in face order, after the state chip', () => {
    const chips = faceChips(rich, ['builtin:checklist', 'f-status', LINK_FACE_ID], fields);
    expect(chips.map((c) => c.kind)).toEqual(['state', 'checklist', 'select', 'link']);
    expect(chips[0]).toMatchObject({ label: 'In progress', icon: 'play_circle' });
    expect(chips[1]).toMatchObject({ label: '1/3', done: 1, total: 3 });
    expect(chips[2]).toMatchObject({ label: 'Waiting', color: 'lavender' });
    expect(chips[3]).toMatchObject({ href: 'https://tickets.example.com/CHG-4471', host: 'tickets.example.com' });
  });

  it('shows a progress chip with a rounded, clamped percentage', () => {
    const chips = faceChips(task({ values: { 'builtin:progress': 45.4 } }), ['builtin:progress'], fields);
    expect(chips).toEqual([{ key: 'builtin:progress', kind: 'progress', value: 45, label: '45%' }]);
    expect(faceChips(task({ values: { 'builtin:progress': 140 } }), ['builtin:progress'], fields)[0]).toMatchObject({
      value: 100,
    });
  });

  it('skips fields the task has no value for, unknown ids and disabled fields', () => {
    const disabled = new Map(fields);
    disabled.set('builtin:checklist', { ...fields.get('builtin:checklist')!, enabled: false });
    const t = task({ checklist: rich.checklist });
    expect(faceChips(task({}), ['builtin:checklist', 'f-status', 'builtin:progress', LINK_FACE_ID], fields)).toEqual([]);
    expect(faceChips(t, ['nope', 'builtin:checklist'], disabled)).toEqual([]);
  });

  it('considers at most three face fields', () => {
    const chips = faceChips(rich, ['builtin:checklist', 'f-status', 'builtin:progress', LINK_FACE_ID], fields);
    expect(chips.map((c) => c.kind)).toEqual(['state', 'checklist', 'select', 'progress']);
  });

  it('shows the repeat rule in the state slot unless the board places it', () => {
    const weekly = task({ repeat: { freq: 'week', interval: 1, anchor: 'eta' }, checklist: rich.checklist });
    expect(faceChips(weekly, ['builtin:checklist'], fields).map((c) => c.label)).toEqual(['Weekly', '1/3']);
    expect(faceChips(weekly, ['builtin:checklist', 'builtin:repeat'], fields).map((c) => c.label)).toEqual([
      '1/3',
      'Weekly',
    ]);
  });

  it('finds built-in fields whether they carry their fixed id or a generated one', () => {
    // The library may store built-ins under generated ids; Progress values still
    // live under the contract key values['builtin:progress'].
    const generated = new Map(
      builtins.map((f) => [`01J${f.key.toUpperCase()}`, { ...f, id: `01J${f.key.toUpperCase()}` }])
    );
    const t = task({ checklist: rich.checklist, values: { 'builtin:progress': 20 } });
    expect(faceChips(t, ['01JPROGRESS', '01JCHECKLIST'], generated).map((c) => c.label)).toEqual(['20%', '1/3']);
    expect(faceChips(t, ['builtin:progress', 'builtin:checklist'], generated).map((c) => c.label)).toEqual([
      '20%',
      '1/3',
    ]);
  });

  it('gives a landed task no state chip but keeps its fields', () => {
    const landed = task({ ...rich, status: 'landed', landedAt: '2026-12-13T12:00:00Z' });
    expect(faceChips(landed, ['builtin:checklist'], fields).map((c) => c.kind)).toEqual(['checklist']);
  });
});

describe('repeatLabel', () => {
  it('names simple rules in plain words', () => {
    expect(repeatLabel({ freq: 'day', interval: 1, anchor: 'eta' })).toBe('Daily');
    expect(repeatLabel({ freq: 'week', interval: 1, anchor: 'eta' })).toBe('Weekly');
    expect(repeatLabel({ freq: 'month', interval: 1, anchor: 'landed' })).toBe('Monthly');
  });

  it('spells out intervals and weekdays', () => {
    expect(repeatLabel({ freq: 'day', interval: 3, anchor: 'eta' })).toBe('Every 3 days');
    expect(repeatLabel({ freq: 'week', interval: 2, anchor: 'eta' })).toBe('Every 2 weeks');
    expect(repeatLabel({ freq: 'week', interval: 1, weekdays: [1, 2, 3, 4, 5], anchor: 'eta' })).toBe('Weekdays');
    expect(repeatLabel({ freq: 'week', interval: 1, weekdays: [4, 1], anchor: 'eta' })).toBe('Mon, Thu');
  });

  it('names the days of a rule that skips weeks', () => {
    expect(repeatLabel({ freq: 'week', interval: 2, weekdays: [1], anchor: 'eta' })).toBe('Every 2 weeks on Mon');
    expect(repeatLabel({ freq: 'week', interval: 3, weekdays: [0, 4, 1], anchor: 'eta' })).toBe('Every 3 weeks on Mon, Thu, Sun');
    expect(repeatLabel({ freq: 'week', interval: 2, weekdays: [5, 4, 3, 2, 1], anchor: 'eta' })).toBe('Every 2 weeks on weekdays');
  });

  it('reads inside a sentence with the day names kept', () => {
    expect(repeatPhrase({ freq: 'week', interval: 1, anchor: 'eta' })).toBe('weekly');
    expect(repeatPhrase({ freq: 'week', interval: 1, weekdays: [1, 2, 3, 4, 5], anchor: 'eta' })).toBe('weekdays');
    expect(repeatPhrase({ freq: 'week', interval: 1, weekdays: [4, 1], anchor: 'eta' })).toBe('Mon, Thu');
    expect(repeatPhrase({ freq: 'week', interval: 2, weekdays: [1], anchor: 'eta' })).toBe('every 2 weeks on Mon');
  });
});

describe('FLUENT_PRIMARY', () => {
  it('has a colour for every Fluent shared colour key', () => {
    for (const key of FLUENT_COLOR_KEYS) expect(FLUENT_PRIMARY[key]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('chipSegment', () => {
  it('names the card tile each chip travels to', () => {
    const chips = faceChips(rich, ['f-status', 'builtin:progress', LINK_FACE_ID], fields);
    // In progress travels to Time tracked only while the timer runs (rich's isn't running)
    expect(chips.map(chipSegment)).toEqual([null, 'field:f-status', 'progress', 'link']);
    expect(faceChips(rich, ['builtin:checklist'], fields).map(chipSegment)).toEqual([null, 'checklist']);
  });
});
