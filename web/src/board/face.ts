/**
 * The chips a strip shows under its title: a state chip, then the board's face fields.
 */

import type { FieldDef, FluentColorKey, Id, RepeatRule, Task } from '@slipstream/shared';

/**
 * Face-field id for the task's own Link. Link is a core task field rather than a
 * library field, so it has no FieldDef; boards list it in `faceFields` by this id.
 */
export const LINK_FACE_ID = 'builtin:link';

const REPEAT_FIELD_ID = 'builtin:repeat';

/** The spec caps a board's face fields at three. */
export const MAX_FACE_FIELDS = 3;

export type FaceChip =
  | { key: string; kind: 'state'; label: 'In progress'; icon: 'play_circle'; running: boolean }
  | { key: string; kind: 'repeat'; label: string; icon: 'repeat' }
  | { key: string; kind: 'checklist'; label: string; done: number; total: number }
  | { key: string; kind: 'progress'; label: string; value: number }
  | { key: string; kind: 'select'; label: string; color: FluentColorKey; field: Id }
  | { key: string; kind: 'link'; label: 'Link'; href: string; host: string };

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const UNIT = { day: 'day', week: 'week', month: 'month' } as const;
const SIMPLE = { day: 'Daily', week: 'Weekly', month: 'Monthly' } as const;

/**
 * A repeat rule in plain words: "Weekly", "Every 3 days", "Weekdays", "Mon, Thu",
 * "Every 2 weeks on Mon".
 */
export function repeatLabel(rule: RepeatRule): string {
  const days = rule.freq === 'week' && rule.weekdays?.length ? [...new Set(rule.weekdays)].sort() : null;
  const every = `Every ${rule.interval} ${UNIT[rule.freq]}s`;
  if (days) {
    const weekdays = days.join() === '1,2,3,4,5';
    // Monday-first, the way people read a week
    const named = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAYS[d]).join(', ');
    if (rule.interval === 1) return weekdays ? 'Weekdays' : named;
    return `${every} on ${weekdays ? 'weekdays' : named}`;
  }
  return rule.interval === 1 ? SIMPLE[rule.freq] : every;
}

/** The repeat label inside a sentence ("Repeats every 2 weeks on Mon"): lower case, but day names kept. */
export function repeatPhrase(rule: RepeatRule): string {
  const label = repeatLabel(rule);
  return WEEKDAYS.some((day) => label.startsWith(day)) ? label : label[0].toLowerCase() + label.slice(1);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

const BUILTIN_PREFIX = 'builtin:';

/**
 * The field a face id names. Built-ins have fixed `builtin:<key>` ids in the shared
 * contract, but a library may store them under generated ids, so a `builtin:` id
 * also matches the built-in with that key.
 */
export function resolveField(id: Id, fields: ReadonlyMap<Id, FieldDef>): FieldDef | undefined {
  const direct = fields.get(id);
  if (direct || !id.startsWith(BUILTIN_PREFIX)) return direct;
  const key = id.slice(BUILTIN_PREFIX.length);
  for (const field of fields.values()) if (field.builtin && field.key === key) return field;
  return undefined;
}

/** The field types a strip can show as a chip (with Link, which is no library field). */
const CHIP_TYPES = new Set<FieldDef['type']>(['checklist', 'progress', 'repeat', 'select', 'multiselect']);

/** Whether a board can show this field on its strips: Link, or an enabled field of a type that makes a chip. */
export function canShowOnStrip(id: Id, fields: ReadonlyMap<Id, FieldDef>): boolean {
  if (id === LINK_FACE_ID) return true;
  const field = resolveField(id, fields);
  return !!field && field.enabled && CHIP_TYPES.has(field.type);
}

/** Built-in Progress keeps its value under the contract key; other fields under their id. */
function valueOf(task: Task, field: FieldDef): unknown {
  if (field.builtin && field.type === 'progress') return task.values['builtin:progress'] ?? task.values[field.id];
  return task.values[field.id];
}

function chipFor(task: Task, id: Id, fields: ReadonlyMap<Id, FieldDef>): FaceChip[] {
  if (id === LINK_FACE_ID) {
    return task.link ? [{ key: id, kind: 'link', label: 'Link', href: task.link, host: hostOf(task.link) }] : [];
  }

  const field = resolveField(id, fields);
  if (!field || !field.enabled) return [];

  switch (field.type) {
    case 'checklist': {
      const total = task.checklist.length;
      if (!total) return [];
      const done = task.checklist.filter((item) => item.done).length;
      return [{ key: id, kind: 'checklist', label: `${done}/${total}`, done, total }];
    }
    case 'progress': {
      const raw = valueOf(task, field);
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return [];
      const value = Math.round(Math.min(100, Math.max(0, raw)));
      return [{ key: id, kind: 'progress', label: `${value}%`, value }];
    }
    case 'repeat':
      return task.repeat ? [{ key: id, kind: 'repeat', label: repeatLabel(task.repeat), icon: 'repeat' }] : [];
    case 'select':
    case 'multiselect': {
      const raw = valueOf(task, field);
      const chosen = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
      const options = field.config.options ?? [];
      return chosen.flatMap((value) => {
        const option = options.find((o) => o.id === value);
        return option
          ? [{ key: `${id}:${option.id}`, kind: 'select' as const, label: option.label, color: option.color, field: field.id }]
          : [];
      });
    }
    default:
      return [];
  }
}

/**
 * The card tile a chip stands for: when the strip opens into its card, the chip
 * travels to that tile (see card/explode.ts). A select chip goes to its field's
 * tile (the State tile, for the select it holds); In progress goes to Time
 * tracked while the timer runs, and otherwise has no tile to travel to (null),
 * as on the reference.
 */
export function chipSegment(chip: FaceChip): string | null {
  if (chip.kind === 'select') return `field:${chip.field}`;
  if (chip.kind === 'state') return chip.running ? 'time_tracked' : null;
  return chip.kind;
}

/**
 * Chips for a strip, in order: the state chip (In progress; otherwise the repeat rule
 * when the board doesn't place Repeat itself), then up to three face fields. Fields
 * the task has no value for, unknown ids and disabled fields produce nothing.
 */
export function faceChips(task: Task, faceFields: readonly Id[], fields: ReadonlyMap<Id, FieldDef>): FaceChip[] {
  const face = [...new Set(faceFields)].slice(0, MAX_FACE_FIELDS);
  const chips: FaceChip[] = [];
  const landed = !!task.landedAt || task.status === 'landed';
  const repeatField = resolveField(REPEAT_FIELD_ID, fields);
  const placesRepeat = !!repeatField && face.some((id) => resolveField(id, fields) === repeatField);

  if (!landed) {
    if (task.status === 'in_progress') {
      chips.push({ key: 'state', kind: 'state', label: 'In progress', icon: 'play_circle', running: !!task.timeTracked?.runningSince });
    } else if (task.repeat && !placesRepeat && repeatField?.enabled !== false) {
      chips.push({ key: 'state', kind: 'repeat', label: repeatLabel(task.repeat), icon: 'repeat' });
    }
  }

  for (const id of face) chips.push(...chipFor(task, id, fields));
  return chips;
}
