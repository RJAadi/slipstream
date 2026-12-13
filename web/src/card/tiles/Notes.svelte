<!--
  Notes: markdown, rendered safely. Click the text (or the pencil) to edit the
  source; Ctrl+Enter or leaving the field saves, Escape puts it back.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '../../ui/Icon.svelte';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { autosize } from '../autosize.ts';
  import { refocusOpener } from '../opener.ts';
  import { useCard } from '../context.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  let editing = $state(false);
  let text = $state('');
  let area = $state<HTMLTextAreaElement>();

  const html = $derived(renderMarkdown(card.task.notes));

  function edit() {
    text = card.task.notes ?? '';
    editing = true;
    void tick().then(() => area?.focus());
  }

  /** Save the notes; by Ctrl+Enter (`refocus`), focus then goes back to the tile's opener. */
  function commit(refocus = false) {
    if (!editing) return;
    if (refocus) refocusOpener(area);
    editing = false;
    const next = text.trim() ? text.replace(/\s+$/, '') : null;
    if (next !== (card.task.notes ?? null)) void card.edit.patch({ notes: next });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      commit(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      refocusOpener(area);
      editing = false;
    }
  }

  /** A click on the rendered notes edits them, unless it was on a link. */
  function onViewClick(e: MouseEvent) {
    if ((e.target as Element).closest('a')) return;
    edit();
  }
</script>

<TileFrame {spec} area="rmk">
  {#snippet label()}<Icon name="notes" size={16} />Notes{/snippet}
  {#snippet aside()}
    {#if editing}
      Markdown · Ctrl+Enter saves
    {:else if html}
      <button type="button" class="x-mini sl" aria-label="Edit notes" data-opener onclick={edit}><Icon name="edit" size={16} /></button>
    {/if}
  {/snippet}

  {#if editing}
    <textarea
      bind:this={area}
      bind:value={text}
      class="x-input x-notes-edit"
      rows="4"
      aria-label="Notes (markdown)"
      placeholder="Write notes. **Bold**, `code`, lists and links work."
      use:autosize={text}
      onblur={() => commit()}
      {onkeydown}
    ></textarea>
  {:else if html}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="x-remarks" onclick={onViewClick}>{@html html}</div>
  {:else}
    <button type="button" class="x-empty notes-empty" data-opener onclick={edit}>No notes. Markdown is supported.</button>
  {/if}
</TileFrame>

<style>
  .x-remarks {
    max-width: 68ch;
    cursor: text;
    font: 400 calc(14px * var(--text-scale))/calc(22px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
    overflow-wrap: anywhere;
  }

  .x-remarks :global(p) {
    margin: 0 0 6px;
  }

  .x-remarks :global(p:last-child) {
    margin-bottom: 0;
  }

  .x-remarks :global(ul),
  .x-remarks :global(ol) {
    margin: 0 0 6px;
    padding-left: 20px;
  }

  .x-remarks :global(code) {
    padding: 0 4px;
    border-radius: var(--shape-xs);
    background: var(--sc-cc);
    font: 500 calc(13px * var(--text-scale))/calc(20px * var(--text-scale)) ui-monospace, 'Cascadia Mono', 'SF Mono', monospace;
  }

  .x-remarks :global(strong) {
    font-weight: 600;
    color: var(--md-sys-color-on-surface);
  }

  .x-remarks :global(a) {
    color: var(--md-sys-color-primary);
  }

  .x-notes-edit {
    min-height: 88px;
    font: 400 calc(14px * var(--text-scale))/calc(22px * var(--text-scale)) var(--font-ui);
  }

  .notes-empty {
    align-self: flex-start;
    padding: 0;
    border: 0;
    background: transparent;
    text-align: left;
    cursor: text;
  }
</style>
