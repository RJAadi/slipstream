<script lang="ts">
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { formatClock } from '@slipstream/shared';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state, time }: Props = $props();

  let localTime = $derived(formatClock(time.now, { tz: state.settings.display.timeZone || 'UTC', hour12: state.settings.display.clock.hour12 }));
  let utcTime = $derived(formatClock(time.now, { tz: 'UTC', hour12: state.settings.display.clock.hour12 }));
  let show = $derived(state.settings.display.clock.show);
</script>

<button class="clock" data-show={show}>
  <div class="clk clk-local">
    <span class="clk-t">{localTime}</span>
  </div>

  {#if show === 'both'}
    <div class="clk-div"></div>
  {/if}

  {#if show === 'both' || show === 'utc'}
    <div class="clk clk-z">
      <span class="clk-t">{utcTime}</span>
      <span class="clk-l">UTC</span>
    </div>
  {/if}
</button>

<style>
  .clock {
    display: flex;
    align-items: center;
    height: 40px;
    padding: 0 6px;
    margin-left: 4px;
    border-radius: var(--shape-full);
    background-color: var(--md-sys-color-surface-lowest);
    border: 0;
    color: var(--md-sys-color-on-surface);
  }

  :global([data-mode='dark']) .clock {
    background-color: var(--md-sys-color-surface-low);
  }

  .clk {
    display: flex;
    align-items: baseline;
    gap: 5px;
    padding: 0 10px;
    white-space: nowrap;
  }

  .clk-t {
    font: 600 17px/24px var(--font-ui);
    font-variation-settings: var(--rond);
    font-variant-numeric: tabular-nums;
  }

  .clk-l {
    font: 500 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .clk-div {
    width: 1px;
    height: 18px;
    background: var(--md-sys-color-outline-variant);
  }

  .clock[data-show='local'] .clk-z,
  .clock[data-show='local'] .clk-div,
  .clock[data-show='utc'] .clk-local,
  .clock[data-show='utc'] .clk-div {
    display: none;
  }

  .clk-z .clk-t {
    color: var(--md-sys-color-on-surface-variant);
    font-weight: 500;
  }
</style>
