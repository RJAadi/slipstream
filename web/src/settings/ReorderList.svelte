<!--
  A list in Settings whose order is saved: each row has a handle to drag it,
  or to move it with the arrow keys (Up, Down, Home, End) while the handle has
  focus. Rows slide to their new places with the app's FLIP (reduced motion:
  they just move). A drag shows the order as it goes and saves it once on
  release; a key saves at once. Each move is announced. The row's own content
  (`row`) sits beside the handle.
-->
<script lang="ts" generics="T extends { id: string }">
  import { tick, type Snippet } from 'svelte';
  import { reorder } from '../motion/flip.ts';
  import Icon from '../ui/Icon.svelte';
  import { moveItem } from './reorder.ts';

  interface Props {
    items: T[];
    /** The list's accessible name. */
    label: string;
    /** An item's name, for its handle and the announcement. */
    name: (item: T) => string;
    /** The new order, every id, first to last. */
    onreorder: (ids: string[]) => void;
    reduced: boolean;
    /** Smaller rows, for a list inside an editor. */
    dense?: boolean;
    row: Snippet<[T]>;
  }

  let { items, label, name, onreorder, reduced, dense = false, row }: Props = $props();

  const uid = $props.id();
  let list: HTMLUListElement;
  /** The order on screen while a row is dragged. */
  let dragOrder = $state<string[] | null>(null);
  let dragId = $state<string | null>(null);
  let said = $state('');

  const byId = $derived(new Map(items.map((item) => [item.id, item])));
  const shown = $derived.by(() => {
    if (!dragOrder) return items;
    const placed = dragOrder.flatMap((id) => byId.get(id) ?? []);
    // A row that arrived during the drag goes at the end until it is over
    return [...placed, ...items.filter((item) => !dragOrder!.includes(item.id))];
  });

  const ids = () => items.map((item) => item.id);

  function announce(item: T, order: string[]) {
    said = `${name(item)} moved to ${order.indexOf(item.id) + 1} of ${order.length}`;
  }

  async function focusHandle(id: string) {
    await tick();
    list?.querySelector<HTMLElement>(`:scope > li > [data-handle="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }

  function onkeydown(e: KeyboardEvent, item: T) {
    const order = ids();
    const from = order.indexOf(item.id);
    const to =
      e.key === 'ArrowUp' ? from - 1 : e.key === 'ArrowDown' ? from + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    if (to < 0 || to >= order.length || to === from) return;
    const next = moveItem(order, from, to);
    onreorder(next);
    announce(item, next);
    void focusHandle(item.id);
  }

  /** Where the pointer would put the dragged row: before the first other row whose middle is below it. */
  function slotAt(clientY: number, id: string): number {
    const top = list.getBoundingClientRect().top;
    const others = Array.from(list.children).filter((li): li is HTMLElement => li instanceof HTMLElement && li.dataset.id !== id);
    // Layout positions (offsetTop ignores the rows' FLIP transforms, so the slot doesn't flicker as they slide)
    const index = others.findIndex((li) => clientY - top < li.offsetTop + li.offsetHeight / 2);
    return index < 0 ? others.length : index;
  }

  function onpointerdown(e: PointerEvent, item: T) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const start = ids();
    dragOrder = start;
    dragId = item.id;

    const move = (ev: PointerEvent) => {
      if (!dragOrder) return;
      const from = dragOrder.indexOf(item.id);
      const to = slotAt(ev.clientY, item.id);
      if (to !== from) dragOrder = moveItem(dragOrder, from, to);
    };
    const end = (save: boolean) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', cancel);
      const order = dragOrder;
      if (save && order && order.join('\n') !== start.join('\n')) {
        onreorder(order);
        announce(item, order);
      }
      dragOrder = null;
      dragId = null;
    };
    const up = () => end(true);
    const cancel = () => end(false);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', cancel);
  }
</script>

<ul class="rl" class:dense aria-label={label} bind:this={list}>
  {#each shown as item (item.id)}
    <li class="rl-item" class:dragging={dragId === item.id} data-id={item.id} animate:reorder={{ reduced }}>
      <button
        type="button"
        class="rl-handle"
        data-handle={item.id}
        aria-label="Move {name(item)}"
        aria-describedby="rl-hint-{uid}"
        onkeydown={(e) => onkeydown(e, item)}
        onpointerdown={(e) => onpointerdown(e, item)}
      >
        <Icon name="drag_indicator" size={20} />
      </button>
      <div class="rl-body">{@render row(item)}</div>
    </li>
  {/each}
</ul>
<p class="rl-vh" id="rl-hint-{uid}">Drag, or use the up and down arrow keys, to change the order.</p>
<p class="rl-vh" aria-live="polite">{said}</p>

<style>
  .rl {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rl.dense {
    gap: 4px;
  }

  .rl-item {
    position: relative;
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr);
    align-items: start;
    border-radius: var(--shape-lg);
    background: var(--rl-bg, var(--md-sys-color-surface-low));
    --tf-bg: var(--rl-bg, var(--md-sys-color-surface-low));
  }

  .dense .rl-item {
    border-radius: var(--shape-md);
  }

  /* Lifted while it is dragged: a moving thing gets a shadow */
  .rl-item.dragging {
    z-index: 1;
    box-shadow: var(--elev-4);
  }

  .rl-handle {
    display: grid;
    place-items: center;
    width: 32px;
    height: 64px;
    margin-left: 4px;
    padding: 0;
    border: 0;
    border-radius: var(--shape-md);
    background: transparent;
    color: var(--md-sys-color-on-surface-3);
    cursor: grab;
    touch-action: none;
  }

  /* A row whose controls start lower (a floating label above an outlined field) moves the handle with them */
  .dense .rl-handle {
    height: 48px;
    margin-top: var(--rl-handle-top, 0px);
  }

  .rl-handle:hover {
    color: var(--md-sys-color-on-surface);
  }

  .dragging .rl-handle {
    cursor: grabbing;
    color: var(--md-sys-color-primary);
  }

  .rl-body {
    min-width: 0;
  }

  .rl-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
