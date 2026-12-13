<!--
  Checklist: a progress bar and the items. Tick the box to toggle, edit the text
  in place, drag the handle (or Alt+↑/↓) to reorder, and remove with ×. A long
  list shows its first five items and a "+N more" row that lists the rest.
-->
<script lang="ts">
  import type { Task } from '@slipstream/shared';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import { useCard } from '../context.ts';
  import { refocusOpener } from '../opener.ts';
  import TileFrame from '../TileFrame.svelte';
  import { checklistShown, type TileSpec } from '../tiles.ts';

  type Item = Task['checklist'][number];

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();
  const uid = $props.id();

  const items = $derived(card.task.checklist);
  const done = $derived(items.filter((i) => i.done).length);

  // A long list shows its first items until "+N more" opens it up
  let expanded = $state(false);
  const shown = $derived(items.slice(0, checklistShown(items.length, expanded)));
  const hidden = $derived(items.length - shown.length);

  function showAll() {
    const first = items[shown.length]?.id;
    expanded = true;
    queueMicrotask(() => list?.querySelector<HTMLInputElement>(`[data-item="${first}"] input`)?.focus());
  }

  function newId(): string {
    return globalThis.crypto?.randomUUID?.() ?? `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }

  function save(next: Item[]) {
    void card.edit.patch({ checklist: next });
  }

  function toggle(item: Item) {
    save(items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)));
  }

  function rename(item: Item, text: string) {
    if (!items.some((i) => i.id === item.id)) return;
    const clean = text.trim();
    if (!clean) return remove(item);
    if (clean !== item.text) save(items.map((i) => (i.id === item.id ? { ...i, text: clean } : i)));
  }

  function remove(item: Item) {
    save(items.filter((i) => i.id !== item.id));
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return;
    if (to >= shown.length) expanded = true;
    const next = [...items];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    save(next);
  }

  // ---- Adding ----
  let adding = $state(false);
  let draft = $state('');
  let addInput = $state<HTMLInputElement>();

  function startAdding() {
    adding = true;
    expanded = true;
    queueMicrotask(() => addInput?.focus());
  }

  function add() {
    const text = draft.trim();
    if (!text) return;
    save([...items, { id: newId(), text, done: false }]);
    draft = '';
  }

  function onAddKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      draft = '';
      refocusOpener(addInput);
      adding = false;
    }
  }

  function onItemKey(e: KeyboardEvent, item: Item, index: number) {
    const input = e.currentTarget as HTMLInputElement;
    // Enter saves and Escape puts the text back, with focus staying on the item; Escape with nothing to put back closes the card
    if (e.key === 'Enter') {
      e.preventDefault();
      rename(item, input.value);
    } else if (e.key === 'Escape' && input.value !== item.text) {
      e.preventDefault();
      e.stopPropagation();
      input.value = item.text;
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(index, index + (e.key === 'ArrowUp' ? -1 : 1));
      const id = item.id;
      queueMicrotask(() => list?.querySelector<HTMLInputElement>(`[data-item="${id}"] input`)?.focus());
    } else if (e.key === 'Backspace' && input.value === '') {
      e.preventDefault();
      remove(item);
    }
  }

  // ---- Dragging to reorder ----
  let list = $state<HTMLUListElement>();
  let drag = $state<{ id: string; from: number; to: number; dy: number; h: number } | null>(null);

  function startDrag(e: PointerEvent, index: number, item: Item) {
    if (e.button !== 0 || !list) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > li[data-item]'));
    const mids = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return b.top + b.height / 2;
    });
    const h = rows[index].getBoundingClientRect().height + 2;
    const startY = e.clientY;
    drag = { id: item.id, from: index, to: index, dy: 0, h };

    const onMove = (ev: PointerEvent) => {
      if (!drag) return;
      const dy = ev.clientY - startY;
      const y = mids[index] + dy;
      let to = 0;
      for (let i = 0; i < mids.length; i++) if (i !== index && y > mids[i]) to++;
      drag = { ...drag, dy, to };
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      const d = drag;
      drag = null;
      if (d) move(d.from, d.to);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  }

  function shift(index: number): number {
    if (!drag || index === drag.from) return 0;
    if (drag.from < index && index <= drag.to) return -drag.h;
    if (drag.to <= index && index < drag.from) return drag.h;
    return 0;
  }
</script>

<TileFrame {spec} area="chk">
  {#snippet label()}<Icon name="checklist" size={16} />Checklist{/snippet}
  {#snippet aside()}{#if items.length}{done} of {items.length}{/if}{/snippet}

  {#if items.length}
    <div class="chk-bar" aria-hidden="true"><b style:clip-path="inset(0 {100 - Math.round((done / items.length) * 100)}% 0 0 round 3px)"></b></div>
    <ul class="chk-list" bind:this={list} class:dragging={!!drag}>
      {#each shown as item, index (item.id)}
        <li
          data-item={item.id}
          class:done={item.done}
          class:lifted={drag?.id === item.id}
          style:transform={drag ? `translateY(${drag.id === item.id ? drag.dy : shift(index)}px)` : null}
        >
          <button
            type="button"
            class="chk-box"
            role="checkbox"
            aria-checked={item.done}
            aria-label={item.text}
            onclick={() => toggle(item)}
          >
            <Icon name={item.done ? 'check_box-fill' : 'check_box_outline_blank'} size={20} />
          </button>
          <input
            class="x-input chk-text"
            value={item.text}
            aria-label="Item {index + 1} of {items.length}"
            aria-describedby="cl-hint-{uid}"
            onkeydown={(e) => onItemKey(e, item, index)}
            onblur={(e) => rename(item, (e.currentTarget as HTMLInputElement).value)}
          />
          <button type="button" class="x-mini sl chk-act" aria-label="Remove {item.text}" onclick={() => remove(item)}>
            <Icon name="close" size={18} />
          </button>
          <span
            class="x-mini chk-act chk-grip"
            role="button"
            tabindex="-1"
            aria-label="Drag to reorder"
            title="Drag to reorder · Alt+↑/↓"
            onpointerdown={(e) => startDrag(e, index, item)}
          >
            <Icon name="drag_indicator" size={18} />
          </span>
        </li>
      {/each}
      {#if hidden}
        <li class="chk-more-row">
          <button
            type="button"
            class="chk-more sl"
            aria-label="Show {hidden} more checklist {hidden === 1 ? 'item' : 'items'}"
            onclick={showAll}>+{hidden} more</button
          >
        </li>
      {/if}
    </ul>
    <p class="cl-vh" id="cl-hint-{uid}">Drag the handle, or press Alt with the up or down arrow, to move an item.</p>
  {:else if !adding}
    <div class="x-empty">No checklist yet.</div>
  {/if}

  {#if adding}
    <div class="chk-add">
      <Icon name="add" size={20} />
      <input
        bind:this={addInput}
        bind:value={draft}
        class="x-input"
        placeholder="New item, then Enter"
        aria-label="New checklist item"
        onkeydown={onAddKey}
        onblur={() => {
          add();
          adding = false;
        }}
      />
    </div>
  {:else}
    <Button variant="text" small icon="add" opener onclick={startAdding}>Add item</Button>
  {/if}
</TileFrame>

<style>
  /* Read out with each item, not shown */
  .cl-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .chk-list {
    display: flex;
    flex-direction: column;
    margin: 2px 0 0;
    padding: 0;
    list-style: none;
  }

  .chk-list li {
    position: relative;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    border-radius: var(--shape-sm);
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    transition: transform var(--dur-short4) var(--ease-emphasized);
  }

  .chk-list li.lifted {
    z-index: 1;
    background: var(--sc-cc);
    box-shadow: var(--elev-3);
    transition: none;
  }

  .chk-box {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex: none;
    margin-left: -4px;
    padding: 0;
    border: 0;
    border-radius: var(--shape-sm);
    background: transparent;
    color: var(--sc-ink);
  }

  li.done .chk-box {
    color: var(--sc);
  }

  .chk-text {
    flex: 1 1 auto;
    margin-left: 0;
  }

  /* "+N more": lines up with the item text, in the tile's ink */
  .chk-more {
    height: 28px;
    margin-left: 22px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--shape-sm);
    background-color: transparent;
    font: 500 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    color: var(--sc-ink);
    cursor: pointer;
    --sl-c: var(--sc-ink);
  }

  li.done .chk-text {
    color: var(--sc-ink);
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--sc-ink) 40%, transparent);
  }

  .chk-act {
    opacity: 0;
    transition: opacity var(--dur-short4) linear;
  }

  .chk-grip {
    cursor: grab;
    touch-action: none;
  }

  .chk-list.dragging .chk-grip {
    cursor: grabbing;
  }

  li:hover .chk-act,
  li:focus-within .chk-act,
  li.lifted .chk-act {
    opacity: 1;
  }

  @media (pointer: coarse) {
    .chk-act {
      opacity: 1;
    }
  }

  .chk-add {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    color: var(--sc-ink);
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }
</style>
