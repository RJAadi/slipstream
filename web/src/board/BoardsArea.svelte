<script lang="ts">
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import Board from './Board.svelte';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state, time }: Props = $props();

  const mainBoards = $derived(
    state.boards.filter((b) => b.placement === 'main').sort((a, b) => a.position - b.position)
  );

  const boardViews = $derived(
    mainBoards.map((board) => {
      const view = state.boardView(board.id, time.now);
      return {
        board,
        ...view,
      };
    })
  );
</script>

<div class="boards">
  {#each boardViews as { board, holding, active, landed } (board.id)}
    <Board
      {board}
      {holding}
      {active}
      {landed}
      sectors={state.sectors}
      fields={state.fields}
      alarmsByTask={state.alarmsByTask}
      now={time.now}
      settings={state.settings}
    />
  {/each}
</div>

<style>
  .boards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
    padding: 4px 16px 12px;
    min-height: 0;
  }

  /* Scroll clear of FAB for right-hand board */
  .boards > :global(.board:last-child .board-body) {
    padding-bottom: 84px;
  }
</style>
