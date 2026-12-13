<!--
  Board header: name, code, the summary line, the sort chip and the board menu.
  An open standby board adds a control that tucks it away again (a click on
  the header itself does too).
-->
<script lang="ts">
  import type { Board, SortMode } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import './board-head.css';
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

  <IconButton
    bind:el={menuBtn}
    size="sm"
    icon="more_vert"
    ariaHaspopup="menu"
    ariaExpanded={open === 'board'}
    ariaLabel="{board.name} board options"
    onclick={() => toggle('board')}
  />

  {#if ontuck}
    <IconButton size="sm" icon="keyboard_arrow_down" ariaExpanded={true} ariaLabel="Tuck {board.name} away" title="Tuck away" onclick={ontuck} />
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
    line-height: calc(26px * var(--text-scale));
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

</style>
