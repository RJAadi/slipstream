<!--
  A 0–100 % slider drawn as the card's progress bar. It saves when released;
  arrow keys move it in 5 % steps.
-->
<script lang="ts">
  interface Props {
    value: number | null;
    label: string;
    /** Called while dragging, for a live read-out. */
    oninput?: (value: number) => void;
    onchange: (value: number) => void;
  }

  let { value, label, oninput, onchange }: Props = $props();

  let live = $state<number | null>(null);
  const shown = $derived(live ?? value ?? 0);
</script>

<input
  class="prog"
  type="range"
  min="0"
  max="100"
  step="5"
  value={shown}
  aria-label={label}
  aria-valuetext="{shown} %"
  style:--p="{shown}%"
  oninput={(e) => {
    live = +(e.currentTarget as HTMLInputElement).value;
    oninput?.(live);
  }}
  onchange={(e) => {
    const v = +(e.currentTarget as HTMLInputElement).value;
    live = null;
    onchange(v);
  }}
/>

<style>
  .prog {
    width: 100%;
    height: 20px;
    margin: 0;
    background: transparent;
    cursor: pointer;
    appearance: none;
    -webkit-appearance: none;
  }

  .prog::-webkit-slider-runnable-track {
    height: 6px;
    border-radius: 3px;
    background: linear-gradient(to right, var(--sc) var(--p), color-mix(in srgb, var(--sc-ink) 16%, transparent) var(--p));
  }

  .prog::-moz-range-track {
    height: 6px;
    border-radius: 3px;
    background: linear-gradient(to right, var(--sc) var(--p), color-mix(in srgb, var(--sc-ink) 16%, transparent) var(--p));
  }

  .prog::-webkit-slider-thumb {
    width: 4px;
    height: 16px;
    margin-top: -5px;
    border: 0;
    border-radius: 2px;
    background: var(--sc);
    opacity: 0;
    transition: opacity var(--dur-short4) linear;
    -webkit-appearance: none;
  }

  .prog::-moz-range-thumb {
    width: 4px;
    height: 16px;
    border: 0;
    border-radius: 2px;
    background: var(--sc);
    opacity: 0;
  }

  .prog:hover::-webkit-slider-thumb,
  .prog:focus-visible::-webkit-slider-thumb {
    opacity: 1;
  }

  .prog:hover::-moz-range-thumb,
  .prog:focus-visible::-moz-range-thumb {
    opacity: 1;
  }

  .prog:focus-visible {
    outline-offset: 4px;
    border-radius: 4px;
  }
</style>
