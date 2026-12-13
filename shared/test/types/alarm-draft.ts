/**
 * Compiled by schemas.types.test.ts: it must type-check without errors.
 * Each alarm kind keeps its own fields in a draft.
 */

import type { AlarmDraft, Template } from '../../src/index.ts';

export const beforeEta: AlarmDraft = { kind: 'before_eta', offsetMs: 15 * 60_000 };
export const atTime: AlarmDraft = { kind: 'at', at: '2026-12-14T09:00:00.000Z', repeatEveryMs: null };

export function when(draft: AlarmDraft): number | string {
  return draft.kind === 'before_eta' ? draft.offsetMs : draft.at;
}

export const defaults: Template['defaults'] = { alarms: [beforeEta, atTime, { kind: 'before_eta', offsetMs: 0 }] };

// @ts-expect-error a draft has no task yet
export const withTask: AlarmDraft = { kind: 'at', at: '2026-12-14T09:00:00.000Z', taskId: 't1' };

// @ts-expect-error an at-time alarm needs its time
export const atWithoutTime: AlarmDraft = { kind: 'at' };
