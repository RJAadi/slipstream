<!--
  Board header: name, code, the summary line, the sort chip and the board menu.
  An open standby board adds a control that tucks it away again (a click on
  the header itself does too).
-->
<script lang="ts">
  import type { Board, SortMode } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import Menu, { type MenuEntry } from '../ui/Menu.svelte';
  import BoardSub from './BoardSub.svelte';
  import { SORT_LABELS } from './sort.ts';
  import { LAST_MAIN } from '../settings/mainBoard.ts';
  import type { BoardSummary, ClockOpts } from './when.ts';

  interface Props {
    board: Board;
    summary: BoardSummary;
    now: number;
    clock: ClockOpts;
    reduced: boolean;
    /** The only board on main: it can't go to standby (the menu says why). */
    onlyMain: boolean;
    onsort: (mode: SortMode) => void;
    onplacement: (placement: Board['placement']) => void;
    /** An open standby board: tuck it away. */
    ontuck?: () => void;
  }

  let { board, summary, now, clock, reduced, onlyMain, onsort, onplacement, ontuck }: Props = $props();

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
    ...(board.placement === 'main'
      ? [
          {
            kind: 'item',
            label: 'Move to standby',
            icon: 'keyboard_arrow_down',
            disabled: onlyMain,
            onselect: () => onplacement('standby'),
          } satisfies MenuEntry,
          ...(onlyMain ? [{ kind: 'note', text: LAST_MAIN } satisfies MenuEntry] : []),
        ]
      : [{ kind: 'item', label: 'Show on main', icon: 'keyboard_arrow_up', onselect: () => onplacement('main') } satisfies MenuEntry]),
    ...(ontuck ? [{ kind: 'item', label: 'Tuck away', icon: 'keyboard_arrow_down', onselect: ontuck } satisfies MenuEntry] : []),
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

  /** A click on the header of an open standby board, away from its controls, tucks it too. */
  function tuckFromHeader(e: MouseEvent) {
    if (!ontuck || (e.target instanceof Element && e.target.closest('button, a'))) return;
    ontuck();
  }
</script>

<!-- The header click is a pointer shortcut; the tuck button is the control for keys and assistive tech -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<header class="board-head" class:is-standby={!!ontuck} onclick={tuckFromHeader}>
  <span class="bh-text">
    <span class="bh-title">
      <h2 class="bh-name" id={nameId}>{board.name}</h2>
      {#if board.code}<span class="bh-code">{board.code}</span>{/if}
    </span>
    <BoardSub {summary} {now} {clock} />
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

  {#if ontuck}
    <button
      type="button"
      class="icon-btn chev-btn"
      aria-expanded="true"
      aria-label="Tuck {board.name} away"
      title="Tuck away"
      onclick={ontuck}
    >
      <Icon name="keyboard_arrow_up" size={24} />
    </button>
  {/if}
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
    font: 500 calc(22px * var(--text-scale))/calc(28px * var(--text-scale)) var(--font-ui);
  }

  /* Open standby boards sit lower and smaller than the main ones */
  .board-head.is-standby .bh-name {
    font-size: calc(20px * var(--text-scale));
    line-height: 26px;
  }

  .chev-btn :global(.i) {
    transform: rotate(180deg);
  }

  .bh-code {
    flex: none;
    padding: 0 7px;
    border-radius: var(--shape-full);
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    font: 600 calc(11px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    letter-spacing: 0.06em;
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
    font: 500 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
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
