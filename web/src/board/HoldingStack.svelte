<script lang="ts">
  import type { Task, Sector, FieldDef, Settings, Level } from '@slipstream/shared';
  import { formatClock } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import TaskStrip from './TaskStrip.svelte';

  interface Props {
    tasks: Task[];
    sectors: Sector[];
    faceFields: FieldDef[];
    now: number;
    settings: Settings;
    getLevelAndPulsing: (task: Task) => { level: Level; pulsing: boolean };
  }

  let {
    tasks,
    sectors,
    faceFields,
    now,
    settings,
    getLevelAndPulsing,
  }: Props = $props();

  let expanded = $state(false);

  const nextHoldTime = $derived(() => {
    if (tasks.length === 0) return '';
    const first = tasks[0];
    if (!first.holdUntil) return '';
    return formatClock(Date.parse(first.holdUntil), {
      tz: settings.display.timeZone ||
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      hour12: settings.display.clock.hour12,
    });
  });

  function toggle() {
    expanded = !expanded;
  }
</script>

{#if tasks.length > 0}
  <div class="holding" data-open={expanded || null}>
    <button
      class="holding-btn sl"
      onclick={toggle}
      aria-expanded={expanded}
      type="button"
    >
      <Icon name="pause_circle" size={20} />
      <span class="h-t">Holding</span>
      <span class="h-n">{tasks.length}</span>
      <span class="h-next">until <b>{nextHoldTime()}</b></span>
      <Icon name="keyboard_arrow_down" size={20} />
    </button>

    {#if expanded}
      <ol class="holding-list" role="list">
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
    {/if}
  </div>
{/if}

<style>
  .holding {
    flex: none;
    margin: 0 0 10px;
  }

  .holding-btn {
    width: 100%;
    height: 44px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 10px 0 14px;
    border-radius: var(--shape-lg);
    border: 0;
    background-color: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface-variant);
    text-align: left;
  }

  .h-t {
    font: 500 14px/20px var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .h-n {
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    border-radius: var(--shape-full);
    display: grid;
    place-items: center;
    font: 600 12px/16px var(--font-ui);
    font-variant-numeric: tabular-nums;
    background: var(--md-sys-color-surface);
    color: var(--md-sys-color-on-surface-variant);
  }

  .h-next {
    margin-left: auto;
    font: 400 13px/18px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
    font-variant-numeric: tabular-nums;
  }

  .h-next b {
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
  }

  .holding-btn :global(.i:last-child) {
    color: var(--md-sys-color-on-surface-3);
    transition: transform var(--dur-short4) var(--ease-standard);
  }

  .holding[data-open] .holding-btn :global(.i:last-child) {
    transform: rotate(180deg);
  }

  .holding-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }
</style>
