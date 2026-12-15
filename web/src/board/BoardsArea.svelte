<!--
  The main boards, side by side and full height. One to four columns follow the
  window width; more boards than columns scroll sideways, snapping to a board.
  A side with boards out of view fades at its edge and gets a button that
  names the nearest one (overflow.ts) and scrolls it in. While the boards
  don't all fit, the switcher above them (BoardSwitcher) names every one and
  marks those in view, from the same measurement. The chips, the edge buttons
  and the keys (`[` `]`, Shift+1–9, boardNav.ts) all bring a board in through
  `go`, by the shortest scroll.
-->
<script lang="ts">
  import type { Id } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { motion } from '../motion/motion.svelte.ts';
  import Icon from '../ui/Icon.svelte';
  import Board from './Board.svelte';
  import BoardSwitcher from './BoardSwitcher.svelte';
  import { provideBoardNav, type BoardJump, type BoardShortcut } from './boardNav.ts';
  import { edgeLabel, inView, offBoards, revealDelta, type Edge, type Span } from './overflow.ts';
  import type { ClockOpts } from './when.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state: app, time }: Props = $props();

  const reduced = $derived(motion.reduced);

  const clock = $derived<ClockOpts>({
    tz: app.settings.display.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    hour12: app.settings.display.clock.hour12,
  });

  const mainBoards = $derived(
    app.boards.filter((b) => b.placement === 'main').sort((a, b) => a.position - b.position)
  );

  // ---- Boards out of view ----
  let row = $state<HTMLDivElement>();
  let before = $state<Edge | null>(null);
  let after = $state<Edge | null>(null);
  const off = $derived(before && after ? 'both' : before ? 'before' : after ? 'after' : undefined);

  /** The boards in view (by id), and whether the row overflows: then the switcher shows. */
  let seen = $state<ReadonlySet<Id>>(new Set());
  let overflows = $state(false);

  const boardEls = () => (row ? Array.from(row.querySelectorAll<HTMLElement>(':scope > .board')) : []);

  function measure() {
    if (!row) return;
    const view = row.getBoundingClientRect();
    const els = boardEls();
    const boards = els.map((el) => {
      const r = el.getBoundingClientRect();
      return { name: el.querySelector('.bh-name')?.textContent?.trim() ?? '', left: r.left, right: r.right };
    });
    const next = offBoards(boards, { left: view.left, right: view.right });
    if (next.before?.name !== before?.name || next.before?.count !== before?.count) before = next.before;
    if (next.after?.name !== after?.name || next.after?.count !== after?.count) after = next.after;
    const shown = inView(boards, view);
    const ids = els.filter((_, i) => shown[i]).map((el) => el.dataset.boardId as Id);
    if (ids.length !== seen.size || ids.some((id) => !seen.has(id))) seen = new Set(ids);
    // Overflow, not the edge buttons' rule: with one board more than columns, every middle is in view for 16 px of scroll
    const o = row.scrollWidth > row.clientWidth + 1;
    if (o !== overflows) overflows = o;
  }

  $effect(() => {
    if (!row) return;
    // Board names and the number of boards change what is out of view
    void mainBoards.map((b) => b.name).join();
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(row);
    return () => ro.disconnect();
  });

  // ---- Bringing a board into view ----
  /** The scroll position a smooth scroll is heading for: a second step counts from there. */
  let pending: number | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  /** The boards' inline padding, which their snap points keep clear. */
  const PAD = 16;

  const mid = (b: Span) => (b.left + b.right) / 2;

  /** Bring a board in by the shortest scroll: board N, or the nearest one out of view on a side. */
  function go(to: BoardShortcut, focusedBoard: HTMLElement | null): BoardJump | null {
    const els = boardEls();
    if (!row || !els.length) return null;
    const at = pending ?? row.scrollLeft;
    const shift = at - row.scrollLeft;
    const v = row.getBoundingClientRect();
    const spans = els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - shift, right: r.right - shift };
    });
    let index: number;
    if (to.kind === 'board') index = to.index;
    else if (to.dir === 1) index = spans.findIndex((b) => mid(b) > v.right);
    else index = spans.findLastIndex((b) => mid(b) < v.left);
    if (index < 0 || index >= els.length) return null;

    const left = Math.min(Math.max(at + revealDelta(spans[index], v, PAD), 0), row.scrollWidth - row.clientWidth);
    const f = focusedBoard ? els.indexOf(focusedBoard) : -1;
    const keepsFocus = f < 0 || (mid(spans[f]) - (left - at) >= v.left && mid(spans[f]) - (left - at) <= v.right);
    if (left !== row.scrollLeft) {
      clearTimeout(pendingTimer);
      if (reduced) {
        pending = null;
        row.scrollTo({ left, behavior: 'instant' });
      } else {
        pending = left;
        row.scrollTo({ left, behavior: 'smooth' });
        // Where scrollend doesn't fire, a step after this one counts from the row as it is
        pendingTimer = setTimeout(() => (pending = null), 1000);
      }
    }
    return { board: els[index], keepsFocus };
  }

  function scrolled() {
    pending = null;
    clearTimeout(pendingTimer);
    measure();
  }

  $effect(() => provideBoardNav(go));
</script>

<div class="boards-area" data-off={off}>
  {#if overflows}
    <BoardSwitcher boards={mainBoards} {seen} state={app} now={time.now} {reduced} onpick={(index) => go({ kind: 'board', index }, null)} />
  {/if}
  <div class="boards-view">
    <div
      bind:this={row}
      class="boards"
      data-density={app.settings.display.density}
      style:--n={Math.max(1, mainBoards.length)}
      onscroll={measure}
      onscrollend={scrolled}
    >
      {#each mainBoards as board (board.id)}
        <Board {board} state={app} now={time.now} {clock} {reduced} />
      {/each}
    </div>
    {#if before}
      <button type="button" class="edge edge-l sl" aria-label={edgeLabel(before, 'before')} title={edgeLabel(before, 'before')} onclick={() => go({ kind: 'boardStep', dir: -1 }, null)}>
        <Icon name="keyboard_arrow_left" size={24} />
      </button>
    {/if}
    {#if after}
      <button type="button" class="edge edge-r sl" aria-label={edgeLabel(after, 'after')} title={edgeLabel(after, 'after')} onclick={() => go({ kind: 'boardStep', dir: 1 }, null)}>
        <Icon name="keyboard_arrow_right" size={24} />
      </button>
    {/if}
  </div>
</div>

<style>
  /* The switcher's row (only while the boards overflow), then the boards */
  .boards-area {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 0;
  }

  /* The boards and their edge buttons, which stay centred on the boards */
  .boards-view {
    grid-row: 2;
    position: relative;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
  }

  .boards {
    /* Columns by width: 1 below 848px, 2 below 1264px, 3 below 1680px, else 4 */
    --cols: 1;
    --c: min(var(--n), var(--cols));
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: calc((100% - (var(--c) - 1) * 16px) / var(--c));
    grid-template-rows: minmax(0, 1fr);
    gap: 16px;
    min-height: 0;
    padding: 4px 16px 12px;
    overflow-x: auto;
    overflow-y: hidden;
    scroll-snap-type: x mandatory;
    scroll-padding-inline: 16px;
    overscroll-behavior-x: contain;
  }

  @media (min-width: 848px) {
    .boards {
      --cols: 2;
    }
  }

  @media (min-width: 1264px) {
    .boards {
      --cols: 3;
    }
  }

  @media (min-width: 1680px) {
    .boards {
      --cols: 4;
    }
  }

  /* The right-hand board's list scrolls clear of the New task FAB */
  .boards > :global(.board:last-child) :global(.board-body) {
    padding-bottom: 84px;
  }

  /* Small sideways steps while a task is dragged near an edge must not snap back */
  :global(body.is-dragging) .boards {
    scroll-snap-type: none;
  }

  /* A side with boards out of view fades out over its last 40 px, under the edge button */
  [data-off='after'] .boards {
    mask-image: linear-gradient(to right, #000 calc(100% - 40px), transparent);
  }

  [data-off='before'] .boards {
    mask-image: linear-gradient(to left, #000 calc(100% - 40px), transparent);
  }

  [data-off='both'] .boards {
    mask-image: linear-gradient(to right, transparent, #000 40px, #000 calc(100% - 40px), transparent);
  }

  /* The edge buttons: tonal, floating over the faded edge, vertically centred */
  .edge {
    position: absolute;
    top: 50%;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    margin-top: -20px;
    padding: 0;
    border: 0;
    border-radius: var(--shape-full);
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
    box-shadow: var(--elev-3);
    cursor: pointer;
    --sl-c: var(--md-sys-color-on-secondary-container);
  }

  .edge-l {
    left: 4px;
  }

  .edge-r {
    right: 4px;
  }

  :global(body.is-dragging) .edge {
    visibility: hidden;
  }
</style>
