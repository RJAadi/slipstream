<!--
  Created: when the task was made. Without a Repeat tile on the card it also
  says whether the task repeats.
-->
<script lang="ts">
  import { formatClock } from '@slipstream/shared';
  import Icon from '../../ui/Icon.svelte';
  import { repeatLabel } from '../../board/face.ts';
  import { useCard } from '../context.ts';
  import { dayAndTime, dayWord } from '../format.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
    /** The explode key, when the tile stands in for another strip segment. */
    k?: string;
    /** Say whether the task repeats (when the card has no Repeat tile). */
    repeatLine: boolean;
  }

  let { spec, k, repeatLine }: Props = $props();
  const card = useCard();

  const created = $derived(Date.parse(card.task.createdAt));
  const updated = $derived(Date.parse(card.task.updatedAt));
  const second = $derived.by(() => {
    if (card.edit.creating) return 'Not saved yet';
    if (repeatLine) return card.task.repeat ? `Repeats ${repeatLabel(card.task.repeat).toLowerCase()}` : 'Does not repeat';
    return updated > created + 60_000 ? `Changed ${dayAndTime(updated, card.now, card.clock)}` : 'Not changed since';
  });
</script>

<TileFrame spec={{ ...spec, k: k ?? spec.k }} area="filed">
  {#snippet label()}<Icon name="history" size={16} />Created{/snippet}
  {#if card.edit.creating}
    <div class="x-kv"><b>Now</b></div>
  {:else}
    <div class="x-kv"><b>{formatClock(created, card.clock)}</b> {dayWord(created, card.now, card.clock.tz)}</div>
  {/if}
  <div class="x-empty">{second}</div>
</TileFrame>
