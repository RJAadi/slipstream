<!--
  Finished tasks at the foot of a board, on neutral grey, until they move to the archive.
-->
<script lang="ts">
  import type { Task } from '@slipstream/shared';
  import { reorder } from '../motion/flip.ts';
  import Icon from '../ui/Icon.svelte';
  import TaskStrip from './TaskStrip.svelte';
  import type { StripContext } from './context.ts';
  import { formatLinger } from './when.ts';

  interface Props {
    /** Landed tasks, most recent first. */
    tasks: Task[];
    lingerMs: number;
    ctx: StripContext;
  }

  let { tasks, lingerMs, ctx }: Props = $props();

  const sweep = $derived.by(() => {
    const oldest = Math.min(...tasks.map((t) => Date.parse(t.landedAt!)));
    const left = oldest + lingerMs - ctx.now;
    return left < 60000 ? 'to archive soon' : `to archive in ${formatLinger(left)}`;
  });
</script>

{#if tasks.length}
  <div class="landed">
    <div class="ld-head">
      <span class="ld-icon"><Icon name="check_circle" size={18} /></span>
      <b>Landed</b>
      <span class="ld-n">{tasks.length}</span>
      <span class="ld-sweep">{sweep}</span>
    </div>

    <ol class="landed-list" role="list" aria-label="Landed">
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
            variant="landed"
            clock={ctx.clock}
          />
        </li>
      {/each}
    </ol>
  </div>
{/if}

<style>
  .landed {
    flex: none;
    margin-top: auto;
    padding: 14px 0 0;
  }

  .ld-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 6px 8px 8px;
    color: var(--md-sys-color-on-surface-3);
    font: 400 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .ld-icon {
    display: grid;
    color: var(--ok-fg);
  }

  .ld-head b {
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .ld-sweep {
    margin-left: auto;
  }

  .landed-list {
    display: flex;
    flex-direction: column;
    gap: var(--list-gap, 8px);
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
