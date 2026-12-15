/**
 * Board keyboard shortcuts (spec: Interaction): `n` new task (quick add), `/` search,
 * `j`/`k` next and previous task, `Enter` open, `Esc` close, `l` land, `h` hold
 * 1 h, `p` pin, `1`–`4` priority, `a` acknowledge, `Delete` move to trash,
 * `?` the shortcut sheet; the Menu key or Shift+F10 opens a strip's menu.
 * `[` / `]` step one main board and Shift+1–9 bring main board N into view
 * (boardNav.ts). Shift+digit is read from the physical key, after the keys
 * that already mean something on layouts that type them with Shift (`1`–`4`
 * on AZERTY, `/` and `?` on German or Russian), which keep their meaning.
 *
 * They are off while a field is being typed in, and inside a menu or dialog
 * (the task card is one), which handle their own keys; `Enter` and `Esc` are
 * the strip's and the card's own. While a card is open (or on its way) only the
 * focus moves stay on.
 *
 * Focus moves keep a current strip: the last one focused. A strip lifted out
 * for its card is hidden and focus falls to <body>; `j`/`k` and the arrows then
 * go on from that strip rather than starting over.
 */

import { tick } from 'svelte';
import type { Id, Priority } from '@slipstream/shared';
import type { BoardJump, BoardShortcut } from '../board/boardNav.ts';

export type Shortcut =
  | { kind: 'new' }
  | { kind: 'search' }
  | { kind: 'help' }
  /** j / k: the next or previous task, across boards. */
  | { kind: 'next' }
  | { kind: 'prev' }
  /** The arrows, Home and End: within the board. */
  | { kind: 'down' }
  | { kind: 'up' }
  | { kind: 'first' }
  | { kind: 'last' }
  | BoardShortcut
  | TaskShortcut;

/** A shortcut for the task on the focused strip. */
export type TaskShortcut =
  | { kind: 'land' }
  | { kind: 'hold' }
  | { kind: 'pin' }
  | { kind: 'ack' }
  | { kind: 'trash' }
  | { kind: 'menu' }
  | { kind: 'priority'; priority: Priority };

export interface KeyLike {
  key: string;
  /** The physical key (`Digit3`), for Shift+digit whatever the layout types. */
  code?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

const LETTERS: Record<string, Shortcut> = {
  n: { kind: 'new' },
  j: { kind: 'next' },
  k: { kind: 'prev' },
  l: { kind: 'land' },
  h: { kind: 'hold' },
  p: { kind: 'pin' },
  a: { kind: 'ack' },
};

const KEYS: Record<string, Shortcut> = {
  ArrowDown: { kind: 'down' },
  ArrowUp: { kind: 'up' },
  Home: { kind: 'first' },
  End: { kind: 'last' },
  Delete: { kind: 'trash' },
  ContextMenu: { kind: 'menu' },
};

/** The shortcut a key press means, or null when it is the browser's (or nobody's). */
export function shortcutFor(e: KeyLike): Shortcut | null {
  if (e.metaKey) return null;
  const key = e.key;
  // [ and ] come with AltGr (Ctrl+Alt on Windows) or Option (Alt on a Mac) on some layouts
  if ((key === '[' || key === ']') && !(e.ctrlKey && !e.altKey)) return { kind: 'boardStep', dir: key === '[' ? -1 : 1 };
  if (e.ctrlKey || e.altKey) return null;
  if (key === 'F10' && e.shiftKey) return { kind: 'menu' };
  // Punctuation and digits come with Shift on some layouts
  if (key === '?') return { kind: 'help' };
  if (key === '/') return { kind: 'search' };
  if (/^[1-4]$/.test(key)) return { kind: 'priority', priority: (Number(key) - 1) as Priority };
  const digit = e.shiftKey ? /^Digit([1-9])$/.exec(e.code ?? '') : null;
  if (digit) return { kind: 'board', index: Number(digit[1]) - 1 };
  if (e.shiftKey) return null;
  if (key in KEYS) return KEYS[key];
  // A capital without Shift is caps lock
  return key.length === 1 ? (LETTERS[key.toLowerCase()] ?? null) : null;
}

/** A field being typed in: any input, a textarea, a select, or editable content. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  return !!target.closest('[contenteditable]:not([contenteditable="false"])');
}

const STRIP = '.task[data-id]';
/** Menus, popovers and dialogs (the task card is one) handle their own keys. */
const LAYER = '[role="menu"], [role="dialog"], [role="alertdialog"], .xo';

/** The strip an element is in, outside any open card. */
export function stripOf(el: EventTarget | null): HTMLElement | null {
  if (!(el instanceof Element) || el.closest('.xo')) return null;
  return el.closest<HTMLElement>(STRIP);
}

/** The strips that can take focus, in reading order: collapsed lists are skipped. */
function strips(scope: ParentNode): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(STRIP)).filter((s) => !s.closest('[hidden], .xo'));
}

function find(id: Id | null, doc: Document): HTMLElement | null {
  return id === null ? null : (strips(doc).find((s) => s.dataset.id === id) ?? null);
}

function focusStrip(strip: HTMLElement | undefined, preventScroll = false): boolean {
  const hit = strip?.querySelector<HTMLElement>('.t-hit');
  if (!hit) return false;
  hit.focus({ preventScroll });
  return true;
}

/** The board of the switcher chip that has focus (BoardSwitcher), if one has. */
function chipBoard(doc: Document): HTMLElement | null {
  const id = doc.activeElement?.closest<HTMLElement>('.bsw-chip[data-board-id]')?.dataset.boardId;
  if (!id) return null;
  return Array.from(doc.querySelectorAll<HTMLElement>('section.board[data-board-id]')).find((b) => b.dataset.boardId === id) ?? null;
}

function nothingFocused(doc: Document): boolean {
  const a = doc.activeElement;
  return !a || a === doc.body || a === doc.documentElement;
}

/** The strip a focus move lands on, from `from` (null: nothing focused yet). */
function moveFrom(from: HTMLElement | null, kind: Shortcut['kind'], doc: Document): HTMLElement | undefined {
  if (kind === 'next' || kind === 'prev') {
    // From a switcher chip: that chip's board, where the click just brought the row
    const board = from ? null : chipBoard(doc);
    if (board) return strips(board)[0];
    const list = strips(doc);
    const i = from ? list.indexOf(from) : -1;
    if (i < 0) return list[0];
    return list[kind === 'next' ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1)];
  }
  if (!from) return undefined;
  const list = strips(from.closest('.board') ?? doc);
  const i = list.indexOf(from);
  if (kind === 'first') return list[0];
  if (kind === 'last') return list[list.length - 1];
  return list[i + (kind === 'down' ? 1 : -1)];
}

export interface ShortcutHost {
  /** A task card is open, opening or closing. */
  cardOpen(): boolean;
  /** `n`: quick add, on the focused strip's board. */
  newTask(): void;
  search(): void;
  help(): void;
  /** A shortcut for the task on the focused strip. */
  task(shortcut: TaskShortcut, id: Id, strip: HTMLElement): void;
  /** `[` / `]` and Shift+1–9: bring a main board into view (boardNav.ts). */
  board(to: BoardShortcut, focusedBoard: HTMLElement | null): BoardJump | null;
}

/** Listen for the shortcuts; returns the function that stops listening. */
export function installShortcuts(host: ShortcutHost, doc: Document = document): () => void {
  const win = doc.defaultView ?? window;
  let current: Id | null = null;

  const onFocusIn = (e: FocusEvent) => {
    const strip = stripOf(e.target);
    if (strip) current = strip.dataset.id ?? null;
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const shortcut = shortcutFor(e);
    if (!shortcut) return;
    const target = e.target instanceof Element ? e.target : null;
    if (isTyping(target) || target?.closest(LAYER)) return;

    const focused = stripOf(doc.activeElement);
    const kind = shortcut.kind;
    if (kind === 'next' || kind === 'prev' || kind === 'down' || kind === 'up' || kind === 'first' || kind === 'last') {
      // From the focused strip, or the current one when focus fell to <body> (it was lifted for its card)
      const from = focused ?? (nothingFocused(doc) ? find(current, doc) : null);
      const to = moveFrom(from, kind, doc);
      if (to) {
        e.preventDefault();
        focusStrip(to);
      }
      return;
    }

    if (host.cardOpen()) return;
    if (kind === 'new' || kind === 'search' || kind === 'help') {
      e.preventDefault();
      host[kind === 'new' ? 'newTask' : kind]();
      return;
    }
    if (kind === 'board' || kind === 'boardStep') {
      const jump = host.board(shortcut, focused?.closest<HTMLElement>('section.board') ?? null);
      if (!jump) return;
      e.preventDefault();
      // The focused strip's board scrolls away: carry on from the board brought in, without cutting the scroll short
      if (focused && !jump.keepsFocus) focusStrip(strips(jump.board)[0], true);
      return;
    }
    // Task keys need a strip that visibly has focus
    if (!focused) return;
    e.preventDefault();
    host.task(shortcut, focused.dataset.id!, focused);
  };

  doc.addEventListener('focusin', onFocusIn);
  win.addEventListener('keydown', onKey);
  return () => {
    doc.removeEventListener('focusin', onFocusIn);
    win.removeEventListener('keydown', onKey);
  };
}

/**
 * Keep focus on a task's strip through a change that re-renders or removes it
 * (landed, held, trashed, moved): once the board has updated, if focus fell to
 * <body>, it goes to the strip again, or to the one now in its place.
 */
export function keepFocus(id: Id, doc: Document = document): void {
  const at = strips(doc).findIndex((s) => s.dataset.id === id);
  void tick().then(() => {
    if (!nothingFocused(doc)) return;
    const list = strips(doc);
    focusStrip(list.find((s) => s.dataset.id === id) ?? list[Math.min(Math.max(at, 0), list.length - 1)]);
  });
}
