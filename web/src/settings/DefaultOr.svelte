<!--
  A board's own value for a setting that has an app-wide default (due-soon
  window, landed linger): "Use default (15 min)" or a duration of its own.
  Choosing the duration starts it at the default; clearing it goes back to
  the default.
-->
<script lang="ts">
  import { durationWords } from '../card/format.ts';
  import DurationInput from '../ui/DurationInput.svelte';
  import Segmented from '../ui/Segmented.svelte';

  interface Props {
    label: string;
    /** What it means, under the label. */
    hint: string;
    value: number | null;
    /** The app-wide default it falls back to. */
    fallback: number;
    presets?: number[];
    onchange: (value: number | null) => void;
  }

  let { label, hint, value, fallback, presets = [], onchange }: Props = $props();

  const uid = $props.id();
</script>

<div class="st-group" role="group" aria-labelledby="do-{uid}">
  <span class="st-cap" id="do-{uid}">{label}</span>
  <p class="st-hint">{hint}</p>
  <Segmented
    {label}
    options={[
      { value: false, label: `Use default (${durationWords(fallback)})` },
      { value: true, label: 'Own value' },
    ]}
    value={value !== null}
    onchange={(own) => own !== (value !== null) && onchange(own ? fallback : null)}
  />
  {#if value !== null}
    <div class="do-own"><DurationInput {value} {presets} {label} {onchange} /></div>
  {/if}
</div>

<style>
  .do-own {
    max-width: 360px;
  }
</style>
