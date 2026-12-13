<!--
  Priority: the word, a four-step ramp, and key caps 1–4 that set it (the keys
  work anywhere in the card). Urgent fills the tile with the primary colour.
-->
<script lang="ts">
  import type { Priority } from '@slipstream/shared';
  import { useCard } from '../context.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  const NAMES = ['Low', 'Normal', 'High', 'Urgent'] as const;
  const STEPS = [0, 1, 2, 3] as const;
  const p = $derived(card.task.priority);

  function set(next: Priority) {
    if (next !== p) void card.edit.patch({ priority: next });
  }
</script>

<TileFrame {spec} area="urg" priority={p}>
  {#snippet label()}Priority{/snippet}
  <div class="x-urg">{NAMES[p]}</div>
  <div class="pri-ramp" aria-hidden="true">
    {#each STEPS as i (i)}<i class:on={p >= i}></i>{/each}
  </div>
  <div class="urg-keys" role="radiogroup" aria-label="Priority (keys 1 to 4)">
    {#each STEPS as i (i)}
      <button
        type="button"
        class="key"
        role="radio"
        aria-checked={p === i}
        aria-label={NAMES[i]}
        title="{NAMES[i]} · key {i + 1}"
        onclick={() => set(i)}>{i + 1}</button
      >
    {/each}
  </div>
</TileFrame>

<style>
  .x-urg {
    font: 500 calc(22px * var(--text-scale))/calc(28px * var(--text-scale)) var(--font-ui);
  }

  .pri-ramp {
    display: flex;
    gap: 3px;
  }

  .pri-ramp i {
    flex: 1;
    height: 6px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--sc-ink) 18%, transparent);
    transition: background-color var(--dur-short4) linear;
  }

  .pri-ramp i.on {
    background: var(--md-sys-color-primary);
  }

  .urg-keys {
    display: flex;
    gap: 4px;
    margin-top: auto;
  }

  .key {
    display: grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--shape-sm);
    background: var(--sc-cc);
    color: var(--sc-ink);
    font: 500 calc(11px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .key:hover {
    background: color-mix(in srgb, var(--md-sys-color-primary) 18%, var(--sc-cc));
  }

  .key[aria-checked='true'] {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  :global(.xo .tile.t-urg[data-p='3']) {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  :global(.xo .tile.t-urg[data-p='3'] .tile-label) {
    color: inherit;
    opacity: 0.85;
  }

  :global(.xo .tile.t-urg[data-p='3']) .pri-ramp i {
    background: color-mix(in srgb, var(--md-sys-color-on-primary) 30%, transparent);
  }

  :global(.xo .tile.t-urg[data-p='3']) .pri-ramp i.on {
    background: var(--md-sys-color-on-primary);
  }

  :global(.xo .tile.t-urg[data-p='3']) .key {
    background: color-mix(in srgb, var(--md-sys-color-on-primary) 18%, transparent);
    color: var(--md-sys-color-on-primary);
  }

  :global(.xo .tile.t-urg[data-p='3']) .key[aria-checked='true'] {
    background: var(--md-sys-color-on-primary);
    color: var(--md-sys-color-primary);
  }
</style>
