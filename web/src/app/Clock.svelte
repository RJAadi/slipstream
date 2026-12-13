<!--
  The header clock: local time, UTC, or both with a divider between them, as
  Settings → Appearance → Clock says (clock.ts).
-->
<script lang="ts">
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { clockParts } from './clock.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state, time }: Props = $props();

  const parts = $derived(clockParts(time.now, state.settings));
</script>

<div class="clock" role="group" aria-label="Clock: {parts.map((p) => `${p.time} ${p.label}`).join(', ')}">
  {#each parts as part, i (part.zone)}
    {#if i > 0}<span class="clk-div" aria-hidden="true"></span>{/if}
    <span class="clk" class:clk-z={part.zone === 'utc'} aria-hidden="true">
      <span class="clk-t">{part.time}</span>
      <span class="clk-l">{part.label}</span>
    </span>
  {/each}
</div>

<style>
  .clock {
    display: flex;
    align-items: center;
    height: 40px;
    padding: 0 6px;
    margin-left: 4px;
    border-radius: var(--shape-full);
    background-color: var(--md-sys-color-surface-lowest);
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
    font: 600 calc(17px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
    font-variation-settings: var(--rond);
    font-variant-numeric: tabular-nums;
  }

  .clk-l {
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .clk-div {
    width: 1px;
    height: 18px;
    background: var(--md-sys-color-outline-variant);
  }

  .clk-z .clk-t {
    color: var(--md-sys-color-on-surface-variant);
    font-weight: 500;
  }
</style>
