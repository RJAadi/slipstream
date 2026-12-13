<script lang="ts">
  import type { Board, Task } from '@slipstream/shared';
  import { formatClock, formatCountdown } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import { api } from '../lib/api.ts';

  interface Props {
    board: Board;
    tasks: Task[];
    now: number;
    timeZone: string;
    hour12: boolean;
  }

  let { board, tasks, now, timeZone, hour12 }: Props = $props();

  const sortModeLabels = {
    eta: 'ETA',
    priority: 'Priority',
    blend: 'ETA + priority',
    manual: 'Manual',
  };

  const activeTasks = $derived(
    tasks.filter((t) => !t.landedAt && (!t.holdUntil || Date.parse(t.holdUntil) <= now))
  );

  const overdueTasks = $derived(
    activeTasks
      .filter((t) => t.eta && Date.parse(t.eta) < now)
      .sort((a, b) => Date.parse(a.eta!) - Date.parse(b.eta!))
  );

  const futureTasks = $derived(
    activeTasks
      .filter((t) => t.eta && Date.parse(t.eta) >= now)
      .sort((a, b) => Date.parse(a.eta!) - Date.parse(b.eta!))
  );

  const subtitle = $derived(() => {
    const count = tasks.length;
    let parts = [`${count} ${count === 1 ? 'task' : 'tasks'}`];

    if (overdueTasks.length > 0) {
      const oldest = overdueTasks[0];
      const overdueStr = formatCountdown(Date.parse(oldest.eta!) - now);
      parts.push(`<span class="is-over">overdue <b>${overdueStr}</b></span>`);
    } else if (futureTasks.length > 0) {
      const next = futureTasks[0];
      const timeStr = formatClock(Date.parse(next.eta!), { tz: timeZone, hour12 });
      parts.push(`<span class="is-due">next <b>${timeStr}</b></span>`);
    }

    return parts.join(' · ');
  });

  async function changeSortMode() {
    // Cycle through sort modes
    const modes: Array<Board['sortMode']> = ['eta', 'priority', 'blend', 'manual'];
    const currentIndex = modes.indexOf(board.sortMode);
    const nextMode = modes[(currentIndex + 1) % modes.length];

    await api.boards.patch(board.id, { sortMode: nextMode });
  }

  async function togglePlacement() {
    const newPlacement = board.placement === 'main' ? 'standby' : 'main';
    await api.boards.patch(board.id, { placement: newPlacement });
  }

  function openBoardSettings() {
    // Navigate to settings/boards
    window.location.hash = '/settings/boards';
  }
</script>

<header class="board-head">
  <span class="bh-text">
    <span class="bh-title">
      <span class="bh-name" id="bh-{board.code || board.id}">
        {board.name}
      </span>
      {#if board.code}
        <span class="bh-code">{board.code}</span>
      {/if}
    </span>
    <span class="bh-sub">{@html subtitle()}</span>
  </span>

  <button
    class="chip sl"
    onclick={changeSortMode}
    aria-haspopup="false"
    type="button"
  >
    <Icon name="sort" size={18} />
    {sortModeLabels[board.sortMode]}
  </button>

  <button
    class="icon-btn icon-btn-sm"
    onclick={openBoardSettings}
    aria-label="{board.name} board options"
    type="button"
  >
    <Icon name="more_vert" size={24} />
  </button>
</header>

<style>
  .board-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 72px;
    padding: 12px 10px 8px 22px;
    flex: none;
  }

  .bh-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1 1 auto;
  }

  .bh-title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .bh-name {
    font: 500 22px/28px var(--font-ui);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .bh-code {
    flex: none;
    font: 600 11px/18px var(--font-ui);
    letter-spacing: 0.06em;
    padding: 0 7px;
    border-radius: var(--shape-full);
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
  }

  .bh-sub {
    font: 400 13px/18px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bh-sub :global(b) {
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
  }

  .bh-sub :global(.is-over) {
    color: var(--over-text);
  }

  .bh-sub :global(.is-over b) {
    color: var(--over-text);
  }

  .bh-sub :global(.is-due) {
    color: var(--due-ring);
  }

  .bh-sub :global(.is-due b) {
    color: var(--due-ring);
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px 0 8px;
    border-radius: var(--shape-sm);
    border: 1px solid var(--md-sys-color-outline-variant);
    background-color: transparent;
    font: 500 13px/18px var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
    white-space: nowrap;
    flex: none;
  }

  .chip :global(.i) {
    color: var(--md-sys-color-primary);
  }

  .icon-btn {
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--md-sys-color-on-surface-variant);
    position: relative;
    border-radius: 50%;
    flex: none;
  }

  .icon-btn-sm {
    width: 40px;
    height: 40px;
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
  .icon-btn:focus-visible::before {
    opacity: 0.1;
  }

  .icon-btn :global(.i) {
    position: relative;
  }
</style>
