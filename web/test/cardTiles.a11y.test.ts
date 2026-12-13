/**
 * Finding 9: every tile of the open card is a region named by its label
 * ("Title", "ETA", "Checklist"…), without what sits at the label's right
 * (a count, a state word, a pencil). A checkbox field is named after the
 * field, with Yes or No as the text it shows.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { BUILTIN_FIELDS, DEFAULT_SETTINGS, type Board, type FieldDef, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { tasks: { patch: vi.fn(), addAlarm: vi.fn(), get: vi.fn() }, alarms: { delete: vi.fn() } } };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import StripAndCard from './fixtures/StripAndCard.svelte';
import { field } from './fixtures/boards.ts';

const tasksApi = api.tasks as unknown as Record<string, ReturnType<typeof vi.fn>>;

// jsdom has no Web Animations, ResizeObserver, matchMedia or CSS.escape
beforeAll(() => {
  globalThis.CSS ??= { escape: (s: string) => s.replace(/["\\]/g, '\\$&') } as typeof CSS;
  Element.prototype.animate = vi.fn(
    () =>
      ({
        finished: Promise.resolve(),
        cancel() {},
        finish() {},
        reverse() {},
        playState: 'finished',
        currentTime: 0,
        effect: { getComputedTiming: () => ({ progress: 1 }), getTiming: () => ({}) },
      }) as unknown as Animation
  );
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

const NOW = Date.now();
const named = (f: FieldDef, label: string): FieldDef => ({ ...f, label });
const FIELDS: FieldDef[] = [
  ...BUILTIN_FIELDS.map((f) => ({ ...f, owner: 'test', createdAt: '', updatedAt: '', version: 1 })),
  named(field('kind', 'select', [['k1', 'Draft'], ['k2', 'Booked'], ['k3', 'Waiting'], ['k4', 'Done'], ['k5', 'Phone'], ['k6', 'Post'], ['k7', 'Market']]), 'Status'),
  named(field('tags', 'multiselect', [['t1', 'Red'], ['t2', 'Blue']]), 'Tags'),
  named(field('due', 'date'), 'Due'),
  named(field('ref', 'url'), 'Ref'),
  named(field('memo', 'text'), 'Memo'),
  named(field('paid', 'checkbox'), 'Paid'),
];

const board = {
  id: 'b1', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
  placement: 'main', sortMode: 'blend', faceFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
  notifyAtEta: null,
  cardFields: ['builtin:checklist', 'builtin:alarms', 'builtin:notes', 'builtin:repeat', 'kind', 'tags', 'due', 'ref', 'memo', 'paid'],
} as Board;

function task(over: Partial<Task> = {}): Task {
  return {
    id: 'a', boardId: 'b1', title: 'Call the dentist', sectorId: null, link: null, notes: null,
    eta: new Date(NOW + 3_600_000).toISOString(), etaMode: 'eta', timerDurationMs: null, dueSoonWindowMs: null,
    notifyAtEta: null, priority: 1, status: 'todo', pinned: false, holdUntil: null, manualRank: 'a0', ackLevel: 0,
    ackAt: null, landedAt: null, archivedAt: null, trashedAt: null, values: {}, repeat: null, repeatParentId: null,
    checklist: [{ id: 'c1', text: 'Find the number', done: false }],
    timeTracked: { runningSince: null, accumulatedMs: 0 },
    owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1, ...over,
  };
}

async function settle() {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

async function setup(over: Partial<Task> = {}) {
  const state = new AppState({
    serverTime: new Date(NOW).toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [],
    fields: FIELDS, tasks: [task(over)], alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS),
    notifications: [], auth: { required: false, exposedWithoutPasscode: false },
  });
  tasksApi.patch.mockImplementation(async (id: string, body: Record<string, unknown>) => ({
    ...state.tasksById.get(id)!,
    ...body,
    version: (body.version as number) + 1,
  }));
  tasksApi.addAlarm.mockImplementation(async (taskId: string, draft: Record<string, unknown>) => ({
    id: 'al1', taskId, firedAt: null, acknowledgedAt: null, repeatEveryMs: null, offsetMs: null, at: null,
    owner: 'test', createdAt: '', updatedAt: '', version: 1, ...draft,
  }));
  const time = new TimeStore(0);
  render(StripAndCard, { props: { state, time } });
  await settle();
  return { state, time };
}

describe('the open card’s tiles', () => {
  it('are each a region named by the tile’s label', async () => {
    const { time } = await setup({ link: 'https://example.com/booking', values: { paid: true } });
    const card = document.querySelector<HTMLElement>('.xo')!;
    const tiles = Array.from(card.querySelectorAll<HTMLElement>('section.tile'));
    expect(tiles.length).toBeGreaterThan(8);
    const names = within(card).getAllByRole('region').map((r) => r.getAttribute('aria-labelledby') && document.getElementById(r.getAttribute('aria-labelledby')!)!.textContent!.trim());
    expect(within(card).getAllByRole('region')).toHaveLength(tiles.length);
    for (const name of ['Title', 'Checklist', 'Alarms', 'Notes', 'Repeat', 'Link', 'State', 'Tags', 'Due', 'Ref', 'Memo', 'Paid']) {
      expect(within(card).getByRole('region', { name }), name).toBeTruthy();
    }
    // Nothing from the label row's right-hand side is in a name ("1 of 1", "Edit link")
    expect(names.some((n) => /of \d|Edit/.test(n ?? ''))).toBe(false);
    time.stop();
  });

  it('name a checkbox field after the field, with its Yes or No kept as text', async () => {
    const { time } = await setup({ values: { paid: true } });
    const box = screen.getByRole('checkbox', { name: 'Paid' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(box.textContent).toContain('Yes');
    time.stop();
  });

  it('tell a screen reader how to move a checklist item (finding 41)', async () => {
    const { time } = await setup({
      checklist: [
        { id: 'c1', text: 'Find the number', done: false },
        { id: 'c2', text: 'Call before noon', done: false },
      ],
    });
    const items = [1, 2].map((i) => screen.getByRole('textbox', { name: `Item ${i} of 2` }));
    for (const item of items) {
      const hint = document.getElementById(item.getAttribute('aria-describedby') ?? '');
      expect(hint?.textContent).toBe('Drag the handle, or press Alt with the up or down arrow, to move an item.');
    }
    time.stop();
  });
});
