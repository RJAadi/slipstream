<script lang="ts">
  import type { Board as BoardType, Sector, FieldDef, Task, Settings, Level } from '@slipstream/shared';
  import { rawAttention, displayAttention, effective } from '@slipstream/shared';
  import BoardHeader from './BoardHeader.svelte';
  import HoldingStack from './HoldingStack.svelte';
  import TaskStrip from './TaskStrip.svelte';
  import LandedSection from './LandedSection.svelte';

  interface Props {
    board: BoardType;
    holding: Task[];
    active: Task[];
    landed: Task[];
    sectors: Sector[];
    fields: FieldDef[];
    alarmsByTask: Map<string, any[]>;
    now: number;
    settings: Settings;
  }

  let {
    board,
    holding,
    active,
    landed,
    sectors,
    fields,
    alarmsByTask,
    now,
    settings,
  }: Props = $props();

  const faceFields = $derived(
    board.faceFields
      .map((id) => fields.find((f) => f.id === id))
      .filter((f): f is FieldDef => f !== undefined)
  );

  const allTasks = $derived([...holding, ...active, ...landed]);

  const timeZone = $derived(
    settings.display.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone
  );

  function getLevelAndPulsing(task: Task): { level: Level; pulsing: boolean } {
    const taskAlarms = alarmsByTask.get(task.id) || [];
    const eff = effective(task, board, settings);
    const raw = rawAttention(task, taskAlarms, {
      now,
      dueSoonWindowMs: eff.dueSoonWindowMs,
      alarmLeadMs: settings.attention.alarmLeadMs,
    });
    return displayAttention(task, raw);
  }

  const landedLingerMs = $derived(
    effective(landed[0] || ({} as Task), board, settings).landedLingerMs
  );
</script>

<section
  class="board"
  data-board={board.code || board.id}
  aria-labelledby="bh-{board.code || board.id}"
>
  <BoardHeader
    {board}
    tasks={allTasks}
    {now}
    {timeZone}
    hour12={settings.display.clock.hour12}
  />

  <div class="board-body">
    <HoldingStack
      tasks={holding}
      {sectors}
      {faceFields}
      {now}
      {settings}
      {getLevelAndPulsing}
    />

    <ol class="task-list" data-list="strips" role="list" aria-label="{board.name} tasks">
      {#each active as task (task.id)}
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

    {#if active.length === 0 && holding.length === 0 && landed.length === 0}
      <div class="empty-note">
        <p>No tasks yet — press <kbd>N</kbd> or use <b>New task</b></p>
        <button class="btn-text" type="button">Load demo tasks</button>
      </div>
    {/if}

    <LandedSection
      tasks={landed}
      {sectors}
      {faceFields}
      {now}
      {settings}
      {getLevelAndPulsing}
      {landedLingerMs}
    />
  </div>
</section>

<style>
  .board {
    container: bd / inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: var(--md-sys-color-surface);
    border-radius: var(--shape-xl);
    transition: background-color var(--dur-medium2) var(--ease-standard),
      box-shadow var(--dur-short4) var(--ease-standard);
  }

  .board-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    display: flex;
    flex-direction: column;
    padding: 2px 10px 12px;
    border-radius: 0 0 var(--shape-xl) var(--shape-xl);
    transition: background-color var(--dur-short4) var(--ease-standard);
  }

  .task-list {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0;
    margin: 0;
    list-style: none;
    flex: 1 0 auto;
    min-height: 84px;
  }

  .empty-note {
    padding: 18px 12px;
    text-align: center;
    color: var(--md-sys-color-on-surface-3);
    font: 400 13px/18px var(--font-ui);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .empty-note p {
    margin: 0;
  }

  .empty-note kbd {
    font: 500 11px/16px var(--font-ui);
    font-variant-numeric: tabular-nums;
    padding: 2px 6px;
    border-radius: var(--shape-xs);
    background: var(--md-sys-color-surface-container);
  }

  .empty-note b {
    font-weight: 600;
  }

  .btn-text {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 40px;
    padding: 0 12px;
    border-radius: var(--shape-full);
    border: 0;
    font: 500 14px/20px var(--font-ui);
    background-color: transparent;
    color: var(--md-sys-color-primary);
    white-space: nowrap;
    flex: none;
    cursor: pointer;
  }

  .btn-text:hover {
    background: color-mix(
      in srgb,
      var(--md-sys-color-primary) 8%,
      transparent
    );
  }
</style>
