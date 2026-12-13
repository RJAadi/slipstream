import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Sector, type Template } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { tasks: { create: vi.fn(), addAlarm: vi.fn(), trash: vi.fn() } } };
});

import { api, ApiError } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import { cardRequests } from '../src/card/open.svelte.ts';
import { confirms } from '../src/ui/confirm.svelte.ts';
import { quickDraft, etaLabel, timerLabel } from '../src/quickadd/draft.ts';
import QuickAdd from '../src/quickadd/QuickAdd.svelte';
import quickAddSource from '../src/quickadd/QuickAdd.svelte?raw';
import { NOW, at, boardsBootstrap, task } from './fixtures/boards.ts';

const tasksApi = api.tasks as unknown as Record<string, ReturnType<typeof vi.fn>>;

// jsdom has no Web Animations, ResizeObserver or matchMedia
beforeAll(() => {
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

beforeEach(() => {
  tasksApi.create.mockImplementation(async (body) => ({ ...task('new1'), ...body, id: 'new1', version: 1 }));
  tasksApi.addAlarm.mockImplementation(async (taskId, draft) => ({ id: `al-${taskId}`, taskId, ...draft }));
  tasksApi.trash.mockImplementation(async (id) => ({ ...task(id), id, trashedAt: new Date(NOW).toISOString(), version: 2 }));
});

afterEach(() => {
  vi.clearAllMocks();
  cardRequests.create = null;
  confirms.current?.answer(false);
  document.body.innerHTML = '';
});

const UTC = { tz: 'UTC', hour12: false };

function sector(id: string, name: string): Sector {
  return { id, name, color: 'teal', icon: null, position: 0, owner: 'test', createdAt: '', updatedAt: '', version: 1 };
}

function template(over: Partial<Template> = {}): Template {
  return {
    id: 't1', owner: 'test', createdAt: '', updatedAt: '', version: 1, position: 0, name: 'Pay an invoice',
    boardId: 'home', titlePattern: null,
    defaults: {
      priority: 3,
      sectorId: 'fin',
      etaMode: 'timer',
      timerDurationMs: 45 * 60_000,
      checklist: [{ id: 'c1', text: 'Check the amount', done: false }],
      alarms: [{ kind: 'before_eta', offsetMs: 10 * 60_000, repeatEveryMs: null }],
    },
    ...over,
  };
}

/** Operations (ETA) and Home (manual) on main, Finance on standby; sectors Finance and Home; the clock in UTC. */
function makeState(templates: Template[] = []) {
  const boot = boardsBootstrap();
  boot.boards = boot.boards.map((b) =>
    b.id === 'home' ? { ...b, code: 'HOM', position: 1 } : b.id === 'ops' ? { ...b, code: 'OPS' } : b
  );
  boot.sectors = [sector('fin', 'Finance'), sector('hom', 'Household')];
  boot.templates = templates;
  boot.settings = structuredClone(DEFAULT_SETTINGS);
  boot.settings.display.timeZone = 'UTC';
  return new AppState(boot);
}

async function settle() {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

function open(
  opts: { templates?: Template[]; boardId?: string | null; returnFocus?: HTMLElement | null; fab?: HTMLElement | null } = {}
) {
  const state = makeState(opts.templates);
  const time = new TimeStore(0);
  time.stop();
  time.now = NOW;
  const onclosed = vi.fn();
  render(QuickAdd, {
    props: { state, time, boardId: opts.boardId ?? null, fab: opts.fab ?? null, returnFocus: opts.returnFocus ?? null, onclosed },
  });
  const input = screen.getByRole('textbox', { name: 'New task' }) as HTMLInputElement;
  return { state, time, onclosed, input };
}

async function type(input: HTMLInputElement, value: string) {
  await fireEvent.input(input, { target: { value } });
  await tick();
}

/** The chips under the input: their kind and their words. */
function chips(): [string, string][] {
  return Array.from(document.querySelectorAll<HTMLElement>('.qa-chip')).map((c) => [
    c.dataset.kind!,
    c.querySelector('.qa-chip-label')!.textContent!.trim(),
  ]);
}

describe('quick add', () => {
  it('chips reflect parsed tokens', async () => {
    const { input } = open();
    await type(input, 'Call bank @fri 15:30 !');
    expect(chips()).toEqual([
      ['eta', 'Fri 15:30'],
      ['priority', 'High'],
      ['board', 'Operations'],
    ]);

    await type(input, 'Pay rent +1h30m !! #fin >hom');
    expect(chips()).toEqual([
      ['timer', '1h 30m'],
      ['priority', 'Urgent'],
      ['sector', 'Finance'],
      ['board', 'Home'],
    ]);
    // Each chip says what it is to a screen reader too
    expect(document.querySelector('.qa-chip[data-kind="timer"]')!.textContent).toMatch(/Timer/);
  });

  it('the syntax hint words each cap: ETA, timer, priority (! and !!; !!! is Urgent too)', () => {
    open();
    const hint = document.querySelector('.qa-syntax')!;
    expect(hint.textContent!.replace(/\s+/g, ' ').trim()).toBe('@fri 15:30 ETA · +45m timer · ! !! priority · #sector · >board');
    expect(Array.from(hint.querySelectorAll('code'), (c) => c.textContent)).toEqual(['@fri 15:30', '+45m', '!', '!!', '#sector', '>board']);
  });

  it('opens on its input, and Esc closes it with focus back where it came from', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    const { input, onclosed } = open({ returnFocus: opener });
    await settle();
    expect(document.activeElement).toBe(input);
    await fireEvent.keyDown(input, { key: 'Escape' });
    await settle();
    expect(onclosed).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });

  it('a press on the scrim closes it', async () => {
    const { onclosed } = open();
    await settle();
    await fireEvent.click(document.querySelector('.qa-scrim')!);
    await settle();
    expect(onclosed).toHaveBeenCalledTimes(1);
  });

  it('Enter adds the task on the parsed board with the parsed values, then closes', async () => {
    const { input, state, onclosed } = open();
    await type(input, 'Call bank @fri 15:30 ! #fin >hom');
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();

    expect(tasksApi.create).toHaveBeenCalledTimes(1);
    const body = tasksApi.create.mock.calls[0][0];
    expect(body).toMatchObject({
      boardId: 'home',
      title: 'Call bank',
      eta: '2026-12-18T15:30:00.000Z',
      etaMode: 'eta',
      priority: 2,
      sectorId: 'fin',
    });
    expect(state.tasksById.get('new1')?.boardId).toBe('home');
    expect(state.snack?.message).toBe('Added Call bank to Home');
    expect(onclosed).toHaveBeenCalledTimes(1);
  });

  it('Undo on the "Added" snackbar takes the new task back to the trash, without asking or offering its own Undo', async () => {
    const { input, state } = open();
    expect(state.settings.behaviour.confirmTrash).toBe(true);
    await type(input, 'Call bank >hom');
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(state.snack?.action?.label).toBe('Undo');

    state.snack!.action!.run();
    await settle();
    expect(confirms.current).toBeNull();
    expect(tasksApi.trash).toHaveBeenCalledWith('new1');
    expect(state.tasksById.get('new1')?.trashedAt).not.toBeNull();
    // No "moved to trash" snackbar with an Undo of the Undo
    expect(state.snack?.message).toBe('Added Call bank to Home');
  });

  it('a failed create says so and keeps the text', async () => {
    tasksApi.create.mockRejectedValueOnce(new ApiError(500, 'unknown'));
    const { input, state, onclosed } = open();
    await type(input, 'Call bank @fri 15:30');
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(state.snack?.message).toBe('Couldn’t add the task');
    expect(input.value).toBe('Call bank @fri 15:30');
    expect(onclosed).not.toHaveBeenCalled();
  });

  it('without a board token the task goes on the board it was opened from', async () => {
    const { input } = open({ boardId: 'home' });
    await type(input, 'Water the plants');
    expect(chips()).toEqual([['board', 'Home']]);
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(tasksApi.create.mock.calls[0][0].boardId).toBe('home');
  });

  it('Shift+Enter opens the full form with what is parsed so far, which collapses into the FAB if cancelled', async () => {
    const fab = document.body.appendChild(document.createElement('button'));
    const { input, onclosed } = open({ fab });
    await type(input, 'Call bank +45m !low #hou');
    await fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    await settle();
    expect(tasksApi.create).not.toHaveBeenCalled();
    expect(cardRequests.create?.draft).toMatchObject({
      title: 'Call bank',
      etaMode: 'timer',
      timerDurationMs: 45 * 60_000,
      priority: 0,
      sectorId: 'hom',
      boardId: 'ops',
    });
    // This bar is gone by the time the card closes: not the rect it grew from but the FAB
    expect(cardRequests.create?.closeTo).toBe(fab);
    expect(onclosed).toHaveBeenCalledTimes(1);
  });

  it('a template chip prefills its defaults, shown as chips; Enter adds it with its alarms', async () => {
    const { input } = open({ templates: [template()] });
    await fireEvent.click(screen.getByRole('button', { name: 'Pay an invoice' }));
    await tick();
    expect(screen.getByRole('button', { name: 'Pay an invoice' }).getAttribute('aria-pressed')).toBe('true');
    expect(chips()).toEqual([
      ['timer', '45m'],
      ['priority', 'Urgent'],
      ['sector', 'Finance'],
      ['alarms', '1 alarm'],
      ['checklist', '0/1'],
      ['board', 'Home'],
    ]);
    // Back on the input, ready to type
    expect(document.activeElement).toBe(input);

    // Nothing typed and no title pattern: the template's name is the title
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(tasksApi.create.mock.calls[0][0]).toMatchObject({
      boardId: 'home',
      title: 'Pay an invoice',
      etaMode: 'timer',
      timerDurationMs: 45 * 60_000,
      priority: 3,
      sectorId: 'fin',
      checklist: [{ id: 'c1', text: 'Check the amount', done: false }],
    });
    expect(tasksApi.addAlarm).toHaveBeenCalledWith('new1', { kind: 'before_eta', offsetMs: 10 * 60_000, repeatEveryMs: null });
  });

  it('template chips are one tab stop: arrows, Home and End move between them', async () => {
    open({ templates: [template(), template({ id: 't2', name: 'Errand run', position: 1 }), template({ id: 't3', name: 'Call back', position: 2 })] });
    await settle();
    const chipsNow = () => screen.getAllByRole('button', { name: /Pay an invoice|Errand run|Call back/ });
    const tabbable = () => chipsNow().filter((b) => b.tabIndex === 0).map((b) => b.textContent?.trim());
    expect(tabbable()).toEqual(['Pay an invoice']);

    const [first, second, third] = chipsNow();
    first.focus();
    await fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(second);
    expect(tabbable()).toEqual(['Errand run']);
    await fireEvent.keyDown(second, { key: 'End' });
    expect(document.activeElement).toBe(third);
    await fireEvent.keyDown(third, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(third);
    await fireEvent.keyDown(third, { key: 'Home' });
    expect(document.activeElement).toBe(first);
    await fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(first);

    // The chosen template is the tab stop
    await fireEvent.click(third);
    await settle();
    expect(tabbable()).toEqual(['Call back']);
  });

  it('typed tokens override the template', async () => {
    const { input } = open({ templates: [template()] });
    await fireEvent.click(screen.getByRole('button', { name: 'Pay an invoice' }));
    await type(input, 'Pay the plumber @fri 15:30 ! >ops');
    expect(chips()).toEqual([
      ['eta', 'Fri 15:30'],
      ['priority', 'High'],
      ['sector', 'Finance'],
      ['alarms', '1 alarm'],
      ['checklist', '0/1'],
      ['board', 'Operations'],
    ]);
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(tasksApi.create.mock.calls[0][0]).toMatchObject({
      boardId: 'ops',
      title: 'Pay the plumber',
      eta: '2026-12-18T15:30:00.000Z',
      etaMode: 'eta',
      timerDurationMs: null,
      priority: 2,
    });
  });
});

describe('the task quick add makes', () => {
  const ctx = (over: Partial<Parameters<typeof quickDraft>[1]> = {}) => {
    const state = makeState();
    return {
      now: NOW,
      clock: UTC,
      boards: state.boards,
      sectors: state.sectors,
      settings: state.settings,
      template: null,
      boardId: null,
      ...over,
    };
  };

  it('picks the board: a token, then the template’s, then where it was opened, then the default, then the first main board', () => {
    const tpl = template({ boardId: 'fin' });
    expect(quickDraft('x >hom', ctx({ template: tpl, boardId: 'ops' })).draft.boardId).toBe('home');
    expect(quickDraft('x', ctx({ template: tpl, boardId: 'ops' })).draft.boardId).toBe('fin');
    expect(quickDraft('x', ctx({ boardId: 'home' })).draft.boardId).toBe('home');
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.behaviour.defaultBoardId = 'home';
    expect(quickDraft('x', ctx({ settings })).draft.boardId).toBe('home');
    expect(quickDraft('x', ctx({ boardId: 'gone' })).draft.boardId).toBe('ops');
    // A template whose board went falls through to the next choice
    expect(quickDraft('x', ctx({ template: template({ boardId: 'gone' }), boardId: 'home' })).draft.boardId).toBe('home');
  });

  it('takes the title from the text, else the template’s pattern, else its name', () => {
    expect(quickDraft('Call bank !', ctx({ template: template({ titlePattern: 'Invoice' }) })).title).toBe('Call bank');
    expect(quickDraft('!', ctx({ template: template({ titlePattern: 'Invoice' }) })).title).toBe('Invoice');
    expect(quickDraft('', ctx({ template: template({ titlePattern: null }) })).title).toBe('Pay an invoice');
    expect(quickDraft('!', ctx()).title).toBe('');
  });

  it('keeps only what a new task can start with from a template', () => {
    const tpl = template({
      defaults: { priority: 1, notes: 'Ref #', eta: at(-60), landedAt: at(-5), holdUntil: at(60), manualRank: 'zz' },
    });
    const { draft, chips } = quickDraft('Pay', ctx({ template: tpl }));
    expect(draft.notes).toBe('Ref #');
    expect(draft).not.toHaveProperty('eta');
    expect(draft).not.toHaveProperty('landedAt');
    expect(draft).not.toHaveProperty('holdUntil');
    expect(draft).not.toHaveProperty('manualRank');
    // Normal priority shows nothing, as on a strip
    expect(chips.map((c) => c.kind)).toEqual(['board']);
  });

  it('keeps a template’s alarms before the ETA, but not those at a set time (that may be long past)', () => {
    const tpl = template({
      defaults: {
        etaMode: 'timer',
        timerDurationMs: 45 * 60_000,
        alarms: [
          { kind: 'at', at: at(-60 * 24 * 30), repeatEveryMs: null },
          { kind: 'before_eta', offsetMs: 10 * 60_000, repeatEveryMs: null },
        ],
      },
    });
    const { draft, chips } = quickDraft('Pay', ctx({ template: tpl }));
    expect(draft.alarms).toEqual([{ kind: 'before_eta', offsetMs: 10 * 60_000, repeatEveryMs: null }]);
    expect(chips.find((c) => c.kind === 'alarms')?.label).toBe('1 alarm');
  });

  it('words the ETA and the timer as the chips show them', () => {
    expect(etaLabel(Date.parse('2026-12-13T16:00:00Z'), NOW, UTC)).toBe('Today 16:00');
    expect(etaLabel(Date.parse('2026-12-18T15:30:00Z'), NOW, UTC)).toBe('Fri 15:30');
    expect(etaLabel(Date.parse('2026-12-25T09:00:00Z'), NOW, UTC)).toBe('Fri 25 Dec 09:00');
    expect(timerLabel(45 * 60_000)).toBe('45m');
    expect(timerLabel(90 * 60_000)).toBe('1h 30m');
    expect(timerLabel(3 * 86_400_000 + 2 * 3_600_000)).toBe('3d 2h');
  });
});


describe('where quick add sits, and its scrim', () => {
  // Layout isn't computed in jsdom: these read the component's own styles (the browser check measures them)
  const css = quickAddSource.split('<style>')[1].split('</style>')[0];
  /** Every rule for `selector`, with whether it sits inside an at-rule. */
  const rules = (selector: string) =>
    Array.from(css.matchAll(/^( *)([^\n{}@][^\n{}]*?) \{([^}]*)\}/gm))
      .filter((m) => m[2].split(',').some((s) => s.trim() === selector))
      .map((m) => ({ nested: m[1].length > 2, body: m[3] }));

  it('keeps the bar’s bottom edge 30 % of the way up in every state, standby split open or not', () => {
    const box = rules('.qa-box');
    expect(box).toHaveLength(1);
    expect(box[0].nested).toBe(false);
    expect(box[0].body).toMatch(/^\s*bottom: 30vh;$/m);
    expect(box[0].body).not.toMatch(/--sb-row|--sb-tucked/);
  });

  it('gives the 1.5 times scrim only where relative colours are known, the plain scrim elsewhere', () => {
    const scrim = rules('.qa-scrim');
    const plain = scrim.filter((r) => !r.nested);
    expect(plain).toHaveLength(1);
    expect(plain[0].body).toMatch(/background: linear-gradient\(to top, var\(--md-sys-color-scrim\), transparent 50%\);/);
    expect(plain[0].body).not.toMatch(/rgb\(from/);
    // The relative colour is in one place, behind @supports
    expect(css.match(/rgb\(from /g)).toHaveLength(2);
    const supports = css.match(/@supports \(color: rgb\(from red r g b \/ alpha\)\) \{\s*\.qa-scrim \{([^}]*)\}\s*\}/);
    expect(supports?.[1]).toMatch(/background: linear-gradient\(to top, rgb\(from var\(--md-sys-color-scrim\) r g b \/ calc\(alpha \* 1\.5\)\), transparent 50%\);/);
  });
});
