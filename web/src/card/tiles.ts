/**
 * Which tiles a task card shows, in which order, and how much of the grid each takes.
 *
 * The core tiles (Title, ETA, State, Link, Created) always show, and so does
 * Priority unless its field is disabled. Library fields show when the board lists
 * them in `cardFields`, when the task has a value for them, or when they were
 * added to this card ad hoc. Built-ins keep fixed slots so the grid reads the same
 * on every task; custom fields follow in board order, then library order.
 *
 * The first select field the board lists goes in the State tile, under the
 * task's state, as the reference card shows its status; the tile then carries
 * the select's key, so the strip's select chip travels into it. A select with more than
 * SELECT_INLINE_MAX options shows only its chosen chip, with the options in a
 * picker, and a long checklist lists its first CHECKLIST_SHOWN items, so a long
 * list never grows the card past the window.
 */

import type { Board, FieldDef, Id, Task } from '@slipstream/shared';

export type CoreKind = 'title' | 'eta' | 'priority' | 'state' | 'link' | 'created';
export type BuiltinKind = 'checklist' | 'alarms' | 'notes' | 'progress' | 'time_tracked' | 'repeat';

export type TileSpec =
  | { kind: CoreKind; k: CoreKind | `field:${string}`; cols: number; rows: number; field?: FieldDef }
  | { kind: BuiltinKind; k: BuiltinKind; cols: number; rows: number; field: FieldDef }
  | { kind: 'custom'; k: `field:${string}`; cols: number; rows: number; field: FieldDef };

/** The fixed order of the built-in and core tiles, which packs into the reference grid. */
const SLOTS: (CoreKind | BuiltinKind)[] = [
  'title',
  'eta',
  'priority',
  'checklist',
  'state',
  'link',
  'alarms',
  'notes',
  'created',
  'progress',
  'time_tracked',
  'repeat',
];

const SPAN: Partial<Record<CoreKind | BuiltinKind, [number, number]>> = {
  title: [2, 1],
  checklist: [2, 2],
  alarms: [2, 1],
  notes: [3, 1],
};

const BUILTIN_KINDS = new Set<string>(['checklist', 'alarms', 'notes', 'progress', 'time_tracked', 'repeat']);
const BUILTIN_PREFIX = 'builtin:';

/** The most options a select shows as inline chips; past it, the chosen chip and a picker. */
export const SELECT_INLINE_MAX = 6;

/** Whether a select field shows its chosen chip and a picker, rather than every option. */
export function collapsesSelect(field: FieldDef): boolean {
  return (field.config?.options?.length ?? 0) > SELECT_INLINE_MAX;
}

/** A longer checklist shows this many items and a line for the rest, as the reference card does. */
export const CHECKLIST_SHOWN = 5;

/** How many checklist items the card lists: up to CHECKLIST_SHOWN (then "+N more", as the reference card), or all once opened up. */
export function checklistShown(count: number, expanded: boolean): number {
  return expanded || count <= CHECKLIST_SHOWN ? count : CHECKLIST_SHOWN;
}

/** A stored value that should make its field show. `false` and `0` count: they were set. */
export function hasValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Resolve a field id; `builtin:<key>` also matches a built-in stored under a generated id. */
export function resolveField(id: Id, fields: ReadonlyMap<Id, FieldDef>): FieldDef | undefined {
  const direct = fields.get(id);
  if (direct || !id.startsWith(BUILTIN_PREFIX)) return direct;
  const key = id.slice(BUILTIN_PREFIX.length);
  for (const field of fields.values()) if (field.builtin && field.key === key) return field;
  return undefined;
}

/** Where a field's value lives in `task.values`: built-in Progress uses the contract key. */
export function valueKey(field: FieldDef): Id {
  return field.builtin && field.type === 'progress' ? 'builtin:progress' : field.id;
}

export function fieldValue(task: Task, field: FieldDef): unknown {
  if (field.builtin && field.type === 'progress') return task.values['builtin:progress'] ?? task.values[field.id];
  return task.values[field.id];
}

/** The tile key a field takes in the card (also the `data-k` the explode matches on). */
export function tileKey(field: FieldDef): BuiltinKind | `field:${string}` | 'priority' {
  if (field.builtin && (BUILTIN_KINDS.has(field.key) || field.key === 'priority')) {
    return field.key as BuiltinKind | 'priority';
  }
  return `field:${field.id}`;
}

function builtinHasValue(kind: BuiltinKind, task: Task, field: FieldDef, alarmCount: number): boolean {
  switch (kind) {
    case 'checklist':
      return task.checklist.length > 0;
    case 'alarms':
      return alarmCount > 0;
    case 'notes':
      return !!task.notes?.trim();
    case 'repeat':
      return !!task.repeat;
    case 'time_tracked':
      return task.timeTracked.accumulatedMs > 0 || !!task.timeTracked.runningSince;
    case 'progress':
      return typeof fieldValue(task, field) === 'number';
  }
}

/**
 * The card's tiles for a task on a board.
 * @param alarmCount how many alarm rows the task has (the Alarms tile shows when there are any)
 * @param extra field ids added to this card with "+ Field", or kept because they showed earlier
 */
export function cardTiles(
  task: Task,
  board: Pick<Board, 'cardFields'>,
  fields: ReadonlyMap<Id, FieldDef>,
  alarmCount: number,
  extra: readonly Id[] = []
): TileSpec[] {
  const listed = new Set<FieldDef>();
  for (const id of [...board.cardFields, ...extra]) {
    const f = resolveField(id, fields);
    if (f && f.enabled) listed.add(f);
  }

  const library = [...fields.values()].filter((f) => f.enabled).sort((a, b) => a.position - b.position);
  const builtinByKey = new Map(library.filter((f) => f.builtin).map((f) => [f.key, f]));
  const priorityField = [...fields.values()].find((f) => f.builtin && f.key === 'priority');

  // The board's first select rides in the State tile
  const stateSelect = [...listed].find((f) => !f.builtin && f.type === 'select');

  const tiles: TileSpec[] = [];
  for (const slot of SLOTS) {
    const [cols, rows] = SPAN[slot] ?? [1, 1];
    if (slot === 'priority') {
      if (!priorityField || priorityField.enabled) tiles.push({ kind: slot, k: slot, cols, rows, field: priorityField });
    } else if (BUILTIN_KINDS.has(slot)) {
      const kind = slot as BuiltinKind;
      const field = builtinByKey.get(kind);
      if (field && (listed.has(field) || builtinHasValue(kind, task, field, alarmCount))) {
        tiles.push({ kind, k: kind, cols, rows, field });
      }
    } else if (slot === 'state' && stateSelect) {
      // Keyed as the select, so the strip's select chip travels into it on the explode
      tiles.push({ kind: slot, k: `field:${stateSelect.id}`, cols, rows, field: stateSelect });
    } else {
      tiles.push({ kind: slot as CoreKind, k: slot as CoreKind, cols, rows });
    }
  }

  // Custom fields: board order and ad hoc additions first, then any other field with a value
  const custom: FieldDef[] = [];
  for (const f of listed) if (!f.builtin && f !== stateSelect) custom.push(f);
  for (const f of library) if (!f.builtin && !listed.has(f) && hasValue(task.values[f.id])) custom.push(f);
  for (const field of custom) {
    tiles.push({ kind: 'custom', k: `field:${field.id}`, cols: field.type === 'longtext' ? 2 : 1, rows: 1, field });
  }
  return tiles;
}
