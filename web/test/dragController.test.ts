/**
 * The drag controller's pointer side (dnd/drag.ts): how far a press moves
 * before it drags, which board and place (or tucked header) a drop resolves
 * to, Escape cancelling, and what it lets go of when the pointer is lost or
 * the controller is destroyed. It listens on the document and takes no
 * pointer capture, so "letting go" is its listeners, the ghost layer, the
 * page's dragging class and the drag session.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '../src/lib/state.svelte.ts';
import { createDragController, DRAG_START_PX } from '../src/dnd/drag.ts';
import type { DropPlan } from '../src/dnd/plan.ts';
import { DragSession } from '../src/dnd/session.svelte.ts';
import { NOW, boardsBootstrap } from './fixtures/boards.ts';

const STRIP_H = 50;

beforeAll(() => {
  // jsdom has no CSS.escape and does no hit-testing (elementFromPoint is set per test)
  globalThis.CSS ??= { escape: (s: string) => s.replace(/["\\]/g, '\\$&') } as typeof CSS;
});

/** Operations (sorted by ETA: a, b, c) at x 0–99, Home (manual: m1, m2, m3) at x 100–199, Finance tucked at x ≥ 300. */
function layout() {
  const board = (id: string, tasks: string[]) => `
    <section class="board" data-board-id="${id}"><div class="board-body">
      <ol class="task-list" data-list="active">
        ${tasks.map((t) => `<li><div class="task" data-id="${t}"><button class="t-hit"></button></div></li>`).join('')}
      </ol>
    </div></section>`;
  document.body.innerHTML = `${board('ops', ['a', 'b', 'c'])}${board('home', ['m1', 'm2', 'm3'])}<button class="sb-tucked" data-board-id="fin"></button>`;
  // jsdom lays nothing out: each list's strips stack 50 px tall from y 0, the lifted one's slot collapsed
  for (const li of Array.from(document.querySelectorAll<HTMLElement>('.task-list > li'))) {
    const height = () => (li.classList.contains('is-drag-src') ? 0 : STRIP_H);
    const above = () => Array.from(li.parentElement!.children).slice(0, Array.from(li.parentElement!.children).indexOf(li));
    Object.defineProperty(li, 'offsetHeight', { configurable: true, get: height });
    Object.defineProperty(li, 'offsetTop', {
      configurable: true,
      get: () => above().reduce((y, el) => y + (el as HTMLElement).offsetHeight, 0),
    });
  }
  const boardOf = (id: string) => document.querySelector<HTMLElement>(`.board[data-board-id="${id}"]`)!;
  document.elementFromPoint = (x: number) =>
    x >= 300 ? document.querySelector('.sb-tucked') : x >= 200 ? null : boardOf(x >= 100 ? 'home' : 'ops');
}

/** A pointer event (jsdom has no PointerEvent): a mouse with the button down unless told otherwise. */
function pointer(type: string, x: number, y: number, over: { pointerType?: string; buttons?: number; pointerId?: number } = {}) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: over.buttons ?? 1 });
  Object.defineProperties(e, {
    pointerId: { value: over.pointerId ?? 1 },
    pointerType: { value: over.pointerType ?? 'mouse' },
    isPrimary: { value: true },
  });
  return e;
}

const hit = (id: string) => document.querySelector<HTMLElement>(`.task[data-id="${id}"] .t-hit`)!;
const press = (id: string, x: number, y: number, pointerType = 'mouse') => hit(id).dispatchEvent(pointer('pointerdown', x, y, { pointerType }));
const move = (x: number, y: number, pointerType = 'mouse') => document.dispatchEvent(pointer('pointermove', x, y, { pointerType }));
const lift = (x: number, y: number, type = 'pointerup') => document.dispatchEvent(pointer(type, x, y, { buttons: 0 }));
const key = (k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  window.dispatchEvent(e);
  return e;
};
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Nothing of a drag is left on the page. */
function expectLetGo(session: DragSession) {
  expect(document.querySelector('.drag-layer')).toBeNull();
  expect(document.body.classList.contains('is-dragging')).toBe(false);
  expect(session.active).toBe(false);
  expect(session.slot).toBeNull();
  expect(session.tucked).toBeNull();
}

/** The session, drawn as the boards draw it: the lifted strip's slot collapses (Board.svelte's is-drag-src). */
class DrawnSession extends DragSession {
  start(...args: Parameters<DragSession['start']>) {
    super.start(...args);
    document.querySelector(`.task[data-id="${args[0]}"]`)?.closest('li')?.classList.add('is-drag-src');
  }

  clear() {
    super.clear();
    for (const li of Array.from(document.querySelectorAll('.is-drag-src'))) li.classList.remove('is-drag-src');
  }
}

let state: AppState;
let session: DragSession;
let onDrop: ReturnType<typeof vi.fn<(plan: DropPlan) => void>>;
let controller: { destroy(): void };

beforeEach(() => {
  layout();
  state = new AppState(boardsBootstrap());
  session = new DrawnSession();
  onDrop = vi.fn<(plan: DropPlan) => void>();
  controller = createDragController({ state, onDrop, now: () => NOW, reduced: () => true, session });
});

afterEach(() => {
  controller.destroy();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the drag controller › starting', () => {
  it(`a mouse drags only once it has moved ${DRAG_START_PX} px with the button down`, () => {
    press('a', 20, 10);
    move(20, 10 + DRAG_START_PX - 1);
    expect(session.active).toBe(false);
    expect(document.querySelector('.drag-layer')).toBeNull();

    move(20, 10 + DRAG_START_PX);
    expect(session.taskId).toBe('a');
    // The gap starts in the strip's own slot
    expect(session.slot).toEqual({ boardId: 'ops', index: 0 });
    expect(document.querySelectorAll('.drag-layer .drag-ghost')).toHaveLength(1);
    expect(document.body.classList.contains('is-dragging')).toBe(true);
  });

  it('a mouse whose button went up unheard does not drag', () => {
    press('a', 20, 20);
    document.dispatchEvent(pointer('pointermove', 20, 40, { buttons: 0 }));
    move(20, 60);
    expect(session.active).toBe(false);
  });

  it('a finger moving before the long-press is a scroll; held for the long-press time, it drags', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    press('a', 20, 20, 'touch');
    move(20, 30, 'touch');
    vi.advanceTimersByTime(state.settings.behaviour.longPressMs);
    move(20, 40, 'touch');
    expect(session.active).toBe(false);

    press('a', 20, 20, 'touch');
    vi.advanceTimersByTime(state.settings.behaviour.longPressMs);
    move(20, 20 + DRAG_START_PX, 'touch');
    expect(session.taskId).toBe('a');
  });
});

describe('the drag controller › where it drops', () => {
  it('on another board, at the place under the pointer: a manual board gets the neighbours', async () => {
    press('a', 20, 20);
    move(20, 30);
    // Home's strips sit at 0, 50, 100: y 60 is above m2's middle, so the gap goes between m1 and m2
    move(150, 60);
    expect(session.slot).toEqual({ boardId: 'home', index: 1 });
    expect(session.target).toBe('home');
    lift(150, 60);
    await flush();
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith({ kind: 'move', taskId: 'a', boardId: 'home', at: { afterId: 'm1', beforeId: 'm2' }, tucked: false });
    expectLetGo(session);
  });

  it('on a tucked header: into that board, and no gap shows meanwhile', async () => {
    press('a', 20, 20);
    move(20, 30);
    move(350, 10);
    expect(session.tucked).toBe('fin');
    expect(session.target).toBeNull();
    lift(350, 10);
    await flush();
    expect(onDrop).toHaveBeenCalledWith({ kind: 'move', taskId: 'a', boardId: 'fin', at: null, tucked: true });
    expectLetGo(session);
  });

  it('back on its own sorted board at another place: a sorted drop, which moves nothing', async () => {
    press('a', 20, 10);
    move(20, 20);
    // a's slot has collapsed: b is at 0–50 and c at 50–100, so y 60 is above c's middle, after b
    move(20, 60);
    expect(session.slot).toEqual({ boardId: 'ops', index: 1 });
    lift(20, 60);
    await flush();
    expect(onDrop).toHaveBeenCalledWith({ kind: 'sorted', taskId: 'a', boardId: 'ops', sortMode: 'eta', index: 1 });
  });

  it('back in its own place: nothing to do', async () => {
    press('a', 20, 10);
    move(20, 20);
    lift(20, 20);
    await flush();
    expect(onDrop).not.toHaveBeenCalled();
    expectLetGo(session);
  });

  it('between boards, the gap stays on the last board the pointer was over', async () => {
    press('a', 20, 20);
    move(20, 30);
    move(150, 110);
    move(250, 110);
    expect(session.slot).toEqual({ boardId: 'home', index: 2 });
    lift(250, 110);
    await flush();
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ kind: 'move', boardId: 'home', at: { afterId: 'm2', beforeId: 'm3' } }));
  });
});

describe('the drag controller › cancelling and letting go', () => {
  it('Escape cancels: nothing drops, the key goes no further, and the drag is cleared', async () => {
    press('a', 20, 20);
    move(20, 30);
    move(150, 60);
    const esc = key('Escape');
    expect(esc.defaultPrevented).toBe(true);
    await flush();
    expectLetGo(session);
    lift(150, 60);
    await flush();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('Escape with no drag under way is left to the page', () => {
    expect(key('Escape').defaultPrevented).toBe(false);
  });

  it('a cancelled pointer (the browser took it) ends the drag without a drop', async () => {
    press('a', 20, 20);
    move(20, 30);
    move(150, 60);
    lift(150, 60, 'pointercancel');
    await flush();
    expect(onDrop).not.toHaveBeenCalled();
    expectLetGo(session);
  });

  it('the window losing focus ends the drag without a drop', async () => {
    press('a', 20, 20);
    move(20, 30);
    window.dispatchEvent(new Event('blur'));
    await flush();
    expect(onDrop).not.toHaveBeenCalled();
    expectLetGo(session);
  });

  it('the click that ends a drag is swallowed; a later one is not', async () => {
    press('a', 20, 20);
    move(20, 30);
    move(150, 60);
    lift(150, 60);
    const right = new MouseEvent('click', { bubbles: true, cancelable: true });
    hit('a').dispatchEvent(right);
    expect(right.defaultPrevented).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    const later = new MouseEvent('click', { bubbles: true, cancelable: true });
    hit('a').dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it('destroy mid-drag takes the ghost and the session away, and the page no longer drags', () => {
    press('a', 20, 20);
    move(20, 30);
    expect(session.active).toBe(true);
    controller.destroy();
    expectLetGo(session);

    press('b', 20, 70);
    move(20, 90);
    move(150, 60);
    expect(session.active).toBe(false);
    expect(document.querySelector('.drag-layer')).toBeNull();
    expect(key('Escape').defaultPrevented).toBe(false);
  });
});
