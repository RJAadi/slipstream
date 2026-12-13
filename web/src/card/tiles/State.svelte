<!--
  State: To do, In progress or Landed, and the hold when there is one.
-->
<script lang="ts">
  import type { Task } from '@slipstream/shared';
  import Button from '../../ui/Button.svelte';
  import { whenShort } from '../../board/when.ts';
  import { useCard } from '../context.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  type Status = Task['status'];
  const OPTIONS: { status: Status; label: string; dot: string }[] = [
    { status: 'todo', label: 'To do', dot: 'var(--md-sys-color-outline-strong)' },
    { status: 'in_progress', label: 'In progress', dot: 'var(--md-sys-color-primary)' },
    { status: 'landed', label: 'Landed', dot: 'var(--ok-fg)' },
  ];

  const status = $derived(card.task.status);
  const options = $derived(card.edit.creating ? OPTIONS.filter((o) => o.status !== 'landed') : OPTIONS);
  const holdUntil = $derived(card.task.holdUntil && status !== 'landed' ? Date.parse(card.task.holdUntil) : null);

  async function set(next: Status) {
    if (next === status) return;
    if (card.edit.creating) return card.edit.patch({ status: next });
    if (next === 'landed') return card.edit.op('land');
    if (status === 'landed') await card.edit.op('unland');
    if (next === 'in_progress') await card.edit.op('start');
    else if (status === 'in_progress') await card.edit.patch({ status: 'todo' });
  }
</script>

<TileFrame {spec} area="sel">
  {#snippet label()}State{/snippet}
  <div class="x-opts" role="radiogroup" aria-label="State">
    {#each options as o (o.status)}
      <button
        type="button"
        class="x-opt sl"
        class:no-dot={o.status !== status}
        role="radio"
        aria-checked={o.status === status}
        style:--dot={o.dot}
        onclick={() => set(o.status)}>{o.label}</button
      >
    {/each}
  </div>
  {#if holdUntil}
    <div class="hold">
      <span class="x-empty">Holding until {whenShort(holdUntil, card.now, card.clock)}</span>
      <Button variant="text" small onclick={() => card.edit.op('unhold')}>Stop holding</Button>
    </div>
  {/if}
</TileFrame>

<style>
  .hold {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 12px;
  }

  .hold :global(.btn-text) {
    margin-left: 0;
  }
</style>
