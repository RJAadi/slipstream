import { describe, it, expect } from 'vitest';
import type { FieldConfig } from '@slipstream/shared';
import { configFor, validateFieldConfig } from '../src/settings/fieldConfig.ts';

const option = (id: string, label: string, color: 'blue' | 'green' | 'red' = 'blue') => ({ id, label, color });

describe('validateFieldConfig', () => {
  it('select needs ≥1 option with unique labels; number min ≤ max', () => {
    // Select and multi select: at least one option
    expect(validateFieldConfig('select', {})).toEqual([{ path: 'options', message: 'Add at least one option' }]);
    expect(validateFieldConfig('multiselect', { options: [] })).toEqual([{ path: 'options', message: 'Add at least one option' }]);
    expect(validateFieldConfig('select', { options: [option('a', 'Open')] })).toEqual([]);

    // Labels are unique, whatever their case and spacing; the later one is the one flagged
    expect(validateFieldConfig('select', { options: [option('a', 'Open'), option('b', ' open ', 'green')] })).toEqual([
      { path: 'options.1.label', message: 'Another option has this name' },
    ]);
    expect(validateFieldConfig('multiselect', { options: [option('a', 'Open'), option('b', 'Done'), option('c', 'Done')] })).toEqual([
      { path: 'options.2.label', message: 'Another option has this name' },
    ]);

    // Number: the lowest can't be above the highest; equal is fine, and either alone is fine
    expect(validateFieldConfig('number', { min: 10, max: 5 })).toEqual([
      { path: 'max', message: 'The highest value can’t be below the lowest' },
    ]);
    expect(validateFieldConfig('number', { min: 5, max: 5 })).toEqual([]);
    expect(validateFieldConfig('number', { min: 5 })).toEqual([]);
    expect(validateFieldConfig('number', { max: -3, unit: 'kg' })).toEqual([]);
  });

  it('an option needs a name and one of the Fluent colours', () => {
    expect(validateFieldConfig('select', { options: [option('a', '  ')] })).toEqual([
      { path: 'options.0.label', message: 'Give this option a name' },
    ]);
    const odd = { options: [{ id: 'a', label: 'Open', color: 'chartreuse' }] } as unknown as FieldConfig;
    expect(validateFieldConfig('select', odd)).toEqual([{ path: 'options.0.color', message: 'Pick a colour' }]);
  });

  it('number limits are numbers and the step is above 0; rating goes up to 1–10', () => {
    expect(validateFieldConfig('number', { min: Number.NaN })).toEqual([{ path: 'min', message: 'Enter a number' }]);
    expect(validateFieldConfig('number', { step: 0 })).toEqual([{ path: 'step', message: 'The step must be more than 0' }]);
    expect(validateFieldConfig('rating', { ratingMax: 5 })).toEqual([]);
    expect(validateFieldConfig('rating', {})).toEqual([]);
    expect(validateFieldConfig('rating', { ratingMax: 11 })).toEqual([{ path: 'ratingMax', message: 'Pick 1 to 10' }]);
    expect(validateFieldConfig('rating', { ratingMax: 2.5 })).toEqual([{ path: 'ratingMax', message: 'Pick 1 to 10' }]);
  });

  it('types without settings have nothing to check', () => {
    for (const type of ['text', 'longtext', 'checkbox', 'date', 'datetime', 'duration', 'url'] as const) {
      expect(validateFieldConfig(type, {})).toEqual([]);
    }
  });

  it('is pure: the config it checks is left as it was', () => {
    const config: FieldConfig = { options: [option('a', 'Open'), option('b', 'open')] };
    const copy = structuredClone(config);
    validateFieldConfig('select', config);
    expect(config).toEqual(copy);
  });
});

describe('configFor', () => {
  it('keeps only the settings a type uses', () => {
    const config: FieldConfig = { unit: 'kg', min: 1, max: 9, step: 1, options: [option('a', 'Open')], ratingMax: 4, placeholder: 'Type' };
    expect(configFor('number', config)).toEqual({ unit: 'kg', min: 1, max: 9, step: 1 });
    expect(configFor('select', config)).toEqual({ options: [option('a', 'Open')] });
    expect(configFor('multiselect', config)).toEqual({ options: [option('a', 'Open')] });
    expect(configFor('rating', config)).toEqual({ ratingMax: 4 });
    expect(configFor('text', config)).toEqual({ placeholder: 'Type' });
    expect(configFor('checkbox', config)).toEqual({});
  });
});
