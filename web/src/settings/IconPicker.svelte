<!--
  A sector's icon, picked from the curated set (sectorIcons.ts) in a popover
  grid, six to a row. Shown on the sector's own disc, so it previews as it
  will look on a strip. Keys as in the colour picker: arrows, Home, End,
  Enter or Space to pick; Escape and Tab close.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import type { FluentColorKey } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import Popover from '../ui/Popover.svelte';
  import { gridMove } from '../ui/grid.ts';
  import { SECTOR_ICONS, iconName } from './sectorIcons.ts';

  interface Props {
    value: string;
    /** The sector's colour, for the preview disc. */
    color: FluentColorKey;
    onchange: (icon: string) => void;
    label?: string;
  }

  let { value, color, onchange, label = 'Icon' }: Props = $props();

  const COLS = 6;
  let trigger = $state<HTMLButtonElement>();
  let grid = $state<HTMLDivElement>();
  let open = $state(false);
  let focusIndex = $state(0);

  const cells = () => Array.from(grid?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);

  async function show() {
    focusIndex = Math.max(0, (SECTOR_ICONS as readonly string[]).indexOf(value));
    open = true;
    await tick();
    cells()[focusIndex]?.focus({ preventScroll: true });
  }

  function close() {
    open = false;
    trigger?.focus({ preventScroll: true });
  }

  function pick(icon: string) {
    close();
    if (icon !== value) onchange(icon);
  }

  function onkeydown(e: KeyboardEvent, i: number) {
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    const next = gridMove(e.key, i, SECTOR_ICONS.length, COLS);
    if (next === null) return;
    e.preventDefault();
    focusIndex = next;
    cells()[next]?.focus({ preventScroll: true });
  }
</script>

<button
  bind:this={trigger}
  type="button"
  class="ip-trigger sl"
  aria-haspopup="dialog"
  aria-expanded={open}
  aria-label="{label}: {iconName(value)}"
  onclick={() => (open ? close() : void show())}
>
  <span class="ip-disc" data-sc={color}><Icon name={value} size={18} /></span>
  <span>{iconName(value)}</span>
  <Icon name="keyboard_arrow_down" size={20} />
</button>

{#if open && trigger}
  <Popover anchor={trigger} {label} width={COLS * 40 + (COLS - 1) * 4 + 28} autofocus={false} onclose={() => (open = false)}>
    <div class="ip-grid" role="radiogroup" aria-label={label} bind:this={grid}>
      {#each SECTOR_ICONS as icon, i (icon)}
        <button
          type="button"
          class="ip-cell sl"
          role="radio"
          aria-checked={icon === value}
          aria-label={iconName(icon)}
          title={iconName(icon)}
          tabindex={i === focusIndex ? 0 : -1}
          onclick={() => pick(icon)}
          onkeydown={(e) => onkeydown(e, i)}
          onfocus={() => (focusIndex = i)}
        >
          <Icon name={icon} size={24} />
        </button>
      {/each}
    </div>
  </Popover>
{/if}

<style>
  .ip-trigger {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 40px;
    padding: 0 10px 0 6px;
    border: 1px solid var(--md-sys-color-outline-strong);
    border-radius: var(--shape-full);
    background-color: transparent;
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .ip-disc {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--sc);
    color: var(--sc-on);
  }

  .ip-grid {
    display: grid;
    grid-template-columns: repeat(6, 40px);
    gap: 4px;
  }

  .ip-cell {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background-color: transparent;
    color: var(--md-sys-color-on-surface-variant);
  }

  .ip-cell[aria-checked='true'] {
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }
</style>
