<!--
  Link: the task's one URL, opening in a new tab; the pencil edits it.
-->
<script lang="ts">
  import Icon from '../../ui/Icon.svelte';
  import { useCard } from '../context.ts';
  import LinkValue from '../LinkValue.svelte';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();
  let value = $state<LinkValue>();
</script>

<TileFrame {spec} area="link">
  {#snippet label()}<Icon name="link" size={16} />Link{/snippet}
  {#snippet aside()}
    {#if card.task.link}
      <button type="button" class="x-mini sl" aria-label="Edit link" onclick={() => value?.edit()}>
        <Icon name="edit" size={16} />
      </button>
    {/if}
  {/snippet}
  <LinkValue
    bind:this={value}
    value={card.task.link}
    label="Link"
    emptyText="No link."
    onsave={(link) => card.edit.patch({ link })}
  />
</TileFrame>

<style>
  .x-mini {
    width: 24px;
    height: 24px;
    margin: -4px -4px -4px 0;
  }
</style>
