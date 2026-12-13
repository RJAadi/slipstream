<!--
  The main boards, side by side and full height. One to four columns follow the
  window width; more boards than columns scroll sideways, snapping to a board.
-->
<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { reducedMotion } from '../motion/tokens.ts';
  import Board from './Board.svelte';
  import type { ClockOpts } from './when.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state, time }: Props = $props();

  const osReduced = new MediaQuery('prefers-reduced-motion: reduce');
  const reduced = $derived(reducedMotion(state.settings.display.motion, osReduced.current));

  const clock = $derived<ClockOpts>({
    tz: state.settings.display.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    hour12: state.settings.display.clock.hour12,
  });

  const mainBoards = $derived(
    state.boards.filter((b) => b.placement === 'main').sort((a, b) => a.position - b.position)
  );
</script>

<div
  class="boards"
  data-density={state.settings.display.density}
  data-motion={reduced ? 'reduced' : 'full'}
  style:--n={Math.max(1, mainBoards.length)}
>
  {#each mainBoards as board (board.id)}
    <Board {board} {state} now={time.now} {clock} {reduced} />
  {/each}
</div>

<style>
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

  /* Density: normal is the reference rhythm; compact and comfortable adjust the strips */
  .boards[data-density='compact'] {
    --task-pad: 8px 10px;
    --task-min-h: 62px;
    --task-row-gap: 4px;
    --task-disc: 32px;
    --list-gap: 6px;
  }

  .boards[data-density='comfortable'] {
    --task-pad: 14px;
    --task-min-h: 88px;
    --task-row-gap: 8px;
    --list-gap: 10px;
  }
</style>
