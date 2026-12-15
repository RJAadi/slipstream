import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { tasks: { get: vi.fn(), trash: vi.fn(), restore: vi.fn() } } };
});

import { api } from '../src/lib/api.ts';
import { installShortcuts, keepFocus, shortcutFor, type KeyLike, type ShortcutHost } from '../src/lib/keyboard.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { taskActions } from '../src/lib/actions.ts';
import { taskKey } from '../src/menu/taskMenu.ts';
import { confirms } from '../src/ui/confirm.svelte.ts';

afterEach(() => {
  confirms.current?.answer(false);
  document.body.innerHTML = '';
});

function host(over: Partial<ShortcutHost> = {}): ShortcutHost & Record<string, ReturnType<typeof vi.fn>> {
  return {
    cardOpen: vi.fn(() => false),
    newTask: vi.fn(),
    search: vi.fn(),
    help: vi.fn(),
    task: vi.fn(),
    board: vi.fn(() => null),
    ...over,
  } as never;
}

/** Two boards of strips, built the way the board renders them. */
function boards(): void {
  document.body.innerHTML = `
    <section class="board" id="ops" data-board-id="ops">
      <div class="task" data-id="a"><button class="t-hit">a</button></div>
      <div class="task" data-id="b"><button class="t-hit">b</button></div>
      <ol hidden><li><div class="task" data-id="held"><button class="t-hit">held</button></div></li></ol>
      <div class="task" data-id="c"><button class="t-hit">c</button></div>
    </section>
    <section class="board" id="home" data-board-id="home">
      <div class="task" data-id="d"><button class="t-hit">d</button></div>
    </section>
    <input id="field" /><textarea id="area"></textarea><select id="pick"><option>x</option></select>
    <div id="editable" contenteditable="true" tabindex="0">x</div>`;
}

const hit = (id: string) => document.querySelector<HTMLElement>(`.task[data-id="${id}"] .t-hit`)!;
const focusedId = () => (document.activeElement as HTMLElement).closest<HTMLElement>('.task')?.dataset.id ?? null;

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.activeElement ?? document.body) {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

describe('keyboard shortcuts', () => {
  it('maps keys to actions and ignores inputs', () => {
    expect(shortcutFor({ key: 'n' })).toEqual({ kind: 'new' });
    expect(shortcutFor({ key: '/' })).toEqual({ kind: 'search' });
    expect(shortcutFor({ key: 'j' })).toEqual({ kind: 'next' });
    expect(shortcutFor({ key: 'k' })).toEqual({ kind: 'prev' });
    expect(shortcutFor({ key: 'l' })).toEqual({ kind: 'land' });
    expect(shortcutFor({ key: 'h' })).toEqual({ kind: 'hold' });
    expect(shortcutFor({ key: 'p' })).toEqual({ kind: 'pin' });
    expect(shortcutFor({ key: 'a' })).toEqual({ kind: 'ack' });
    expect(shortcutFor({ key: '1' })).toEqual({ kind: 'priority', priority: 0 });
    expect(shortcutFor({ key: '4' })).toEqual({ kind: 'priority', priority: 3 });
    expect(shortcutFor({ key: '?', shiftKey: true })).toEqual({ kind: 'help' });
    expect(shortcutFor({ key: 'Delete' })).toEqual({ kind: 'trash' });
    expect(shortcutFor({ key: 'ContextMenu' })).toEqual({ kind: 'menu' });
    expect(shortcutFor({ key: 'F10', shiftKey: true })).toEqual({ kind: 'menu' });
    expect(shortcutFor({ key: 'ArrowDown' })).toEqual({ kind: 'down' });
    // Caps lock still lands; modifiers and other keys belong to the browser
    expect(shortcutFor({ key: 'L' })).toEqual({ kind: 'land' });
    expect(shortcutFor({ key: 'L', shiftKey: true })).toBeNull();
    expect(shortcutFor({ key: 'n', ctrlKey: true })).toBeNull();
    expect(shortcutFor({ key: 'j', metaKey: true })).toBeNull();
    expect(shortcutFor({ key: '5' })).toBeNull();
    expect(shortcutFor({ key: 'F10' })).toBeNull();

    boards();
    const h = host();
    const stop = installShortcuts(h);
    for (const id of ['field', 'area', 'pick', 'editable']) {
      const el = document.getElementById(id)!;
      el.focus();
      press('n', {}, el);
      press('?', { shiftKey: true }, el);
      press('j', {}, el);
    }
    expect(h.newTask).not.toHaveBeenCalled();
    expect(h.help).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('editable');

    (document.activeElement as HTMLElement).blur();
    press('n');
    press('/');
    press('?', { shiftKey: true });
    expect(h.newTask).toHaveBeenCalledTimes(1);
    expect(h.search).toHaveBeenCalledTimes(1);
    expect(h.help).toHaveBeenCalledTimes(1);
    stop();
    press('n');
    expect(h.newTask).toHaveBeenCalledTimes(1);
  });

  it('j/k move across boards, skip collapsed strips, and keep their place while the strip is hidden', () => {
    boards();
    const stop = installShortcuts(host());
    press('j');
    expect(focusedId()).toBe('a');
    press('j');
    press('j');
    expect(focusedId()).toBe('c');
    press('j');
    expect(focusedId()).toBe('d');
    press('k');
    expect(focusedId()).toBe('c');

    // The strip lifts out for its card: it is hidden and focus falls to <body>
    hit('a').focus();
    hit('a').blur();
    expect(document.activeElement).toBe(document.body);
    press('j');
    expect(focusedId()).toBe('b');
    stop();
  });

  it('arrow keys stay within the board, from the hidden strip too (Enter, ArrowDown, Enter)', () => {
    boards();
    const stop = installShortcuts(host({ cardOpen: () => true }));
    hit('c').focus();
    press('ArrowDown');
    expect(focusedId()).toBe('c');
    press('Home');
    expect(focusedId()).toBe('a');
    // A card is on its way and focus dropped to <body>: the arrow still moves on from that strip
    hit('a').blur();
    const e = press('ArrowDown');
    expect(focusedId()).toBe('b');
    expect(e.defaultPrevented).toBe(true);
    stop();
  });

  it('task keys act on the focused strip only, and not while a card has the keys', () => {
    boards();
    let open = false;
    const h = host({ cardOpen: () => open });
    const stop = installShortcuts(h);
    hit('b').focus();
    press('l');
    press('3');
    press('F10', { shiftKey: true });
    expect(h.task).toHaveBeenNthCalledWith(1, { kind: 'land' }, 'b', hit('b').parentElement);
    expect(h.task).toHaveBeenNthCalledWith(2, { kind: 'priority', priority: 2 }, 'b', hit('b').parentElement);
    expect(h.task).toHaveBeenNthCalledWith(3, { kind: 'menu' }, 'b', hit('b').parentElement);

    // Nothing is focused: no task key reaches a strip nobody can see is chosen
    hit('b').blur();
    press('Delete');
    expect(h.task).toHaveBeenCalledTimes(3);

    open = true;
    hit('b').focus();
    press('l');
    press('n');
    expect(h.task).toHaveBeenCalledTimes(3);
    expect(h.newTask).not.toHaveBeenCalled();

    // Keys inside a menu or dialog are theirs
    open = false;
    document.body.insertAdjacentHTML('beforeend', '<div role="menu"><button id="mi">x</button></div>');
    document.getElementById('mi')!.focus();
    press('l');
    press('j');
    expect(h.task).toHaveBeenCalledTimes(3);
    expect(document.activeElement?.id).toBe('mi');
    stop();
  });

  it('keeps focus on a strip that moved, or on its neighbour when it went', async () => {
    boards();
    hit('b').focus();
    keepFocus('b');
    // The board re-renders: b leaves (trashed) and focus falls to <body>
    document.querySelector('.task[data-id="b"]')!.remove();
    await new Promise((r) => setTimeout(r, 0));
    expect(focusedId()).toBe('c');

    hit('c').focus();
    keepFocus('c');
    // c lands: the board renders it again in its landed section
    const again = document.querySelector('.task[data-id="c"]')!;
    again.remove();
    document.getElementById('ops')!.insertAdjacentHTML('beforeend', '<div class="task" data-id="c"><button class="t-hit">c</button></div>');
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(hit('c'));
  });

  it('the Delete key respects “confirm before trash”, and a confirm dialog keeps its keys', async () => {
    boards();
    const board: Board = {
      id: 'ops', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
      placement: 'main', sortMode: 'manual', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null,
      dueSoonWindowMs: null, notifyAtEta: null,
    };
    const task = (id: string): Task => ({
      id, boardId: 'ops', title: `Task ${id}`, sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
      timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
      holdUntil: null, manualRank: `a${id}`, ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
      values: {}, checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
      owner: 'test', createdAt: '', updatedAt: '', version: 1,
    });
    const app = new AppState({
      serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [], fields: [],
      tasks: [task('a'), task('b')], alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS),
      notifications: [], auth: { required: false, exposedWithoutPasscode: false },
    });
    const trash = api.tasks.trash as unknown as ReturnType<typeof vi.fn>;
    trash.mockImplementation(async (id: string) => ({ ...task(id), trashedAt: new Date().toISOString(), version: 2 }));
    const actions = taskActions(app, { now: () => Date.now() });
    // What the app does with a task key
    const stop = installShortcuts(
      host({ task: (shortcut, id) => void (shortcut.kind !== 'menu' && taskKey(shortcut, app.tasksById.get(id)!, app, { now: Date.now(), actions })) })
    );

    // On (the default): Delete asks; nothing is trashed yet
    hit('a').focus();
    press('Delete');
    expect(confirms.current?.title).toBe('Move to trash?');
    expect(app.tasksById.get('a')!.trashedAt).toBeNull();
    expect(trash).not.toHaveBeenCalled();
    // Keys inside the confirm dialog are its own: another Delete or l does nothing to the board
    document.body.insertAdjacentHTML('beforeend', '<div role="alertdialog"><button id="cancel">Cancel</button></div>');
    document.getElementById('cancel')!.focus();
    press('Delete');
    press('l');
    expect(trash).not.toHaveBeenCalled();
    confirms.current!.answer(false);
    await Promise.resolve();
    expect(app.tasksById.get('a')!.trashedAt).toBeNull();

    // Off: Delete trashes at once, with Undo
    app.settings.behaviour.confirmTrash = false;
    hit('b').focus();
    press('Delete');
    expect(confirms.current).toBeNull();
    expect(app.tasksById.get('b')!.trashedAt).not.toBeNull();
    expect(app.snack?.action?.label).toBe('Undo');
    await vi.waitFor(() => expect(trash).toHaveBeenCalledWith('b'));
    stop();
  });
});

describe('board keys', () => {
  const k = (key: string, code: string, mods: Partial<KeyLike> = {}) => shortcutFor({ key, code, ...mods });

  it('Shift and a digit jump to main board N, read from the physical key', () => {
    expect(k('#', 'Digit3', { shiftKey: true })).toEqual({ kind: 'board', index: 2 });
    expect(k('!', 'Digit1', { shiftKey: true })).toEqual({ kind: 'board', index: 0 });
    expect(k('(', 'Digit9', { shiftKey: true })).toEqual({ kind: 'board', index: 8 });
    expect(k(')', 'Digit0', { shiftKey: true })).toBeNull();
  });

  it('keys that already mean something keep it', () => {
    // AZERTY types the digits with Shift: 1–4 stay priority, 5–9 jump
    expect(k('1', 'Digit1', { shiftKey: true })).toEqual({ kind: 'priority', priority: 0 });
    expect(k('5', 'Digit5', { shiftKey: true })).toEqual({ kind: 'board', index: 4 });
    // German: Shift+7 is /; Russian: Shift+7 is ?
    expect(k('/', 'Digit7', { shiftKey: true })).toEqual({ kind: 'search' });
    expect(k('?', 'Digit7', { shiftKey: true })).toEqual({ kind: 'help' });
    expect(k('3', 'Digit3')).toEqual({ kind: 'priority', priority: 2 });
  });

  it('[ and ] step, with Alt (Mac Option) or AltGr (Ctrl+Alt) too, but not with Ctrl alone or Meta', () => {
    expect(k('[', 'BracketLeft')).toEqual({ kind: 'boardStep', dir: -1 });
    expect(k(']', 'BracketRight')).toEqual({ kind: 'boardStep', dir: 1 });
    expect(k('[', 'Digit5', { altKey: true })).toEqual({ kind: 'boardStep', dir: -1 });
    expect(k(']', 'Digit9', { ctrlKey: true, altKey: true })).toEqual({ kind: 'boardStep', dir: 1 });
    expect(k('[', 'BracketLeft', { ctrlKey: true })).toBeNull();
    expect(k('[', 'BracketLeft', { metaKey: true })).toBeNull();
    expect(k('#', 'Digit3', { shiftKey: true, ctrlKey: true })).toBeNull();
    expect(k('#', 'Digit3', { shiftKey: true, altKey: true })).toBeNull();
  });

  it('asks the host to jump, and moves focus to the board jumped to when the old one leaves the view', () => {
    boards();
    const home = document.getElementById('home')!;
    const h = host({ board: vi.fn(() => ({ board: home, keepsFocus: false })) });
    const stop = installShortcuts(h);
    hit('a').focus();
    const e = press('#', { code: 'Digit3', shiftKey: true });
    expect(h.board).toHaveBeenCalledWith({ kind: 'board', index: 2 }, document.getElementById('ops'));
    expect(e.defaultPrevented).toBe(true);
    expect(focusedId()).toBe('d');
    stop();
  });

  it('leaves focus where it is when the focused board stays in view, or when no strip had focus', () => {
    boards();
    const home = document.getElementById('home')!;
    let keepsFocus = true;
    const h = host({ board: vi.fn(() => ({ board: home, keepsFocus })) });
    const stop = installShortcuts(h);
    hit('a').focus();
    press(']', { code: 'BracketRight' });
    expect(h.board).toHaveBeenCalledWith({ kind: 'boardStep', dir: 1 }, document.getElementById('ops'));
    expect(focusedId()).toBe('a');

    keepsFocus = false;
    hit('a').blur();
    press(']', { code: 'BracketRight' });
    expect(h.board).toHaveBeenLastCalledWith({ kind: 'boardStep', dir: 1 }, null);
    expect(document.activeElement).toBe(document.body);
    stop();
  });

  it('does nothing while a card is open or a field is typed in, and lets the key through when there is nothing to do', () => {
    boards();
    let open = true;
    const h = host({ cardOpen: () => open });
    const stop = installShortcuts(h);
    press('#', { code: 'Digit3', shiftKey: true });
    expect(h.board).not.toHaveBeenCalled();

    open = false;
    const field = document.getElementById('field')!;
    field.focus();
    press('#', { code: 'Digit3', shiftKey: true }, field);
    expect(h.board).not.toHaveBeenCalled();

    field.blur();
    const e = press('[', { code: 'BracketLeft' });
    expect(h.board).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(false);
    stop();
  });

  it("j and k from a focused switcher chip start on that chip's board", () => {
    boards();
    document.body.insertAdjacentHTML('beforeend', '<nav><button class="bsw-chip" data-board-id="home">Home</button></nav>');
    const stop = installShortcuts(host());
    document.querySelector<HTMLElement>('.bsw-chip')!.focus();
    press('j');
    expect(focusedId()).toBe('d');
    document.querySelector<HTMLElement>('.bsw-chip')!.focus();
    press('k');
    expect(focusedId()).toBe('d');
    stop();
  });
});
