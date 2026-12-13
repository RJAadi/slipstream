<!--
  M3 segmented button for one choice out of a few: a pill of outlined
  segments, the chosen one filled (secondary container) with a check. A radio
  group for assistive tech: the arrow keys move the choice, Tab leaves it.
-->
<script lang="ts" generics="V extends string | number | boolean | null">
  import Icon from './Icon.svelte';

  interface Props {
    options: { value: V; label: string }[];
    value: V;
    onchange: (value: V) => void;
    /** The group's accessible name. */
    label: string;
  }

  let { options, value, onchange, label }: Props = $props();

  let group: HTMLDivElement;

  function onkeydown(e: KeyboardEvent, i: number) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + options.length) % options.length;
    onchange(options[next].value);
    group.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  }

  const current = $derived(Math.max(0, options.findIndex((o) => o.value === value)));
</script>

<div class="seg" role="radiogroup" aria-label={label} bind:this={group}>
  {#each options as option, i (option.label)}
    {@const on = option.value === value}
    <button
      type="button"
      class="seg-b sl"
      class:on
      role="radio"
      aria-checked={on}
      tabindex={i === current ? 0 : -1}
      onclick={() => onchange(option.value)}
      onkeydown={(e) => onkeydown(e, i)}
    >
      {#if on}<Icon name="check" size={18} />{/if}
      <span>{option.label}</span>
    </button>
  {/each}
</div>

<style>
  .seg {
    display: inline-flex;
    max-width: 100%;
    height: 40px;
    border: 1px solid var(--md-sys-color-outline-strong);
    border-radius: var(--shape-full);
    overflow: hidden;
  }

  .seg-b {
    display: inline-flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    padding: 0 14px;
    border: 0;
    border-left: 1px solid var(--md-sys-color-outline-strong);
    background-color: transparent;
    font: 500 14px/20px var(--font-ui);
    color: var(--md-sys-color-on-surface);
    white-space: nowrap;
    overflow: visible;
  }

  .seg-b:first-child {
    border-left: 0;
  }

  .seg-b span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .seg-b.on {
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
    --sl-c: var(--md-sys-color-on-secondary-container);
  }

  .seg-b:focus-visible {
    outline-offset: -3px;
  }
</style>
