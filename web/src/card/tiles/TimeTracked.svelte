<!--
  Time tracked: a stopwatch, started and stopped from the button beside it.
-->
<script lang="ts">
  import { formatClock } from '@slipstream/shared';
  import Icon from '../../ui/Icon.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import { useCard } from '../context.ts';
  import { stopwatch } from '../format.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  const tracked = $derived(card.task.timeTracked);
  const since = $derived(tracked.runningSince ? Date.parse(tracked.runningSince) : null);
  const total = $derived(tracked.accumulatedMs + (since !== null ? Math.max(0, card.now - since) : 0));
</script>

<TileFrame {spec} area="blk">
  {#snippet label()}<Icon name="timer" size={16} />Time tracked{/snippet}
  <div class="tt-row">
    <div class="x-big" class:idle={since === null && total === 0}>{stopwatch(total)}</div>
    {#if !card.edit.creating}
      {#if since !== null}
        <IconButton size="sm" icon="stop" ariaLabel="Stop tracking time" title="Stop" onclick={() => card.edit.op('timer-stop')} />
      {:else}
        <IconButton size="sm" icon="play_arrow" ariaLabel="Start tracking time" title="Start" onclick={() => card.edit.op('timer-start')} />
      {/if}
    {/if}
  </div>
  <div class="x-empty">
    {#if card.edit.creating}
      Starts once the task is saved.
    {:else if since !== null}
      Running since {formatClock(since, card.clock)}
    {:else if total > 0}
      Stopped.
    {:else}
      Not tracking.
    {/if}
  </div>
</TileFrame>

<style>
  .tt-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    margin: -5px -8px -5px 0;
  }

  .tt-row :global(.icon-btn) {
    color: var(--sc-ink);
  }

  .idle {
    color: var(--sc-ink);
  }
</style>
