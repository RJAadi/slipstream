<!--
  A tucked standby board: the same header as on a board (name, code, the
  count and next ETA), with nothing below it. A click opens the board in the
  split. It pulses at the highest attention level among its active tasks
  (holding and landed ones don't count), with the strips' rings and static
  markers. Dragging a task onto it: it fills with primary-container while a
  bar loads for the spring-open time; a drop there moves the task to it.
-->
<script lang="ts">
  import type { Board, Level } from '@slipstream/shared';
  import { effective } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import { drag } from '../dnd/session.svelte.ts';
  import BoardSub from '../board/BoardSub.svelte';
  import { boardSummary, type ClockOpts } from '../board/when.ts';
  import Icon from '../ui/Icon.svelte';

  interface Props {
    board: Board;
    state: AppState;
    now: number;
    clock: ClockOpts;
    reduced: boolean;
    onopen: () => void;
  }

  let { board, state: app, now, clock, reduced, onopen }: Props = $props();

  const ATTENTION_WORDS = ['', 'something is due soon', 'something needs attention', 'something is overdue'] as const;

  const view = $derived(app.boardView(board.id, now));
  const summary = $derived(
    boardSummary(view.active, now, (t) => effective(t, board, app.settings).dueSoonWindowMs)
  );

  /** The highest level among the active tasks; it pulses while any task at that level is above what was acknowledged. */
  const attention = $derived.by(() => {
    let level: Level = 0;
    let pulsing = false;
    for (const task of view.active) {
      const att = app.attentionOf(task, now);
      if (att.level > level) {
        level = att.level;
        pulsing = att.pulsing;
      } else if (att.level === level && level > 0) {
        pulsing ||= att.pulsing;
      }
    }
    return { level, pulsing };
  });

  const label = $derived(
    [`${board.name}, standby board, ${summary.count} ${summary.count === 1 ? 'task' : 'tasks'}`, ATTENTION_WORDS[attention.level]]
      .filter(Boolean)
      .join(', ')
  );
</script>

<button
  type="button"
  class="sb-tucked sl"
  class:is-drop={drag.tucked === board.id}
  data-board-id={board.id}
  data-level={attention.level > 0 ? attention.level : null}
  data-pulsing={attention.level > 0 && attention.pulsing && !reduced ? '' : null}
  aria-expanded="false"
  aria-label={label}
  title="Open {board.name}; drop a task here to move it"
  onclick={onopen}
>
  <span class="board-head">
    <span class="bh-text">
      <span class="bh-title">
        <span class="bh-name">{board.name}</span>
        {#if board.code}<span class="bh-code">{board.code}</span>{/if}
      </span>
      <BoardSub {summary} {now} {clock} />
    </span>
    <span class="chev"><Icon name="keyboard_arrow_up" size={24} /></span>
  </span>
  <i class="spring" aria-hidden="true"></i>
  <i class="flag" aria-hidden="true"></i>
</button>

<style>
  .sb-tucked {
    position: relative;
    display: flex;
    flex: 0 1 288px;
    align-items: center;
    min-width: 200px;
    height: 60px;
    padding: 0;
    border: 0;
    border-radius: var(--shape-xl);
    background-color: var(--board-bg);
    color: var(--md-sys-color-on-surface);
    text-align: left;
    transition:
      background-color var(--dur-short4) var(--ease-standard),
      box-shadow var(--dur-short4) var(--ease-standard);
  }

  /* The state layer clips by default; the attention ring sits outside the header */
  .sb-tucked.sl {
    overflow: visible;
  }

  /* In the rail beside open boards, headers stack full width */
  :global(.has-open) .sb-tucked {
    flex: none;
    width: 100%;
  }

  .board-head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    min-height: 60px;
    padding: 8px 10px 8px 20px;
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
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 500 calc(16px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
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

  .sb-tucked :global(.bh-sub) {
    font-size: calc(12px * var(--text-scale));
    line-height: 16px;
  }

  .chev {
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    color: var(--md-sys-color-on-surface-3);
  }

  /* Attention: the strips' rings, on a pseudo-element; pulses animate opacity/transform only */
  .sb-tucked::after {
    content: '';
    position: absolute;
    inset: -4px;
    border: 2.5px solid transparent;
    border-radius: 32px;
    opacity: 0;
    pointer-events: none;
  }

  .sb-tucked[data-level='1']::after,
  .sb-tucked[data-level='2']::after {
    border-color: var(--due-ring);
    opacity: 1;
  }

  .sb-tucked[data-level='3'] {
    box-shadow: inset 0 0 0 2px var(--over-ring);
  }

  .sb-tucked[data-level='3']::after {
    border-color: var(--over-ring);
    opacity: 1;
  }

  .sb-tucked[data-pulsing][data-level='1']::after {
    animation: pulse-soft 2.6s var(--ease-standard) infinite;
  }

  .sb-tucked[data-pulsing][data-level='2']::after {
    animation: pulse-fast 1s ease-in-out infinite;
  }

  .sb-tucked[data-pulsing][data-level='3']::after {
    animation: pulse-strong-hd 2.8s cubic-bezier(0.3, 0, 0.2, 1) infinite;
  }

  /* Static marker: a corner dot, once acknowledged or under reduced motion */
  .flag {
    position: absolute;
    top: -2px;
    right: 6px;
    display: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--board-bg);
    pointer-events: none;
  }

  .sb-tucked[data-level='1'] > .flag,
  .sb-tucked[data-level='2'] > .flag {
    background: var(--due-ring);
  }

  .sb-tucked[data-level='3'] > .flag {
    background: var(--over-ring);
  }

  .sb-tucked[data-level]:not([data-pulsing]) > .flag {
    display: block;
  }

  /* A dragged task over it: primary-container, an inset ring, and a bar loading for the spring-open time */
  .sb-tucked.is-drop {
    background-color: var(--md-sys-color-primary-container);
    box-shadow: inset 0 0 0 2px var(--md-sys-color-primary);
  }

  .sb-tucked.is-drop .bh-name,
  .sb-tucked.is-drop :global(.bh-sub) {
    color: var(--md-sys-color-on-primary-container);
  }

  .spring {
    position: absolute;
    right: 22px;
    bottom: 6px;
    left: 22px;
    height: 3px;
    border-radius: 2px;
    background: var(--md-sys-color-primary);
    opacity: 0;
    transform: scaleX(0);
    transform-origin: left;
  }

  .sb-tucked.is-drop .spring {
    opacity: 1;
    animation: hover-load 600ms linear forwards;
  }

  @keyframes hover-load {
    to {
      transform: scaleX(1);
    }
  }

  :global([data-motion='reduced']) .sb-tucked.is-drop .spring {
    animation: none;
    transform: none;
  }
</style>
