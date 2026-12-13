<!--
  A duration as hours and minutes, with optional preset chips. Controlled:
  `value` is milliseconds or null; every complete entry calls `onchange`.
  Outlined fields with floating "Hours" and "Minutes" labels, as the fields
  around it in Settings; `filled` matches the date and time fields in the
  card's pickers.
-->
<script lang="ts">
  import { durationWords } from '../card/format.ts';
  import TextField from './TextField.svelte';

  interface Props {
    value: number | null;
    /** Preset durations in ms, shown as chips. */
    presets?: number[];
    label?: string;
    /** The filled look of the card's pickers, in place of the outlined fields. */
    variant?: 'outlined' | 'filled';
    onchange: (value: number | null) => void;
  }

  let { value, presets = [], label = 'Duration', variant = 'outlined', onchange }: Props = $props();

  const MIN = 60_000;
  let hours = $state<number | null>(null);
  let minutes = $state<number | null>(null);

  $effect(() => {
    const total = value === null ? null : Math.round(value / MIN);
    hours = total === null ? null : Math.floor(total / 60);
    minutes = total === null ? null : total % 60;
  });

  function commit() {
    const h = Math.max(0, Math.floor(Number(hours) || 0));
    const m = Math.max(0, Math.floor(Number(minutes) || 0));
    const total = (h * 60 + m) * MIN;
    onchange(total > 0 ? total : null);
  }

  /** A whole number, or nothing (an empty part counts as 0). */
  const whole = (text: string) => (text.trim() === '' || /^\d+$/.test(text.trim()) ? null : 'Type a whole number');
  const part = (n: number | null) => (n === null ? '' : String(n));
  const read = (text: string) => (text.trim() === '' ? null : Number(text));
</script>

<div class="dur" role="group" aria-label={label}>
  {#if variant === 'outlined'}
    <div class="dur-row">
      <TextField
        label="Hours"
        type="number"
        inputmode="numeric"
        step={1}
        value={part(hours)}
        check={whole}
        onsave={(text) => {
          hours = read(text);
          commit();
        }}
      />
      <TextField
        label="Minutes"
        type="number"
        inputmode="numeric"
        step={1}
        value={part(minutes)}
        check={whole}
        onsave={(text) => {
          minutes = read(text);
          commit();
        }}
      />
    </div>
  {:else}
    <div class="dur-row">
      <label class="dur-field">
        <input type="number" min="0" max="999" inputmode="numeric" bind:value={hours} onchange={commit} aria-label="Hours" />
        <span>h</span>
      </label>
      <label class="dur-field">
        <input
          type="number"
          min="0"
          max="59"
          inputmode="numeric"
          bind:value={minutes}
          onchange={commit}
          aria-label="Minutes"
        />
        <span>min</span>
      </label>
    </div>
  {/if}
  {#if presets.length}
    <div class="dur-quick">
      {#each presets as ms (ms)}
        <button type="button" class="dur-pick sl" aria-pressed={value === ms} onclick={() => onchange(ms)}>{durationWords(ms)}</button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .dur {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .dur-row {
    display: flex;
    gap: 8px;
  }

  /* The outlined fields share the row; their floating labels need the 8 px above the outline */
  .dur-row > :global(.tf) {
    flex: 1 1 0;
  }

  .dur-row:has(> :global(.tf)) {
    padding-top: 8px;
  }

  .dur-field {
    display: flex;
    flex: 1 1 0;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    padding: 8px 12px 6px;
    border-radius: var(--shape-sm) var(--shape-sm) 0 0;
    background: var(--md-sys-color-surface-container);
    box-shadow: inset 0 -1px 0 var(--md-sys-color-outline-strong);
  }

  .dur-field:focus-within {
    box-shadow: inset 0 -2px 0 var(--md-sys-color-primary);
  }

  .dur-field input {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font: 600 calc(20px * var(--text-scale))/calc(28px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-on-surface);
    text-align: right;
  }

  .dur-field span {
    font: 500 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .dur-quick {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .dur-pick {
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-sm);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline);
    background-color: transparent;
    font: 500 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .dur-pick[aria-pressed='true'] {
    box-shadow: none;
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }
</style>
