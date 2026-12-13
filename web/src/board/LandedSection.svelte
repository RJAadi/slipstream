<script lang="ts">
  import type { Task, Sector, FieldDef, Settings, Level } from '@slipstream/shared';
  import { formatCountdown } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import TaskStrip from './TaskStrip.svelte';

  interface Props {
    tasks: Task[];
    sectors: Sector[];
    faceFields: FieldDef[];
    now: number;
    settings: Settings;
    getLevelAndPulsing: (task: Task) => { level: Level; pulsing: boolean };
    landedLingerMs: number;
  }

  let {
    tasks,
    sectors,
    faceFields,
    now,
    settings,
    getLevelAndPulsing,
    landedLingerMs,
  }: Props = $props();

  const oldestLandedTime = $derived(() => {
    if (tasks.length === 0) return 0;
    return Math.min(...tasks.map((t) => Date.parse(t.landedAt!)));
  });

  const archiveIn = $derived(() => {
    const remaining = oldestLandedTime() + landedLingerMs - now;
    return formatCountdown(remaining);
  });
</script>

{#if tasks.length > 0}
  <div class="landed">
    <div class="ld-head">
      <Icon name="check_circle" size={18} />
      <b>Landed</b>
      <span class="tnum">{tasks.length}</span>
      <span class="ld-sweep">to archive in {archiveIn()}</span>
    </div>

    <ol class="task-list" data-list="landed" role="list">
      {#each tasks as task (task.id)}
        {@const sector = sectors.find((s) => s.id === task.sectorId)}
        {@const { level, pulsing } = getLevelAndPulsing(task)}
        <TaskStrip
          {task}
          {sector}
          {faceFields}
          {now}
          {level}
          {pulsing}
          {settings}
        />
      {/each}
    </ol>
  </div>
{/if}

<style>
  .landed {
    margin-top: auto;
    padding: 14px 0 0;
    flex: none;
  }

  .ld-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 6px 8px 8px;
    color: var(--md-sys-color-on-surface-3);
    font: 400 13px/18px var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .ld-head :global(.i) {
    color: var(--ok-fg);
  }

  .ld-head b {
    font: 500 14px/20px var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .ld-sweep {
    margin-left: auto;
  }

  .task-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0;
    margin: 0;
    list-style: none;
  }
</style>
