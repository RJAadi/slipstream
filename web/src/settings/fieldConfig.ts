/**
 * A custom field's settings by type (Settings → Fields): what each type uses,
 * and the checks a field's settings must pass before they are saved.
 *
 * - Number: unit, lowest and highest value (lowest ≤ highest), step (> 0).
 * - Select and multi select: at least one option, each with a name no other
 *   option has (case and spacing aside) and a Fluent shared colour.
 * - Rating: the highest rating, 1 to 10 (5 when not set).
 * - Text, long text and URL: a placeholder.
 */

import { FLUENT_COLOR_KEYS, type FieldConfig, type FieldType } from '@slipstream/shared';

/** One problem with a field's settings: where (`options.2.label`, `max` …) and what to say there. */
export interface ConfigIssue {
  path: string;
  message: string;
}

/** The config keys each type uses; the rest of a config means nothing to it. */
const KEYS: Partial<Record<FieldType, (keyof FieldConfig)[]>> = {
  number: ['unit', 'min', 'max', 'step'],
  select: ['options'],
  multiselect: ['options'],
  rating: ['ratingMax'],
  text: ['placeholder'],
  longtext: ['placeholder'],
  url: ['placeholder'],
};

const COLOURS = new Set<string>(FLUENT_COLOR_KEYS);

/** The highest rating a rating field can have. */
export const RATING_MAX = 10;

const label = (text: string) => text.trim().toLocaleLowerCase();

/** What's wrong with `config` for a field of `type`; nothing when it can be saved. Pure. */
export function validateFieldConfig(type: FieldType, config: FieldConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  if (type === 'select' || type === 'multiselect') {
    const options = config.options ?? [];
    if (!options.length) add('options', 'Add at least one option');
    const seen = new Set<string>();
    options.forEach((o, i) => {
      const name = label(o.label);
      if (!name) add(`options.${i}.label`, 'Give this option a name');
      else if (seen.has(name)) add(`options.${i}.label`, 'Another option has this name');
      seen.add(name);
      if (!COLOURS.has(o.color)) add(`options.${i}.color`, 'Pick a colour');
    });
  }

  if (type === 'number') {
    const { min, max, step } = config;
    for (const [path, n] of [['min', min], ['max', max], ['step', step]] as const) {
      if (n !== undefined && !Number.isFinite(n)) add(path, 'Enter a number');
    }
    if (Number.isFinite(min) && Number.isFinite(max) && min! > max!) add('max', 'The highest value can’t be below the lowest');
    if (Number.isFinite(step) && step! <= 0) add('step', 'The step must be more than 0');
  }

  if (type === 'rating' && config.ratingMax !== undefined) {
    const n = config.ratingMax;
    if (!Number.isInteger(n) || n < 1 || n > RATING_MAX) add('ratingMax', 'Pick 1 to 10');
  }

  return issues;
}

/** `config` with only the settings a field of `type` uses (for a change of type, and for saving). */
export function configFor(type: FieldType, config: FieldConfig): FieldConfig {
  const out: FieldConfig = {};
  for (const key of KEYS[type] ?? []) {
    if (config[key] !== undefined) (out as Record<string, unknown>)[key] = config[key];
  }
  return out;
}
