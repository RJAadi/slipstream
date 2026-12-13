<!--
  One board, main or an open standby one: header, holding stack, the sorted
  task list, landed tasks. The list scrolls inside the board; edge markers
  point at tasks that need attention and are scrolled out of view. While a
  task is dragged over it, the board shows the drop ring and wash and a gap
  where the task would land (dnd/drag.ts); the dragged strip's own slot
  collapses meanwhile.
-->
<script lang="ts">
  import type { Board, Id, Level, SortMode, Task } from '@slipstream/shared';
  import { effective } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import { api } from '../lib/api.ts';
  import { reorder } from '../motion/flip.ts';
  import { withPlaceholder } from '../dnd/plan.ts';
  import { drag } from '../dnd/session.svelte.ts';
  import Icon from '../ui/Icon.svelte';
  import BoardHeader from './BoardHeader.svelte';
  import HoldingStack from './HoldingStack.svelte';
  import LandedSection from './LandedSection.svelte';
  import TaskStrip from './TaskStrip.svelte';
  import type { StripContext } from './context.ts';
  import { boardSummary, type ClockOpts } from './when.ts';
  import { isOnlyMain } from '../settings/mainBoard.ts';

  interface Props {
    board: Board;
    state: AppState;
    now: number;
    clock: ClockOpts;
    reduced: boolean;
    /** An open standby board: it can be tucked away again. */
    ontuck?: () => void;
  }

  let { board, state: app, now, clock, reduced, ontuck }: Props = $props();

  const SORT_WORDS: Record<SortMode, string> = {
    eta: 'ETA',
    priority: 'priority',
    blend: 'ETA + priority',
    manual: 'manual order',
  };
  const ATTENTION_WORDS = ['', 'due soon', 'alert', 'overdue'] as const;
  const SIDES = ['above', 'below'] as const;
  /** Neighbours make room for a dragged task faster than a re-sort moves them. */
  const DRAG_FLIP_MS = 240;

  const view = $derived(app.boardView(board.id, now));
  const landed = $derived(
    [...view.landed].sort((a, b) => Date.parse(b.landedAt ?? '') - Date.parse(a.landedAt ?? ''))
  );
  const isEmpty = $derived(!view.active.length && !view.holding.length && !view.landed.length);

  // ---- Drag and drop: the gap where a dragged task would land, as a row of the list ----

  const dropTarget = $derived(drag.target === board.id);
  const rows = $derived.by(() => {
    const byId = new Map(view.active.map((t) => [t.id, t]));
    const keys = view.active.map((t) => t.id);
    const placed = dropTarget && drag.slot ? withPlaceholder(keys, drag.taskId, drag.slot.index) : keys;
    return placed.map((key) => ({ key, task: byId.get(key) ?? null }));
  });
  const lingerMs = $derived(board.landedLingerMs ?? app.settings.cleanup.landedLingerMs);

  function dueSoonWindow(task: Task): number {
    return effective(task, board, app.settings).dueSoonWindowMs;
  }

  const levels = $derived(new Map(view.active.map((t) => [t.id, app.attentionOf(t, now)])));
  const summary = $derived(boardSummary(view.active, now, dueSoonWindow));

  const ctx = $derived<StripContext>({
    sectorsById: app.sectorsById,
    fieldsById: app.fieldsById,
    faceFields: board.faceFields,
    now,
    clock,
    reduced,
  });

  function sort(mode: SortMode) {
    if (mode === board.sortMode) return;
    const said = `${board.name} now sorts by ${SORT_WORDS[mode]}`;
    if (mode === 'manual') {
      // Manual starts from the order on screen, so nothing jumps
      void app.setManualOrder(board.id, view.active.map((t) => t.id)).then((ok) => ok && app.toast(said));
      return;
    }
    app.patchBoard(board.id, { sortMode: mode });
    app.toast(said);
  }

  function place(placement: Board['placement']) {
    app.patchBoard(board.id, { placement });
    app.toast(placement === 'standby' ? `${board.name} moved to standby` : `${board.name} is on main`);
  }

  let loadingDemo = $state(false);
  async function loadDemo() {
    loadingDemo = true;
    try {
      await api.demo.load();
      // The server also announces a reset; reloading here keeps the board right if that is missed
      app.reload(await api.bootstrap.get());
    } catch {
      app.toast('Couldn’t load the demo tasks');
    } finally {
      loadingDemo = false;
    }
  }

  // ---- Scroll edges: fades on the clipped side, markers for attention scrolled out of view ----

  let body = $state<HTMLElement>();
  let content = $state<HTMLElement>();
  let fadeTop = $state(false);
  let fadeBottom = $state(false);
  /** Active strips that are mostly out of view, and on which side. */
  let hidden = $state<Record<Id, 'above' | 'below'>>({});

  function updateFades() {
    if (!body) return;
    fadeTop = body.scrollTop > 2;
    fadeBottom = body.scrollTop + body.clientHeight < body.scrollHeight - 2;
  }

  $effect(() => {
    if (!body || !content) return;
    const ro = new ResizeObserver(updateFades);
    ro.observe(body);
    ro.observe(content);
    return () => ro.disconnect();
  });

  let observer: IntersectionObserver | null = null;

  function onEntries(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      const id = (entry.target as HTMLElement).dataset.taskId!;
      if (entry.intersectionRatio >= 0.5) delete hidden[id];
      else hidden[id] = entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) ? 'above' : 'below';
    }
  }

  /** Watch one active strip (not the drop gap); the observer's root is the board's scroll area, minus the fades. */
  function watch(node: HTMLElement, id: Id | null) {
    if (id === null) return;
    observer ??= new IntersectionObserver(onEntries, {
      root: node.closest('.board-body'),
      rootMargin: '-28px 0px -36px 0px',
      threshold: [0, 0.5, 1],
    });
    node.dataset.taskId = id;
    observer.observe(node);
    return {
      destroy() {
        observer?.unobserve(node);
        delete hidden[id];
      },
    };
  }

  $effect(() => () => observer?.disconnect());

  /** A side's marker names its most urgent level and how many hidden tasks are at it. */
  type Marker = { count: number; level: Level; pulsing: boolean; target: Id };
  const markers = $derived.by(() => {
    const out: { above: Marker | null; below: Marker | null } = { above: null, below: null };
    for (const task of view.active) {
      // The dragged strip is out of the list for now
      if (task.id === drag.taskId) continue;
      const side = hidden[task.id];
      const att = levels.get(task.id);
      if (!side || !att || att.level < 1) continue;
      const m = out[side];
      if (!m || att.level > m.level) {
        out[side] = { count: 1, level: att.level, pulsing: att.pulsing, target: task.id };
      } else if (att.level === m.level) {
        m.count++;
        m.pulsing ||= att.pulsing;
        // Above, the nearest task is the last one in list order; below, the first
        if (side === 'above') m.target = task.id;
      }
    }
    return out;
  });

  function reveal(id: Id) {
    body
      ?.querySelector(`[data-task-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }
</script>

<section
  class="board"
  class:is-standby={!!ontuck}
  class:is-drop-target={dropTarget}
  data-board-id={board.id}
  aria-labelledby="bh-{board.id}"
>
  <BoardHeader {board} {summary} {now} {clock} {reduced} onlyMain={isOnlyMain(board, app.boards)} onsort={sort} onplacement={place} {ontuck} />

  <div class="board-scroll">
    <div
      bind:this={body}
      class="board-body"
      class:fade-t={fadeTop}
      class:fade-b={fadeBottom}
      onscroll={updateFades}
    >
      <div class="board-content" bind:this={content}>
        <HoldingStack tasks={view.holding} boardId={board.id} {ctx} />

        {#if isEmpty && !dropTarget}
          <div class="empty-note">
            <p>No tasks yet — press <kbd>N</kbd> or use <b>New task</b></p>
            {#if !app.settings.onboarding?.demoLoaded}
              <button type="button" class="btn-text" disabled={loadingDemo} onclick={loadDemo}>Load demo tasks</button>
            {/if}
          </div>
        {:else}
          <ol class="task-list" data-list="active" role="list" aria-label="{board.name} tasks">
            {#each rows as row (row.key)}
              <li
                animate:reorder={{ reduced, duration: drag.active ? DRAG_FLIP_MS : undefined }}
                class:task-ph={!row.task}
                class:is-drag-src={!!row.task && row.task.id === drag.taskId}
                style:height={row.task ? null : `${drag.height}px`}
                aria-hidden={row.task ? null : 'true'}
                use:watch={row.task?.id ?? null}
              >
                {#if row.task}
                  {@const task = row.task}
                  {@const att = levels.get(task.id) ?? { level: 0 as Level, pulsing: false }}
                  <TaskStrip
                    {task}
                    sector={task.sectorId ? app.sectorsById.get(task.sectorId) : undefined}
                    faceFields={board.faceFields}
                    fields={app.fieldsById}
                    {now}
                    level={att.level}
                    pulsing={att.pulsing}
                    {clock}
                  />
                {/if}
              </li>
            {/each}
          </ol>
        {/if}

        <LandedSection tasks={landed} {lingerMs} {ctx} />
      </div>
    </div>

    {#each SIDES as side (side)}
      {@const m = markers[side]}
      {#if m}
        <button
          type="button"
          class="edge"
          data-side={side}
          data-level={m.level}
          data-pulsing={m.pulsing && !reduced ? '' : null}
          aria-label="Show {m.count} {ATTENTION_WORDS[m.level]} {m.count === 1 ? 'task' : 'tasks'} {side}"
          onclick={() => reveal(m.target)}
        >
          <Icon name={side === 'above' ? 'keyboard_arrow_up' : 'keyboard_arrow_down'} size={18} />
          {m.count}
          {ATTENTION_WORDS[m.level]}
        </button>
      {/if}
    {/each}
  </div>
</section>

<style>
  .board {
    container: bd / inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-radius: var(--shape-xl);
    background: var(--board-bg);
    scroll-snap-align: start;
    transition:
      background-color var(--dur-medium2) var(--ease-standard),
      box-shadow var(--dur-short4) var(--ease-standard);
  }

  /* The board under a dragged task: an inset primary ring and a light primary wash */
  .board.is-drop-target {
    box-shadow: inset 0 0 0 2px var(--md-sys-color-primary);
  }

  .board.is-drop-target .board-body {
    background-color: color-mix(in srgb, var(--md-sys-color-primary-container) 35%, transparent);
  }

  .board-scroll {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .board-body {
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding: 2px 10px 12px;
    border-radius: 0 0 var(--shape-xl) var(--shape-xl);
    overscroll-behavior: contain;
    transition: background-color var(--dur-short4) var(--ease-standard);
  }

  /* Clipped lists fade at the edge, so they read as scrollable */
  .board-body.fade-b {
    mask-image: linear-gradient(#000 calc(100% - 36px), transparent);
  }

  .board-body.fade-t {
    mask-image: linear-gradient(transparent, #000 28px);
  }

  .board-body.fade-t.fade-b {
    mask-image: linear-gradient(transparent, #000 28px, #000 calc(100% - 36px), transparent);
  }

  .board-content {
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }

  .task-list {
    position: relative;
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    gap: var(--list-gap, 8px);
    min-height: 84px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .task-list > li {
    flex: none;
  }

  /* The dragged strip's slot collapses; the gap shows where it would land */
  .task-list > li.is-drag-src {
    display: none;
  }

  .task-list > li.task-ph {
    border-radius: var(--shape-lg);
    background: color-mix(in srgb, var(--md-sys-color-primary-container) 55%, transparent);
    outline: 2px dashed color-mix(in srgb, var(--md-sys-color-primary) 60%, transparent);
    outline-offset: -2px;
  }

  .empty-note {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 18px 12px;
    color: var(--md-sys-color-on-surface-3);
    font: 400 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    text-align: center;
  }

  .empty-note p {
    margin: 0;
  }

  .empty-note kbd {
    padding: 1px 6px;
    border-radius: var(--shape-xs);
    background: var(--md-sys-color-surface-container);
    font: 500 calc(11px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
  }

  .empty-note b {
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
  }

  .btn-text {
    display: inline-flex;
    align-items: center;
    height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-full);
    background: transparent;
    color: var(--md-sys-color-primary);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    transition: border-radius var(--dur-short4) var(--ease-standard);
  }

  .btn-text:hover {
    background: color-mix(in srgb, var(--md-sys-color-primary) 8%, transparent);
  }

  .btn-text:active {
    border-radius: var(--shape-md);
  }

  .btn-text:disabled {
    opacity: 0.38;
    cursor: default;
  }

  /* Edge markers: a floating time-state pill on the side where attention is scrolled out */
  .edge {
    position: absolute;
    left: 50%;
    z-index: 3;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 26px;
    padding: 0 10px 0 6px;
    border: 0;
    border-radius: var(--shape-full);
    box-shadow: var(--elev-3);
    font: 600 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transform: translateX(-50%);
  }

  .edge[data-side='above'] {
    top: 4px;
  }

  .edge[data-side='below'] {
    bottom: 10px;
  }

  .edge[data-level='1'] {
    background: var(--due-bg);
    color: var(--due-fg);
    --edge-ring: var(--due-ring);
  }

  .edge[data-level='2'] {
    background: var(--rem-bg);
    color: var(--rem-fg);
    --edge-ring: var(--due-ring);
  }

  .edge[data-level='3'] {
    background: var(--over-bg);
    color: var(--over-fg);
    --edge-ring: var(--over-ring);
  }

  .edge::after {
    content: '';
    position: absolute;
    inset: -4px;
    border: 2px solid var(--edge-ring);
    border-radius: var(--shape-full);
    opacity: 0.6;
    pointer-events: none;
  }

  .edge[data-pulsing]::after {
    animation: edge-pulse 2.2s var(--ease-standard) infinite;
  }

  @keyframes edge-pulse {
    0%,
    100% {
      opacity: 0;
      transform: scale(1);
    }
    50% {
      opacity: 0.9;
      transform: scale(1.04, 1.15);
    }
  }
</style>
