<!--
  Title: the headline, edited in place (Enter saves, Escape puts it back), and
  a status line under it.
-->
<script lang="ts">
  import Icon from '../../ui/Icon.svelte';
  import { repeatLabel } from '../../board/face.ts';
  import { formatLinger, whenShort } from '../../board/when.ts';
  import { autosize } from '../autosize.ts';
  import { useCard } from '../context.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  let input = $state<HTMLTextAreaElement>();
  let editing = $state(false);
  let text = $state('');

  // Show the saved title unless it is being edited
  $effect(() => {
    if (!editing) text = card.task.title;
  });

  const size = $derived(text.length > 140 ? 's' : text.length > 60 ? 'm' : 'l');

  const status = $derived.by(() => {
    const t = card.task;
    const parts: string[] = [];
    if (t.status === 'landed' && t.landedAt) parts.push(`Landed ${whenShort(Date.parse(t.landedAt), card.now, card.clock)}`);
    else if (t.holdUntil) parts.push(`Holding until ${whenShort(Date.parse(t.holdUntil), card.now, card.clock)}`);
    else if (t.status === 'in_progress') {
      parts.push(
        t.timeTracked.runningSince
          ? `In progress for ${formatLinger(card.now - Date.parse(t.timeTracked.runningSince))}`
          : 'In progress'
      );
    } else parts.push(card.edit.creating ? 'New task' : 'To do');
    if (t.repeat) parts.push(`repeats ${repeatLabel(t.repeat).toLowerCase()}`);
    return parts.join(' · ');
  });

  function commit() {
    editing = false;
    const next = text.replace(/\s+/g, ' ').trim();
    if (!next && !card.edit.creating) {
      text = card.task.title;
      return;
    }
    if (next !== card.task.title) void card.edit.patch({ title: next });
    text = next;
  }

  // Enter saves and Escape puts the title back, with focus staying on it; Escape with nothing to put back closes the card
  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape' && text !== card.task.title) {
      e.preventDefault();
      e.stopPropagation();
      text = card.task.title;
      editing = false;
    }
  }
</script>

<TileFrame {spec} area="call">
  {#snippet label()}Title{/snippet}
  {#snippet aside()}
    {#if card.task.pinned}<Icon name="keep-fill" size={14} />Pinned{/if}
  {/snippet}
  <textarea
    bind:this={input}
    bind:value={text}
    class="x-input x-title"
    data-size={size}
    use:autosize={text}
    rows="1"
    maxlength="500"
    spellcheck="false"
    aria-label="Title"
    placeholder="What needs doing?"
    onfocus={() => (editing = true)}
    oninput={() => (editing = true)}
    onblur={commit}
    {onkeydown}
  ></textarea>
  <div class="x-sub">{status}</div>
</TileFrame>

<style>
  .x-title {
    display: block;
    overflow: hidden;
    font: 500 calc(28px * var(--text-scale))/calc(36px * var(--text-scale)) var(--font-ui);
    overflow-wrap: anywhere;
  }

  .x-title[data-size='m'] {
    font-size: calc(22px * var(--text-scale));
    line-height: calc(30px * var(--text-scale));
  }

  .x-title[data-size='s'] {
    font-size: calc(18px * var(--text-scale));
    line-height: calc(26px * var(--text-scale));
  }

  .x-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--sc-ink);
  }
</style>
