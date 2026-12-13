import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { get: vi.fn(), pin: vi.fn(), duplicate: vi.fn(), trash: vi.fn(), restore: vi.fn() },
      templates: { create: vi.fn() },
    },
  };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import ConfirmHost from '../src/ui/ConfirmHost.svelte';
import { confirms } from '../src/ui/confirm.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import { LongPress } from '../src/menu/longPress.ts';
import ContextMenu, { taskMenus } from '../src/menu/ContextMenu.svelte';

beforeAll(() => {
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation);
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

const tasksApi = api.tasks as unknown as Record<string, ReturnType<typeof vi.fn>>;

afterEach(() => {
  taskMenus.close();
  confirms.current?.answer(false);
  vi.clearAllMocks();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('long-press', () => {
  const touch = (x: number, y: number) => ({ pointerType: 'touch', clientX: x, clientY: y });

  it('fires after the long-press time on touch, at the press point', () => {
    vi.useFakeTimers();
    const onpress = vi.fn();
    const strip = document.createElement('div');
    const lp = new LongPress({ delay: () => 500, onpress });
    lp.down(touch(40, 60), strip);
    vi.advanceTimersByTime(499);
    expect(onpress).not.toHaveBeenCalled();
    lp.move(touch(45, 64));
    vi.advanceTimersByTime(1);
    expect(onpress).toHaveBeenCalledWith(strip, 40, 60);
  });

  it('is cancelled by moving more than 8 px, by lifting, and never starts for a mouse', () => {
    vi.useFakeTimers();
    const onpress = vi.fn();
    const strip = document.createElement('div');
    const lp = new LongPress({ delay: () => 500, onpress });
    lp.down(touch(40, 60), strip);
    lp.move(touch(40, 69));
    vi.advanceTimersByTime(600);
    lp.down(touch(40, 60), strip);
    lp.cancel();
    vi.advanceTimersByTime(600);
    lp.down({ pointerType: 'mouse', clientX: 40, clientY: 60 }, strip);
    vi.advanceTimersByTime(600);
    expect(onpress).not.toHaveBeenCalled();
  });
});

describe('the strip context menu', () => {
  function setup(over: Partial<Task> = {}) {
    const board: Board = {
      id: 'ops', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
      placement: 'main', sortMode: 'blend', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null,
      dueSoonWindowMs: null, notifyAtEta: null,
    };
    const task: Task = {
      id: 't1', boardId: 'ops', title: 'Review the orders migration', sectorId: null, link: null, notes: null, eta: null,
      etaMode: 'eta', timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo',
      pinned: false, holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null,
      trashedAt: null, values: {}, checklist: [], repeat: null, repeatParentId: null,
      timeTracked: { runningSince: null, accumulatedMs: 0 }, owner: 'test', createdAt: '', updatedAt: '', version: 1,
      ...over,
    };
    const state = new AppState({
      serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [], fields: [], tasks: [task],
      alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
      auth: { required: false, exposedWithoutPasscode: false },
    });
    const time = new TimeStore(0);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="task" data-id="t1"><button class="t-hit">strip</button><a class="fc-link" href="https://example.com">link</a></div>'
    );
    render(ContextMenu, { props: { state, time } });
    render(ConfirmHost, { props: { reduced: true } });
    return { state, time, task, strip: document.querySelector<HTMLElement>('.task')!, hit: document.querySelector<HTMLElement>('.t-hit')! };
  }

  const row = (label: string) =>
    Array.from(document.querySelectorAll<HTMLElement>('.menu .mi')).find((b) => b.querySelector('.mi-t')?.textContent === label)!;
  const pointer = (type: string, target: Element, x = 40, y = 60) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(e, 'pointerType', { value: 'touch' });
    target.dispatchEvent(e);
    return e;
  };

  it('opens at the pointer on right-click, names the task, and closes on Escape back to the strip', async () => {
    const { strip, hit, time } = setup();
    hit.focus();
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 320, clientY: 240 });
    hit.dispatchEvent(e);
    await tick();
    await tick();
    expect(e.defaultPrevented).toBe(true);
    // Opened by the pointer, the menu itself takes focus, so arrows and type-ahead work at once
    expect(document.activeElement?.classList.contains('menu')).toBe(true);
    const menu = document.querySelector<HTMLElement>('.menu')!;
    expect(menu.getAttribute('aria-label')).toBe('Task actions');
    expect(menu.querySelector('.mh')?.textContent).toContain('Review the orders migration');
    expect(menu.style.left).toBe('320px');
    expect(menu.style.top).toBe('240px');

    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await tick();
    expect(document.querySelector('.menu')).toBeNull();
    expect(document.activeElement).toBe(hit);
    expect(strip.isConnected).toBe(true);
    time.stop();
  });

  it('leaves the browser’s own menu on a link chip', async () => {
    const { time } = setup();
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
    document.querySelector('.fc-link')!.dispatchEvent(e);
    await tick();
    expect(e.defaultPrevented).toBe(false);
    expect(document.querySelector('.menu')).toBeNull();
    time.stop();
  });

  it('opens from the keyboard on the strip, with the first action focused', async () => {
    const { strip, time } = setup();
    taskMenus.open({ taskId: 't1', strip, at: null, viaKeyboard: true });
    await tick();
    await tick();
    expect(document.querySelector('.menu')).not.toBeNull();
    expect((document.activeElement as HTMLElement).textContent).toContain('Land');
    // The key also makes the browser send a contextmenu event: it doesn't open a second menu or the native one
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    strip.dispatchEvent(e);
    await tick();
    expect(e.defaultPrevented).toBe(true);
    expect(document.querySelectorAll('.menu')).toHaveLength(1);
    time.stop();
  });

  it('a tap on its own menu right after a long-press runs the item; only the lift on the strip is swallowed', async () => {
    vi.useFakeTimers();
    const { hit, state, time } = setup();
    tasksApi.pin.mockImplementation(async () => ({ ...state.tasksById.get('t1')!, pinned: true, version: 2 }));
    pointer('pointerdown', hit);
    vi.advanceTimersByTime(state.settings.behaviour.longPressMs);
    await tick();
    await tick();
    expect(document.querySelector('.menu')).not.toBeNull();
    // The lift that ended the long-press clicks the strip: that click doesn't open the card
    pointer('pointerup', hit);
    const lift = new MouseEvent('click', { bubbles: true, cancelable: true });
    hit.dispatchEvent(lift);
    expect(lift.defaultPrevented).toBe(true);

    // A tap on Pin straight after (well inside 800 ms) pins
    const pin = row('Pin');
    pointer('pointerdown', pin);
    pointer('pointerup', pin);
    const tap = new MouseEvent('click', { bubbles: true, cancelable: true });
    pin.dispatchEvent(tap);
    expect(tap.defaultPrevented).toBe(false);
    expect(state.tasksById.get('t1')!.pinned).toBe(true);
    expect(tasksApi.pin).toHaveBeenCalledWith('t1', true);
    await tick();
    expect(document.querySelector('.menu')).toBeNull();
    time.stop();
  });

  it('Enter on Duplicate still duplicates when Acknowledge appears above it while the menu is open', async () => {
    const { state, strip, task, time } = setup();
    tasksApi.duplicate.mockImplementation(async () => ({ ...task, id: 't2', title: 'Review the orders migration (copy)' }));
    taskMenus.open({ taskId: 't1', strip, at: null, viaKeyboard: true });
    await tick();
    await tick();
    row('Duplicate').focus();
    expect(Array.from(document.querySelectorAll('.menu .mi-t')).map((t) => t.textContent)).not.toContain('Acknowledge');

    // The task goes overdue: it pulses, and Acknowledge joins the menu above Duplicate
    state.apply({ type: 'upsert', entity: 'task', data: { ...task, eta: new Date(Date.now() - 10 * 60_000).toISOString(), version: 2 } });
    await tick();
    await tick();
    expect(Array.from(document.querySelectorAll('.menu .mi-t')).map((t) => t.textContent)).toContain('Acknowledge');
    expect((document.activeElement as HTMLElement).querySelector('.mi-t')?.textContent).toBe('Duplicate');
    // A button's Enter is its click
    await fireEvent.click(document.activeElement!);
    await vi.waitFor(() => expect(tasksApi.duplicate).toHaveBeenCalledWith('t1'));
    expect(state.tasksById.get('t2')).toBeDefined();
    time.stop();
  });

  it('Move to trash asks first (Cancel focused); Cancel keeps the task, confirming trashes it with Undo', async () => {
    const { state, strip, hit, task, time } = setup();
    tasksApi.trash.mockImplementation(async () => ({ ...task, trashedAt: new Date().toISOString(), version: 2 }));
    hit.focus();
    taskMenus.open({ taskId: 't1', strip, at: null, viaKeyboard: true });
    await tick();
    await tick();
    await fireEvent.click(row('Move to trash'));
    await tick();
    await tick();
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Move to trash?');
    expect(dialog.querySelector('b')?.textContent).toBe('Review the orders migration');
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel');
    await fireEvent.click(document.activeElement!);
    await tick();
    await tick();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(state.tasksById.get('t1')!.trashedAt).toBeNull();
    expect(tasksApi.trash).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(hit);

    taskMenus.open({ taskId: 't1', strip, at: null, viaKeyboard: true });
    await tick();
    await tick();
    await fireEvent.click(row('Move to trash'));
    await tick();
    await tick();
    const confirm = Array.from(document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')).find((b) => b.textContent?.trim() === 'Move to trash')!;
    await fireEvent.click(confirm);
    await vi.waitFor(() => expect(tasksApi.trash).toHaveBeenCalledWith('t1'));
    expect(state.tasksById.get('t1')!.trashedAt).not.toBeNull();
    expect(state.snack?.action?.label).toBe('Undo');
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    time.stop();
  });
});
