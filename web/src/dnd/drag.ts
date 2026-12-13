/**
 * Drag and drop between boards (spec: Interaction), including onto tucked
 * standby headers.
 *
 * - **Start:** a mouse or pen drags once it has moved 6 px with the primary
 *   button down. Touch moves first scroll; once the long-press has fired (its
 *   menu opens), moving 6 px closes that menu and starts the drag.
 * - **While dragging:** a clone of the strip (the ghost) lifts from Level 1 to
 *   Level 4 and scales to 1.03; the strip's own slot collapses and a
 *   placeholder gap follows the pointer, the board under it showing the drop
 *   ring and wash. Board lists scroll near their top and bottom edges, the main
 *   boards near their sides. Resting on a tucked header for 600 ms springs it
 *   open; Escape cancels.
 * - **Drop:** through the move action (its Undo snackbar included): a manual
 *   board keeps the drop place, any other board sorts the task in. The strip
 *   settles from the ghost on a sampled spring (600 ms). A drop on a tucked
 *   header shrinks the ghost into it, which flashes and bumps its count. A drop
 *   within the same sorted board changes nothing and says so, offering Switch
 *   to manual. The click that ends a drag doesn't open the card.
 *
 * The keyboard way to move a task is the menu's "Move to…".
 */

import { tick } from 'svelte';
import type { Board, Id, SortMode, Task } from '@slipstream/shared';
import type { DropAt, TaskActions } from '../lib/actions.ts';
import type { AppState } from '../lib/state.svelte.ts';
import { SORT_LABELS } from '../board/sort.ts';
import { LONG_PRESS_SLOP_PX } from '../menu/longPress.ts';
import { easing, springEasing } from '../motion/tokens.ts';
import { drag as dragSession, type DragSession } from './session.svelte.ts';

/** How far a pressed mouse or pen (or a long-pressed finger) moves before it drags. */
export const DRAG_START_PX = 6;
/** How long the pointer rests on a tucked header before that board springs open. */
export const SPRING_OPEN_MS = 600;
/** The drop settle: a sampled spring. */
export const SPRING_MS = 600;
/** The key in a board's list that stands for the placeholder gap. */
export const PLACEHOLDER = 'ph';

const LIFT_MS = 220;
const LIFT_SCALE = 1.03;
const SHRINK_MS = 320;
const FLASH_DELAY_MS = 220;
const FLASH_MS = 900;
/** After a header springs open, its board has grown into place by then. */
const OPENED_MS = 470;
const EDGE_PX = 48;
/** The click that ends a drag comes this soon after the pointer lifts. */
const SWALLOW_MS = 150;

// ---- Where a drop goes (pure) ----

export interface ListRect {
  top: number;
  height: number;
}

/**
 * The index a drop at `y` takes among a list's strips (their layout boxes, top
 * to bottom): before the first strip whose middle is below the pointer.
 */
export function computeDropIndex(listRects: ListRect[], y: number): number {
  for (let i = 0; i < listRects.length; i++) {
    if (y < listRects[i].top + listRects[i].height / 2) return i;
  }
  return listRects.length;
}

/**
 * A board's list keys with the gap at `index` among the strips that stay: just
 * after the strip before it. The dragged strip keeps its key (it is hidden), so
 * its element survives the drag.
 */
export function withPlaceholder(keys: Id[], draggedId: Id | null, index: number): Id[] {
  const out: Id[] = [];
  let staying = 0;
  if (index <= 0) out.push(PLACEHOLDER);
  for (const key of keys) {
    out.push(key);
    if (key === draggedId) continue;
    staying++;
    if (staying === index) out.push(PLACEHOLDER);
  }
  if (index > staying) out.push(PLACEHOLDER);
  return out;
}

/**
 * The part of a board's order a task can't leave whatever its rank: pinned
 * tasks first, then (when the board puts them first) overdue ones.
 */
export function sortGroup(state: AppState, board: Board, now: number): (t: Task) => string {
  return (t) => `${t.pinned ? 1 : 0}${board.overdueFirst && state.attentionOf(t, now).level === 3 ? 1 : 0}`;
}

/**
 * The neighbours to place a task between, for a drop at `index` in a manual
 * board's `list` (display order, without the task). Only tasks of the task's
 * own group count, so a drop past the pinned tasks lands first among the rest.
 * Tasks never ranked can't be placed against; ranks out of order keep `after`.
 */
export function dropNeighbours(list: Task[], index: number, task: Task, groupOf: (t: Task) => string): DropAt {
  const group = groupOf(task);
  const peers: Task[] = [];
  let above = 0;
  list.forEach((t, i) => {
    if (!t.manualRank || groupOf(t) !== group) return;
    peers.push(t);
    if (i < index) above++;
  });
  const after = peers[above - 1];
  let before: Task | undefined = peers[above];
  if (after && before && !(after.manualRank < before.manualRank)) before = undefined;
  return { ...(after && { afterId: after.id }), ...(before && { beforeId: before.id }) };
}

export type DropPlan =
  | { kind: 'none' }
  | { kind: 'move'; taskId: Id; boardId: Id; at: DropAt | null; tucked: boolean }
  /** Dropped elsewhere on its own sorted board: it goes back; Switch to manual puts it under `anchorId`. */
  | { kind: 'sorted'; taskId: Id; boardId: Id; sortMode: SortMode; anchorId: Id | null };

export interface DropInput {
  task: Task;
  /** The board it was dropped on. */
  board: Board;
  /** That board's active tasks in display order, without the task. */
  list: Task[];
  /** Where in `list` it was dropped. */
  index: number;
  /** Where it was in that order before the drag, or -1 when it came from another board. */
  from: number;
  groupOf: (t: Task) => string;
  /** Dropped on the board's tucked header (at the end, as far as order goes). */
  tucked?: boolean;
}

/** What a drop does. */
export function planDrop({ task, board, list, index, from, groupOf, tucked = false }: DropInput): DropPlan {
  const same = task.boardId === board.id;
  if (same && index === from) return { kind: 'none' };
  const manual = board.sortMode === 'manual';
  if (same && !manual) {
    return { kind: 'sorted', taskId: task.id, boardId: board.id, sortMode: board.sortMode, anchorId: list[index - 1]?.id ?? null };
  }
  return { kind: 'move', taskId: task.id, boardId: board.id, at: manual ? dropNeighbours(list, index, task, groupOf) : null, tucked };
}

export interface DropDeps {
  state: AppState;
  actions: TaskActions;
  now: () => number;
}

/** Carry out a drop: a move through the move action, or the sorted board's snackbar. */
export function handleDrop(plan: DropPlan, deps: DropDeps): void {
  if (plan.kind === 'move') {
    void deps.actions.move(plan.taskId, plan.boardId, plan.at ?? undefined);
  } else if (plan.kind === 'sorted') {
    deps.state.toast(`This board sorts by ${SORT_LABELS[plan.sortMode]}`, {
      action: { label: 'Switch to manual', run: () => void switchToManual(plan, deps) },
    });
  }
}

/** Make the board manual (its current order is kept as ranked), then put the task under the task it was dropped under. */
async function switchToManual(plan: Extract<DropPlan, { kind: 'sorted' }>, { state, actions, now }: DropDeps) {
  await state.patchBoard(plan.boardId, { sortMode: 'manual' });
  const board = state.boards.find((b) => b.id === plan.boardId);
  const task = state.tasksById.get(plan.taskId);
  // The board refused (its snackbar says so), or the task went elsewhere meanwhile
  if (!board || board.sortMode !== 'manual' || !task || task.boardId !== board.id) return;
  const t = now();
  const list = state.boardView(board.id, t).active.filter((x) => x.id !== task.id);
  const anchor = plan.anchorId ? list.findIndex((x) => x.id === plan.anchorId) : -1;
  state.toast(`${board.name} now sorts by manual order`);
  if (plan.anchorId && anchor < 0) return;
  await actions.move(task.id, board.id, dropNeighbours(list, anchor + 1, task, sortGroup(state, board, t)));
}

// ---- The pointer side ----

export interface DragOptions {
  state: AppState;
  /** Carry out a drop (see `handleDrop`). */
  onDrop: (plan: DropPlan) => void;
  now: () => number;
  reduced: () => boolean;
  /** Close the task menu a long-press opened, as the drag takes over from it. */
  closeMenu?: () => void;
  /** Open a tucked standby board: the pointer rested on its header. */
  springOpen?: (boardId: Id) => void;
  session?: DragSession;
  doc?: Document;
}

interface Press {
  pointerId: number;
  type: string;
  id: Id;
  strip: HTMLElement;
  x0: number;
  y0: number;
  x: number;
  y: number;
  /** It drags once it moves: a mouse or pen at once, a finger after the long-press. */
  armed: boolean;
  /** The long-press fired, so its menu may be open. */
  held: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

interface Live {
  pointerId: number;
  id: Id;
  layer: HTMLElement;
  ghost: HTMLElement;
  /** The pointer's offset in the strip. */
  ox: number;
  oy: number;
  x: number;
  y: number;
  /** The tucked header being rested on, and its timer. */
  tucked: Id | null;
  tuckTimer: ReturnType<typeof setTimeout> | null;
  /** Where a header last sprang open: headers there don't count until the pointer moves on. */
  quietAt: { x: number; y: number } | null;
  opened: ReturnType<typeof setTimeout> | null;
  scrollEl: HTMLElement | null;
  raf: number;
}

const cssVar = (doc: Document, name: string) => getComputedStyle(doc.documentElement).getPropertyValue(name).trim();

/** Install the drag handlers on the document; `destroy` removes them. */
export function createDragController(options: DragOptions): { destroy(): void } {
  const { state, onDrop, now, reduced } = options;
  const session = options.session ?? dragSession;
  const doc = options.doc ?? document;
  const win = doc.defaultView ?? window;

  let press: Press | null = null;
  let live: Live | null = null;
  let swallowUntil = 0;

  function cancelPress() {
    if (press?.timer) clearTimeout(press.timer);
    press = null;
  }

  // ---- Press ----

  const onPointerDown = (e: PointerEvent) => {
    if (live || !e.isPrimary || e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    // Links, the strip's other controls, and anything in an open card are their own
    if (!target || target.closest('a, input, textarea, select, button:not(.t-hit), .xo')) return;
    const strip = target.closest<HTMLElement>('.task[data-id]');
    if (!strip?.closest('.task-list[data-list="active"]') || !state.tasksById.has(strip.dataset.id!)) return;
    cancelPress();
    const p: Press = {
      pointerId: e.pointerId,
      type: e.pointerType,
      id: strip.dataset.id!,
      strip,
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      armed: e.pointerType !== 'touch',
      held: false,
      timer: null,
    };
    if (e.pointerType !== 'mouse') {
      // The same wait as the long-press menu; from where the pointer is then, a move drags
      p.timer = setTimeout(() => {
        p.timer = null;
        p.held = p.armed = true;
        p.x0 = p.x;
        p.y0 = p.y;
      }, state.settings.behaviour.longPressMs);
    }
    press = p;
  };

  const onPointerMove = (e: PointerEvent) => {
    if (live) {
      if (e.pointerId === live.pointerId) track(e.clientX, e.clientY);
      return;
    }
    const p = press;
    if (!p || e.pointerId !== p.pointerId) return;
    // The button went up somewhere this page didn't hear
    if (p.type === 'mouse' && !(e.buttons & 1)) return cancelPress();
    p.x = e.clientX;
    p.y = e.clientY;
    const moved = Math.hypot(p.x - p.x0, p.y - p.y0);
    if (!p.armed) {
      // A finger moving before the long-press is a scroll
      if (moved > LONG_PRESS_SLOP_PX) cancelPress();
      return;
    }
    if (moved >= DRAG_START_PX) start(p);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (live && e.pointerId === live.pointerId) void end(e.type === 'pointercancel');
    else if (press && e.pointerId === press.pointerId) cancelPress();
  };

  // A finger that long-pressed and now drags must not scroll the page
  const onTouchMove = (e: TouchEvent) => {
    if (live || press?.held) e.preventDefault();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!live || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    void end(true);
  };

  const onClick = (e: MouseEvent) => {
    if (performance.now() > swallowUntil) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onContextMenu = (e: MouseEvent) => {
    if (!live) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onDragStart = (e: DragEvent) => {
    if (press || live) e.preventDefault();
  };

  const onBlur = () => {
    if (live) void end(true);
    cancelPress();
  };

  // ---- Lift ----

  function makeGhost(strip: HTMLElement, boardEl: HTMLElement, r: DOMRect) {
    // The layer answers the strip's container queries with the board's width, and carries its density
    const layer = doc.createElement('div');
    layer.className = 'drag-layer';
    const scope = strip.closest<HTMLElement>('[data-density]');
    if (scope?.dataset.density) layer.dataset.density = scope.dataset.density;
    if (scope?.dataset.motion) layer.dataset.motion = scope.dataset.motion;
    layer.style.width = `${boardEl.getBoundingClientRect().width}px`;

    const ghost = strip.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('data-id');
    for (const el of Array.from(ghost.querySelectorAll('[id]'))) el.removeAttribute('id');
    ghost.classList.remove('sl', 'is-lifting', 'is-settling');
    ghost.classList.add('drag-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    layer.appendChild(ghost);
    doc.body.appendChild(layer);
    return { layer, ghost };
  }

  function start(p: Press) {
    const boardEl = p.strip.closest<HTMLElement>('.board[data-board-id]');
    const boardId = boardEl?.dataset.boardId;
    const index = boardId ? state.boardView(boardId, now()).active.findIndex((t) => t.id === p.id) : -1;
    if (!boardEl || !boardId || index < 0 || !p.strip.isConnected) return cancelPress();
    const held = p.held;
    cancelPress();
    if (held) options.closeMenu?.();

    const r = p.strip.getBoundingClientRect();
    const { layer, ghost } = makeGhost(p.strip, boardEl, r);
    live = {
      pointerId: p.pointerId,
      id: p.id,
      layer,
      ghost,
      ox: p.x - r.left,
      oy: p.y - r.top,
      x: p.x,
      y: p.y,
      tucked: null,
      tuckTimer: null,
      quietAt: null,
      opened: null,
      scrollEl: null,
      raf: 0,
    };
    session.start(p.id, r.height, { boardId, index });
    doc.body.classList.add('is-dragging');
    doc.getSelection()?.removeAllRanges();

    if (!reduced()) {
      ghost.animate([{ transform: 'scale(1)' }, { transform: `scale(${LIFT_SCALE})` }], {
        duration: LIFT_MS,
        easing: easing.emphasized,
        fill: 'forwards',
      });
    }
    // Level 1 at pickup, rising to Level 4 (a CSS transition)
    win.requestAnimationFrame(() => ghost.classList.add('is-up'));
    live.raf = win.requestAnimationFrame(scrollLoop);
    track(p.x, p.y);
  }

  // ---- Move ----

  function track(x: number, y: number) {
    const d = live;
    if (!d) return;
    d.x = x;
    d.y = y;
    d.ghost.style.left = `${x - d.ox}px`;
    d.ghost.style.top = `${y - d.oy}px`;

    if (d.quietAt && Math.hypot(x - d.quietAt.x, y - d.quietAt.y) > LONG_PRESS_SLOP_PX) d.quietAt = null;
    const hit = doc.elementFromPoint(x, y);
    const header = hit?.closest<HTMLElement>('.sb-tucked[data-board-id]');
    if (header) {
      if (!d.quietAt) overTucked(d, header.dataset.boardId!);
      d.scrollEl = null;
      return;
    }
    leaveTucked(d);
    const boardEl = hit?.closest<HTMLElement>('.board[data-board-id]');
    if (boardEl) place(boardEl, y);
    d.scrollEl = boardEl?.querySelector<HTMLElement>('.board-body') ?? null;
  }

  /** Put the gap where the pointer is on this board: by the layout boxes of its strips (not their animated ones). */
  function place(boardEl: HTMLElement, y: number) {
    const list = boardEl.querySelector<HTMLElement>('.task-list[data-list="active"]');
    let index = 0;
    if (list) {
      const top = list.getBoundingClientRect().top;
      const rects = Array.from(list.children)
        .filter((li): li is HTMLElement => li instanceof HTMLElement && !li.matches('.task-ph, .is-drag-src'))
        .map((li) => ({ top: top + li.offsetTop, height: li.offsetHeight }));
      index = computeDropIndex(rects, y);
    }
    session.place({ boardId: boardEl.dataset.boardId!, index });
  }

  function overTucked(d: Live, boardId: Id) {
    if (d.tucked === boardId) return;
    leaveTucked(d);
    d.tucked = boardId;
    session.tucked = boardId;
    d.tuckTimer = setTimeout(() => {
      if (live !== d || d.tucked !== boardId) return;
      leaveTucked(d);
      // The gap stays away until the pointer is over a board again
      session.place(null);
      d.quietAt = { x: d.x, y: d.y };
      options.springOpen?.(boardId);
      // Once the board has grown in, a pointer resting on it gets the gap
      d.opened = setTimeout(() => {
        if (live === d) track(d.x, d.y);
      }, OPENED_MS);
    }, SPRING_OPEN_MS);
  }

  function leaveTucked(d: Live) {
    if (!d.tucked) return;
    if (d.tuckTimer) clearTimeout(d.tuckTimer);
    d.tuckTimer = null;
    d.tucked = null;
    session.tucked = null;
  }

  function scrollLoop() {
    const d = live;
    if (!d) return;
    const speed = (into: number) => Math.ceil(into / 4);
    const list = d.scrollEl;
    if (list) {
      const r = list.getBoundingClientRect();
      const v = d.y < r.top + EDGE_PX ? -speed(r.top + EDGE_PX - d.y) : d.y > r.bottom - EDGE_PX ? speed(d.y - r.bottom + EDGE_PX) : 0;
      const was = list.scrollTop;
      if (v) list.scrollTop += v;
      const boardEl = list.closest<HTMLElement>('.board[data-board-id]');
      if (list.scrollTop !== was && boardEl) place(boardEl, d.y);
    }
    // The main boards scroll sideways when there are more than fit
    const area = doc.querySelector<HTMLElement>('.boards');
    if (area && area.scrollWidth > area.clientWidth) {
      const r = area.getBoundingClientRect();
      if (d.y >= r.top && d.y <= r.bottom) {
        const h = d.x < r.left + EDGE_PX ? -speed(r.left + EDGE_PX - d.x) : d.x > r.right - EDGE_PX ? speed(d.x - r.right + EDGE_PX) : 0;
        const was = area.scrollLeft;
        if (h) area.scrollLeft += h;
        if (area.scrollLeft !== was) track(d.x, d.y);
      }
    }
    d.raf = win.requestAnimationFrame(scrollLoop);
  }

  // ---- Drop ----

  function planFor(): DropPlan {
    const task = live ? state.tasksById.get(live.id) : undefined;
    const tucked = session.tucked;
    const slot = tucked ? null : session.slot;
    const board = state.boards.find((b) => b.id === (tucked ?? slot?.boardId));
    if (!task || !board || (tucked && task.boardId === board.id)) return { kind: 'none' };
    const t = now();
    const full = state.boardView(board.id, t).active;
    const list = full.filter((x) => x.id !== task.id);
    return planDrop({
      task,
      board,
      list,
      index: tucked ? list.length : slot!.index,
      from: full.findIndex((x) => x.id === task.id),
      groupOf: sortGroup(state, board, t),
      tucked: !!tucked,
    });
  }

  async function end(cancel: boolean) {
    const d = live;
    if (!d) return;
    const plan = cancel ? ({ kind: 'none' } as const) : planFor();
    live = null;
    win.cancelAnimationFrame(d.raf);
    if (d.tuckTimer) clearTimeout(d.tuckTimer);
    if (d.opened) clearTimeout(d.opened);
    swallowUntil = performance.now() + SWALLOW_MS;
    doc.body.classList.remove('is-dragging');
    const from = d.ghost.getBoundingClientRect();
    const still = reduced();

    // The move shows at once (optimistic), in the same render that takes the gap away
    if (plan.kind !== 'none') onDrop(plan);
    session.clear();

    if (plan.kind === 'move' && plan.tucked) {
      shrinkInto(d, plan.boardId, from, still);
      return;
    }
    await tick();
    // Into its new place, or back to its old one
    const el = doc.querySelector<HTMLElement>(`.task[data-id="${CSS.escape(d.id)}"]`);
    if (el && !still) settle(el, from);
    d.layer.remove();
  }

  /** The dropped strip springs from where the ghost was into its slot. */
  function settle(el: HTMLElement, from: DOMRect) {
    const to = el.getBoundingClientRect();
    el.classList.add('is-settling');
    el.animate(
      [
        { transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${LIFT_SCALE})` },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      { duration: SPRING_MS, easing: springEasing(SPRING_MS) }
    );
    setTimeout(() => el.classList.remove('is-settling'), SPRING_MS - 120);
  }

  /** Dropped on a tucked header: the ghost shrinks into it, which then flashes and bumps its count. */
  function shrinkInto(d: Live, boardId: Id, from: DOMRect, still: boolean) {
    const header = doc.querySelector<HTMLElement>(`.sb-tucked[data-board-id="${CSS.escape(boardId)}"]`);
    if (still || !header) {
      d.layer.remove();
      return;
    }
    const h = header.getBoundingClientRect();
    const dx = h.left + h.width / 2 - (from.left + from.width / 2);
    const dy = h.top + h.height / 2 - (from.top + from.height / 2);
    const shrink = d.ghost.animate(
      [
        { transform: `scale(${LIFT_SCALE})`, opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0 },
      ],
      { duration: SHRINK_MS, easing: easing.emphasizedAccelerate, fill: 'forwards' }
    );
    const gone = () => d.layer.remove();
    shrink.finished.then(gone, gone);
    setTimeout(() => flash(boardId), FLASH_DELAY_MS);
  }

  function flash(boardId: Id) {
    const header = doc.querySelector<HTMLElement>(`.sb-tucked[data-board-id="${CSS.escape(boardId)}"]`);
    if (!header) return;
    const tint = cssVar(doc, '--md-sys-color-primary-container');
    header.animate(
      [{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.35 }, { backgroundColor: cssVar(doc, '--board-bg') }],
      { duration: FLASH_MS, easing: 'linear' }
    );
    header.querySelector('.bh-count')?.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.6)', color: cssVar(doc, '--md-sys-color-primary') }, { transform: 'scale(1)' }],
      { duration: SPRING_MS, easing: 'ease-out' }
    );
  }

  doc.addEventListener('pointerdown', onPointerDown);
  doc.addEventListener('pointermove', onPointerMove, { passive: true });
  doc.addEventListener('pointerup', onPointerUp);
  doc.addEventListener('pointercancel', onPointerUp);
  doc.addEventListener('touchmove', onTouchMove, { passive: false });
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('contextmenu', onContextMenu, true);
  doc.addEventListener('dragstart', onDragStart);
  win.addEventListener('keydown', onKeyDown, true);
  win.addEventListener('blur', onBlur);

  return {
    destroy() {
      if (live) {
        win.cancelAnimationFrame(live.raf);
        if (live.tuckTimer) clearTimeout(live.tuckTimer);
        if (live.opened) clearTimeout(live.opened);
        live.layer.remove();
        live = null;
        session.clear();
        doc.body.classList.remove('is-dragging');
      }
      cancelPress();
      doc.removeEventListener('pointerdown', onPointerDown);
      doc.removeEventListener('pointermove', onPointerMove);
      doc.removeEventListener('pointerup', onPointerUp);
      doc.removeEventListener('pointercancel', onPointerUp);
      doc.removeEventListener('touchmove', onTouchMove);
      doc.removeEventListener('click', onClick, true);
      doc.removeEventListener('contextmenu', onContextMenu, true);
      doc.removeEventListener('dragstart', onDragStart);
      win.removeEventListener('keydown', onKeyDown, true);
      win.removeEventListener('blur', onBlur);
    },
  };
}
