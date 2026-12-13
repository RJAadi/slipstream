/**
 * A template's defaults as Settings edits them. Every change returns a whole
 * new `defaults` (a template PATCH replaces it), keeping what this screen
 * doesn't edit. Alarms are kept to the `before_eta` kind, the only one a new
 * task can take from a template (it has no fixed time to ring "at").
 */

import type { AlarmDraft, FieldDef, FieldType, Id, Priority, Template } from '@slipstream/shared';

type Defaults = Template['defaults'];
type BeforeEta = Extract<AlarmDraft, { kind: 'before_eta' }>;

/**
 * The field types a template can hold a value for. Dates and times are left
 * out: a template has no day to give them.
 */
export const TEMPLATE_VALUE_TYPES = new Set<FieldType>([
  'text',
  'longtext',
  'number',
  'select',
  'multiselect',
  'checkbox',
  'duration',
  'url',
  'rating',
]);

export function priorityOf(defaults: Defaults): Priority {
  return defaults.priority ?? 1;
}

/** A timer's length, when the template starts its tasks on a timer. */
export function timerOf(defaults: Defaults): number | null {
  return defaults.etaMode === 'timer' && defaults.timerDurationMs ? defaults.timerDurationMs : null;
}

export function withTimer(defaults: Defaults, ms: number | null): Defaults {
  const next = { ...defaults };
  if (ms && ms > 0) {
    next.etaMode = 'timer';
    next.timerDurationMs = ms;
  } else {
    delete next.etaMode;
    delete next.timerDurationMs;
  }
  return withAlarms(next, beforeEtaAlarms(next));
}

export function beforeEtaAlarms(defaults: Defaults): BeforeEta[] {
  return (defaults.alarms ?? []).filter((a): a is BeforeEta => a.kind === 'before_eta');
}

/** `alarms` as the template's alarms, `before_eta` ones only; none leaves the key out. */
export function withAlarms(defaults: Defaults, alarms: AlarmDraft[]): Defaults {
  const next = { ...defaults };
  const kept = alarms.filter((a): a is BeforeEta => a.kind === 'before_eta');
  if (kept.length) next.alarms = kept;
  else delete next.alarms;
  return next;
}

/** A field's value set (or added); `null` keeps the field listed with no value (a cleared link). */
export function withValue(defaults: Defaults, id: Id, value: unknown): Defaults {
  return withAlarms({ ...defaults, values: { ...defaults.values, [id]: value } }, beforeEtaAlarms(defaults));
}

export function withoutValue(defaults: Defaults, id: Id): Defaults {
  const values = { ...defaults.values };
  delete values[id];
  const next: Defaults = { ...defaults, values };
  if (!Object.keys(values).length) delete next.values;
  return withAlarms(next, beforeEtaAlarms(defaults));
}

/** Enabled fields the template could add a value for, in library order. */
export function valueFieldChoices(defaults: Defaults, fields: FieldDef[]): FieldDef[] {
  const held = new Set(Object.keys(defaults.values ?? {}));
  return fields
    .filter((f) => f.enabled && TEMPLATE_VALUE_TYPES.has(f.type) && !held.has(f.id))
    .sort((a, b) => a.position - b.position);
}

/** What a field starts as when it's added to a template. */
export function startValue(field: FieldDef): unknown {
  switch (field.type) {
    case 'checkbox':
      return true;
    case 'select':
      return field.config.options?.[0]?.id ?? null;
    case 'multiselect':
      return [];
    case 'rating':
      return 1;
    default:
      return null;
  }
}
