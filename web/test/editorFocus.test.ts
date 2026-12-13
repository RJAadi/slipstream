/**
 * Finding 2: every card editor's close path (save, cancel, Escape, Done)
 * puts focus back on the control that opened it, never on <body> inside the
 * card. Popovers return to their anchor (or the button that opened them);
 * inline editors return to their tile's opener, or the control that took its
 * place (the pencil once a link or notes are set); fields edited in place keep
 * focus, and a second Escape there closes the card.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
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
];

const board = {
  id: 'b1', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
  placement: 'main', sortMode: 'blend', faceFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
  notifyAtEta: null,
  cardFields: ['builtin:checklist', 'builtin:alarms', 'builtin:notes', 'builtin:repeat', 'kind', 'tags', 'due', 'ref', 'memo'],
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

const tile = (area: string) => document.querySelector<HTMLElement>(`.xo .tile.t-${area}`)!;
const cardOpen = () => !!document.querySelector('.xo');

/** Press a button the way a pointer does: it takes focus, then the click. */
async function press(el: HTMLElement) {
  el.focus();
  await fireEvent.click(el);
  await settle();
}

async function key(el: Element, k: string, init: KeyboardEventInit = {}) {
  await fireEvent.keyDown(el, { key: k, ...init });
  await settle();
}

const popover = (label: string) => screen.getByRole('dialog', { name: label });

describe('focus when a card editor closes', () => {
  it('ETA picker: Cancel, Done, Clear and Escape go back to the ETA button', async () => {
    const { time } = await setup();
    const eta = within(tile('eta')).getByRole('button', { name: /Change ETA$/ });
    for (const close of ['Cancel', 'Done', 'Clear']) {
      await press(eta);
      await press(within(popover('ETA')).getByRole('button', { name: close }));
      expect(document.activeElement, close).toBe(eta);
    }
    await press(eta);
    await key(popover('ETA'), 'Escape');
    expect(document.activeElement).toBe(eta);
    expect(cardOpen()).toBe(true);
    time.stop();
  });

  it('alarm popover: Cancel and picking a lead go back to the Alarm button', async () => {
    const { time } = await setup();
    const add = within(tile('alm')).getByRole('button', { name: 'Alarm' });
    await press(add);
    await press(within(popover('Add an alarm')).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(add);
    await press(add);
    await press(within(popover('Add an alarm')).getByRole('button', { name: '15 min before' }));
    expect(document.activeElement).toBe(add);
    time.stop();
  });

  it('repeat popover: Cancel goes back to the button that opened it, Done to the repeat button', async () => {
    const { time } = await setup();
    const plus = within(tile('rep')).getByRole('button', { name: 'Repeat' });
    await press(plus);
    await press(within(popover('Repeat')).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(plus);
    await press(plus);
    await press(within(popover('Repeat')).getByRole('button', { name: 'Done' }));
    // The rule is set, so the + Repeat button has gone: the repeat button that names the rule has focus
    expect(document.activeElement).toBe(within(tile('rep')).getByRole('button', { name: /Change repeat$/ }));
    time.stop();
  });

  it('tags popover: Done goes back to the tags button', async () => {
    const { time } = await setup();
    const tags = () => within(document.querySelector('.xo')!).getByRole('button', { name: /^Tags: .*Change$/ });
    const opener = tags();
    await press(opener);
    await press(within(popover('Tags')).getByRole('button', { name: 'Red' }));
    await press(within(popover('Tags')).getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(tags());
    time.stop();
  });

  it('date field popover: Cancel and Done go back to the field’s button', async () => {
    const { time } = await setup();
    const due = () => within(document.querySelector('.xo')!).getByRole('button', { name: /^Due: .*Change$/ });
    await press(due());
    await press(within(popover('Due')).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(due());
    await press(due());
    await press(within(popover('Due')).getByRole('button', { name: 'Clear' }));
    expect(document.activeElement).toBe(due());
    time.stop();
  });

  it('status picker: a pick, Close and Escape go back to the status chip', async () => {
    const { time } = await setup();
    const chip = () => within(tile('sel')).getByRole('button', { name: /^Status: .*Change$/ });
    await press(chip());
    await press(within(popover('Status')).getByRole('radio', { name: 'Booked' }));
    expect(document.activeElement).toBe(chip());
    await press(chip());
    await press(within(popover('Status')).getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(chip());
    await press(chip());
    await key(popover('Status'), 'Escape');
    expect(document.activeElement).toBe(chip());
    time.stop();
  });

  it('link: Escape goes back to Add link; Enter saves and focus is on the pencil that edits it', async () => {
    const { time } = await setup();
    await press(within(tile('link')).getByRole('button', { name: 'Add link' }));
    await key(within(tile('link')).getByRole('textbox', { name: 'Link' }), 'Escape');
    expect(document.activeElement).toBe(within(tile('link')).getByRole('button', { name: 'Add link' }));

    await press(within(tile('link')).getByRole('button', { name: 'Add link' }));
    const input = within(tile('link')).getByRole('textbox', { name: 'Link' }) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'https://example.com/booking' } });
    await key(input, 'Enter');
    expect(document.activeElement).toBe(within(tile('link')).getByRole('button', { name: 'Edit link' }));

    // From the pencil, Escape and Enter come back to it
    const pencil = within(tile('link')).getByRole('button', { name: 'Edit link' });
    await press(pencil);
    await key(within(tile('link')).getByRole('textbox', { name: 'Link' }), 'Escape');
    expect(document.activeElement).toBe(pencil);
    await press(pencil);
    await key(within(tile('link')).getByRole('textbox', { name: 'Link' }), 'Enter');
    expect(document.activeElement).toBe(pencil);
    time.stop();
  });

  it('url field: Escape goes back to Add link; Enter saves and focus is on its pencil', async () => {
    const { time } = await setup();
    const ref = () => Array.from(document.querySelectorAll<HTMLElement>('.xo .tile.t-cust')).find((t) => t.textContent!.includes('Ref'))!;
    await press(within(ref()).getByRole('button', { name: 'Add link' }));
    await key(within(ref()).getByRole('textbox', { name: 'Ref' }), 'Escape');
    expect(document.activeElement).toBe(within(ref()).getByRole('button', { name: 'Add link' }));

    await press(within(ref()).getByRole('button', { name: 'Add link' }));
    const input = within(ref()).getByRole('textbox', { name: 'Ref' });
    await fireEvent.input(input, { target: { value: 'https://example.com/CHG-1' } });
    await key(input, 'Enter');
    expect(document.activeElement).toBe(within(ref()).getByRole('button', { name: 'Edit Ref' }));
    time.stop();
  });

  it('notes: Escape goes back to the empty notes button; Ctrl+Enter saves and focus is on the pencil', async () => {
    const { time } = await setup();
    const empty = () => within(tile('rmk')).getByRole('button', { name: /^No notes/ });
    await press(empty());
    await key(within(tile('rmk')).getByRole('textbox', { name: 'Notes (markdown)' }), 'Escape');
    expect(document.activeElement).toBe(empty());

    await press(empty());
    const area = within(tile('rmk')).getByRole('textbox', { name: 'Notes (markdown)' });
    await fireEvent.input(area, { target: { value: 'Ask about **Tuesday**' } });
    await key(area, 'Enter', { ctrlKey: true });
    const pencil = within(tile('rmk')).getByRole('button', { name: 'Edit notes' });
    expect(document.activeElement).toBe(pencil);

    await press(pencil);
    await key(within(tile('rmk')).getByRole('textbox', { name: 'Notes (markdown)' }), 'Escape');
    expect(document.activeElement).toBe(within(tile('rmk')).getByRole('button', { name: 'Edit notes' }));
    time.stop();
  });

  it('checklist "Add item": Escape goes back to Add item', async () => {
    const { time } = await setup();
    await press(within(tile('chk')).getByRole('button', { name: 'Add item' }));
    await key(within(tile('chk')).getByRole('textbox', { name: 'New checklist item' }), 'Escape');
    expect(document.activeElement).toBe(within(tile('chk')).getByRole('button', { name: 'Add item' }));
    time.stop();
  });

  it('title, edited in place: Enter and Escape keep focus on it; Escape with nothing to undo closes the card', async () => {
    const { state, time } = await setup();
    const title = within(tile('call')).getByRole('textbox', { name: 'Title' });
    title.focus();
    await fireEvent.input(title, { target: { value: 'Call the dentist back' } });
    await key(title, 'Enter');
    expect(document.activeElement).toBe(title);
    expect(state.tasksById.get('a')!.title).toBe('Call the dentist back');

    await fireEvent.input(title, { target: { value: 'Something else' } });
    await key(title, 'Escape');
    expect(document.activeElement).toBe(title);
    expect((title as HTMLTextAreaElement).value).toBe('Call the dentist back');
    expect(cardOpen()).toBe(true);

    // Nothing left to put back: Escape is the card's again
    await key(title, 'Escape');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect(cardOpen()).toBe(false);
    time.stop();
  });

  it('checklist item, edited in place: Enter and Escape keep focus on it', async () => {
    const { state, time } = await setup();
    const item = within(tile('chk')).getByRole('textbox', { name: 'Item 1 of 1' }) as HTMLInputElement;
    item.focus();
    item.value = 'Find the new number';
    await key(item, 'Enter');
    expect(document.activeElement).toBe(item);
    expect(state.tasksById.get('a')!.checklist[0].text).toBe('Find the new number');

    item.value = 'Typo';
    await key(item, 'Escape');
    expect(document.activeElement).toBe(item);
    expect(item.value).toBe('Find the new number');
    expect(cardOpen()).toBe(true);
    time.stop();
  });

  it('text field, edited in place: Enter and Escape keep focus on it', async () => {
    const { state, time } = await setup();
    const memo = screen.getByRole('textbox', { name: 'Memo' }) as HTMLInputElement;
    memo.focus();
    await fireEvent.focus(memo);
    await fireEvent.input(memo, { target: { value: 'Ask for Dr Vos' } });
    await key(memo, 'Enter');
    expect(document.activeElement).toBe(memo);
    expect(state.tasksById.get('a')!.values.memo).toBe('Ask for Dr Vos');

    await fireEvent.input(memo, { target: { value: 'Typo' } });
    await key(memo, 'Escape');
    expect(document.activeElement).toBe(memo);
    expect(memo.value).toBe('Ask for Dr Vos');
    expect(cardOpen()).toBe(true);
    time.stop();
  });
});
