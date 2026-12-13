<!--
  Board header: name, code, the summary line, the sort chip and the board menu.
-->
<script lang="ts">
  import type { Board, SortMode } from '@slipstream/shared';
  import { formatCountdown } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import Menu, { type MenuEntry } from '../ui/Menu.svelte';
  import { whenShort, type BoardSummary, type ClockOpts } from './when.ts';

  interface Props {
    board: Board;
    summary: BoardSummary;
    now: number;
    clock: ClockOpts;
    reduced: boolean;
    onsort: (mode: SortMode) => void;
    onplacement: (placement: Board['placement']) => void;
  }

  let { board, summary, now, clock, reduced, onsort, onplacement }: Props = $props();

  const SORT_LABELS: Record<SortMode, string> = {
    eta: 'ETA',
    priority: 'Priority',
    blend: 'ETA + priority',
    manual: 'Manual',
  };
  const SORT_ORDER: SortMode[] = ['eta', 'priority', 'blend', 'manual'];

  const nameId = $derived(`bh-${board.id}`);
  let sortBtn = $state<HTMLButtonElement>();
  let menuBtn = $state<HTMLButtonElement>();
  let open = $state<'sort' | 'board' | null>(null);

  function toggle(which: 'sort' | 'board') {
    open = open === which ? null : which;
  }

  const sortEntries = $derived<MenuEntry[]>([
    { kind: 'header', text: `Sort ${board.name}` },
    ...SORT_ORDER.map(
      (mode): MenuEntry => ({
        kind: 'item',
        label: SORT_LABELS[mode],
        checked: board.sortMode === mode,
        onselect: () => onsort(mode),
      })
    ),
    { kind: 'separator' },
    {
      kind: 'note',
      text: `Pinned tasks stay on top${board.overdueFirst ? ', then overdue ones' : ''}. Manual keeps the order you drag.`,
    },
  ]);

  const boardEntries = $derived<MenuEntry[]>([
    board.placement === 'main'
      ? { kind: 'item', label: 'Move to standby', icon: 'keyboard_arrow_down', onselect: () => onplacement('standby') }
      : { kind: 'item', label: 'Show on main', icon: 'keyboard_arrow_up', onselect: () => onplacement('main') },
    { kind: 'separator' },
    {
      kind: 'item',
      label: 'Board settings…',
      icon: 'settings',
      onselect: () => {
        window.location.hash = '/settings/boards';
      },
    },
  ]);
</script>

<header class="board-head">
  <span class="bh-text">
    <span class="bh-title">
      <h2 class="bh-name" id={nameId}>{board.name}</h2>
      {#if board.code}<span class="bh-code">{board.code}</span>{/if}
    </span>
    <span class="bh-sub">
      {summary.count}
      {summary.count === 1 ? 'task' : 'tasks'}
      {#if summary.overdueMs !== null}
        · <span class="is-over">overdue <b>{formatCountdown(-summary.overdueMs)}</b></span>
      {:else if summary.next}
        ·
        {#if summary.next.dueSoon}
          <span class="is-due">next <b>{whenShort(summary.next.eta, now, clock)}</b></span>
        {:else}
          next <b>{whenShort(summary.next.eta, now, clock)}</b>
        {/if}
      {/if}
    </span>
  </span>

  <button
    bind:this={sortBtn}
    type="button"
    class="chip sl"
    aria-haspopup="menu"
    aria-expanded={open === 'sort'}
    aria-label="Sort: {SORT_LABELS[board.sortMode]}"
    onclick={() => toggle('sort')}
  >
    <span class="chip-i"><Icon name="sort" size={18} /></span>
    {SORT_LABELS[board.sortMode]}
  </button>

  <button
    bind:this={menuBtn}
    type="button"
    class="icon-btn"
    aria-haspopup="menu"
    aria-expanded={open === 'board'}
    aria-label="{board.name} board options"
    onclick={() => toggle('board')}
  >
    <Icon name="more_vert" size={24} />
  </button>
</header>

{#if open === 'sort' && sortBtn}
  <Menu anchor={sortBtn} entries={sortEntries} label="Sort {board.name}" {reduced} onclose={() => (open = null)} />
{:else if open === 'board' && menuBtn}
  <Menu
    anchor={menuBtn}
    entries={boardEntries}
    label="{board.name} board options"
    {reduced}
    onclose={() => (open = null)}
  />
{/if}

<style>
  .board-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    min-height: 72px;
    padding: 12px 10px 8px 22px;
  }

  .bh-text {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
  }

  .bh-title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .bh-name {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 500 22px/28px var(--font-ui);
  }

  .bh-code {
    flex: none;
    padding: 0 7px;
    border-radius: var(--shape-full);
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    font: 600 11px/18px var(--font-ui);
    letter-spacing: 0.06em;
  }

  .bh-sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 400 13px/18px var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-on-surface-3);
  }

  .bh-sub b {
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
  }

  .bh-sub .is-over {
    color: var(--over-text);
  }

  .bh-sub .is-due {
    color: var(--due-ring);
  }

  .bh-sub .is-over b,
  .bh-sub .is-due b {
    color: inherit;
  }

  /* Filter chip (sort) */
  .chip {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px 0 8px;
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: var(--shape-sm);
    background-color: transparent;
    color: var(--md-sys-color-on-surface-variant);
    font: 500 13px/18px var(--font-ui);
    white-space: nowrap;
  }

  .chip-i {
    display: grid;
    color: var(--md-sys-color-primary);
  }

  .icon-btn {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--md-sys-color-on-surface-variant);
  }

  .icon-btn::before {
    content: '';
    position: absolute;
    inset: 2px;
    border-radius: 50%;
    background: var(--md-sys-color-on-surface);
    opacity: 0;
    transition: opacity var(--dur-short2) linear;
  }

  .icon-btn:hover::before {
    opacity: 0.08;
  }

  .icon-btn:active::before,
  .icon-btn:focus-visible::before,
  .icon-btn[aria-expanded='true']::before {
    opacity: 0.1;
  }

  .icon-btn :global(.i) {
    position: relative;
  }
</style>
