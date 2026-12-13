<!--
  Held tasks, tucked into an expandable header: "Holding (n) · until HH:MM".
  While a search runs, held tasks that match ring the header and are counted
  on it ("· 1 match"), so a hit in a closed stack isn't lost from the board.
-->
<script lang="ts">
  import { filterTasks, type Task } from '@slipstream/shared';
  import { reorder } from '../motion/flip.ts';
  import Icon from '../ui/Icon.svelte';
  import TaskStrip from './TaskStrip.svelte';
  import type { StripContext } from './context.ts';
  import { whenShort } from './when.ts';
  import { search } from '../search/search.svelte.ts';

  interface Props {
    /** Held tasks, soonest return first. */
    tasks: Task[];
    boardId: string;
    ctx: StripContext;
  }

  let { tasks, boardId, ctx }: Props = $props();

  let open = $state(false);
  const listId = $derived(`holding-${boardId}`);
  const nextBack = $derived(tasks[0]?.holdUntil ? whenShort(Date.parse(tasks[0].holdUntil), ctx.now, ctx.clock) : '');
  const matches = $derived.by(() => {
    const q = search.query.trim();
    return q ? filterTasks(tasks, q, { sectors: [...ctx.sectorsById.values()], fields: [...ctx.fieldsById.values()] }).length : 0;
  });
</script>

{#if tasks.length}
  <div class="holding">
    <button
      type="button"
      class="holding-btn sl"
      class:search-hit={matches > 0}
      aria-expanded={open}
      aria-controls={listId}
      onclick={() => (open = !open)}
    >
      <Icon name="pause_circle" size={20} />
      <span class="h-t">Holding</span>
      <span class="h-n">{tasks.length}</span>
      {#if matches}<span class="h-match">· {matches} {matches === 1 ? 'match' : 'matches'}</span>{/if}
      <span class="h-next">until <b>{nextBack}</b></span>
      <span class="chev" class:open><Icon name="keyboard_arrow_down" size={20} /></span>
    </button>

    <ol class="holding-list" id={listId} role="list" aria-label="Holding" hidden={!open}>
      {#each tasks as task (task.id)}
        <li animate:reorder={{ reduced: ctx.reduced }}>
          <TaskStrip
            {task}
            sector={task.sectorId ? ctx.sectorsById.get(task.sectorId) : undefined}
            faceFields={ctx.faceFields}
            fields={ctx.fieldsById}
            now={ctx.now}
            level={0}
            pulsing={false}
            variant="holding"
            clock={ctx.clock}
          />
        </li>
      {/each}
    </ol>
  </div>
{/if}

<style>
  .holding {
    flex: none;
    margin: 0 0 10px;
  }

  .holding-btn {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 44px;
    padding: 0 10px 0 14px;
    border: 0;
    border-radius: var(--shape-lg);
    background-color: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface-variant);
    text-align: left;
  }

  /* A search hit inside: the strips' 2 px primary search ring */
  .holding-btn.search-hit {
    box-shadow: 0 0 0 2px var(--md-sys-color-primary);
  }

  .h-match {
    font: 500 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-primary);
  }

  .h-t {
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .h-n {
    display: grid;
    place-items: center;
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    border-radius: var(--shape-full);
    background: var(--board-bg);
    color: var(--md-sys-color-on-surface-variant);
    font: 600 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .h-next {
    margin-left: auto;
    font: 400 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-on-surface-3);
  }

  .h-next b {
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
  }

  .chev {
    display: grid;
    color: var(--md-sys-color-on-surface-3);
    transition: transform var(--dur-short4) var(--ease-standard);
  }

  .chev.open {
    transform: rotate(180deg);
  }

  .holding-list {
    display: flex;
    flex-direction: column;
    gap: var(--list-gap, 8px);
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }

  .holding-list[hidden] {
    display: none;
  }
</style>
