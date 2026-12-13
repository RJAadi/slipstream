<!--
  Progress: 0–100 %, set with the bar itself.
-->
<script lang="ts">
  import { useCard } from '../context.ts';
  import ProgressSlider from '../ProgressSlider.svelte';
  import TileFrame from '../TileFrame.svelte';
  import { fieldValue, valueKey, type TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec & { field: NonNullable<TileSpec['field']> };
  }

  let { spec }: Props = $props();
  const card = useCard();

  const stored = $derived(fieldValue(card.task, spec.field));
  const value = $derived(typeof stored === 'number' ? Math.round(Math.min(100, Math.max(0, stored))) : null);
  let live = $state<number | null>(null);
  const shown = $derived(live ?? value);

  function save(v: number) {
    live = null;
    if (v !== value) void card.edit.patch({ values: { ...card.task.values, [valueKey(spec.field)]: v } });
  }
</script>

<TileFrame {spec} area="prog">
  {#snippet label()}{spec.field.label}{/snippet}
  {#snippet aside()}{#if shown !== null}{shown} %{/if}{/snippet}
  <ProgressSlider value={value} label={spec.field.label} oninput={(v) => (live = v)} onchange={save} />
  {#if shown === null}<div class="x-empty">Not tracked.</div>{/if}
</TileFrame>
