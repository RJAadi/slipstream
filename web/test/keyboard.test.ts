import { afterEach, describe, expect, it, vi } from 'vitest';
import { installShortcuts, keepFocus, shortcutFor, type ShortcutHost } from '../src/lib/keyboard.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

function host(over: Partial<ShortcutHost> = {}): ShortcutHost & Record<string, ReturnType<typeof vi.fn>> {
  return {
    cardOpen: vi.fn(() => false),
    newTask: vi.fn(),
    search: vi.fn(),
    help: vi.fn(),
    task: vi.fn(),
    ...over,
  } as never;
}

/** Two boards of strips, built the way the board renders them. */
function boards(): void {
  document.body.innerHTML = `
    <section class="board" id="ops">
      <div class="task" data-id="a"><button class="t-hit">a</button></div>
      <div class="task" data-id="b"><button class="t-hit">b</button></div>
      <ol hidden><li><div class="task" data-id="held"><button class="t-hit">held</button></div></li></ol>
      <div class="task" data-id="c"><button class="t-hit">c</button></div>
    </section>
    <section class="board" id="home">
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
});
