import { describe, it, expect } from 'vitest';
import type { Template } from '@slipstream/shared';
import {
  beforeEtaAlarms,
  startValue,
  timerOf,
  valueFieldChoices,
  withAlarms,
  withoutValue,
  withTimer,
  withValue,
} from '../src/settings/templateDefaults.ts';
import { field } from './fixtures/boards.ts';

type Defaults = Template['defaults'];

const mixed: Defaults = {
  priority: 2,
  notes: 'Kept as it was',
  alarms: [
    { kind: 'before_eta', offsetMs: 900_000 },
    { kind: 'at', at: '2026-12-13T09:00:00.000Z' },
  ],
};

describe('template defaults', () => {
  it('keeps only before_eta alarms, whatever is written', () => {
    expect(beforeEtaAlarms(mixed)).toEqual([{ kind: 'before_eta', offsetMs: 900_000 }]);
    expect(withAlarms(mixed, mixed.alarms!).alarms).toEqual([{ kind: 'before_eta', offsetMs: 900_000 }]);
    expect(withValue(mixed, 'f1', 'x').alarms).toEqual([{ kind: 'before_eta', offsetMs: 900_000 }]);
    expect(withTimer(mixed, 600_000).alarms).toEqual([{ kind: 'before_eta', offsetMs: 900_000 }]);
  });

  it('leaves the alarms key out when there are none', () => {
    expect('alarms' in withAlarms(mixed, [])).toBe(false);
  });

  it('keeps what it does not edit', () => {
    const next = withValue(mixed, 'f1', 'x');
    expect(next.priority).toBe(2);
    expect(next.notes).toBe('Kept as it was');
    expect(mixed.values).toBeUndefined();
  });

  it('starts a timer, and takes it off again', () => {
    const on = withTimer({}, 600_000);
    expect(on).toEqual({ etaMode: 'timer', timerDurationMs: 600_000 });
    expect(timerOf(on)).toBe(600_000);
    expect(withTimer(on, null)).toEqual({});
    expect(timerOf({ etaMode: 'eta', timerDurationMs: 600_000 })).toBeNull();
  });

  it('sets and removes field values; a cleared link stays as null', () => {
    const one = withValue({}, 'f-url', null);
    expect(one.values).toEqual({ 'f-url': null });
    const two = withValue(one, 'f-n', 3);
    expect(withoutValue(two, 'f-url').values).toEqual({ 'f-n': 3 });
    expect('values' in withoutValue(one, 'f-url')).toBe(false);
  });

  it('offers enabled fields of value types the template does not hold yet', () => {
    const status = { ...field('f-status', 'select', [['o1', 'Open']]), position: 2 };
    const cost = { ...field('f-cost', 'number'), position: 1 };
    const due = field('f-due', 'date');
    const off = { ...field('f-off', 'text'), enabled: false };
    const offered = valueFieldChoices({ values: { 'f-cost': 4 } }, [status, cost, due, off]);
    expect(offered.map((f) => f.id)).toEqual(['f-status']);
    expect(valueFieldChoices({}, [status, cost]).map((f) => f.id)).toEqual(['f-cost', 'f-status']);
  });

  it('starts a new value as its type expects', () => {
    expect(startValue(field('f-s', 'select', [['o1', 'Open']]))).toBe('o1');
    expect(startValue(field('f-m', 'multiselect', [['o1', 'Open']]))).toEqual([]);
    expect(startValue(field('f-c', 'checkbox'))).toBe(true);
    expect(startValue(field('f-u', 'url'))).toBeNull();
  });
});
