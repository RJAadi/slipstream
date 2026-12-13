<!--
  M3 menu anchored to a button. Rendered at the end of <body> so no board,
  scroll area or containment context can clip or offset it.
-->
<script lang="ts" module>
  export type MenuEntry =
    | { kind: 'header'; text: string }
    | { kind: 'separator' }
    | { kind: 'note'; text: string }
    | {
        kind: 'item';
        label: string;
        icon?: string;
        /** Set for radio items (true on the current one), which lead with a check mark. */
        checked?: boolean;
        onselect: () => void;
      };
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    anchor: HTMLElement;
    entries: MenuEntry[];
    label: string;
    reduced?: boolean;
    onclose: () => void;
  }

  let { anchor, entries, label, reduced = false, onclose }: Props = $props();

  let menu: HTMLDivElement;
  let pos = $state({ left: 0, top: 0, origin: 'top right' });

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function items(): HTMLButtonElement[] {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]'));
  }

  function place() {
    const r = anchor.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8));
    const below = r.bottom + 4;
    const above = below + h > innerHeight - 8 && r.top - h - 4 > 8;
    pos = { left, top: above ? r.top - h - 4 : below, origin: above ? 'bottom right' : 'top right' };
  }

  function close(returnFocus: boolean) {
    onclose();
    if (returnFocus) anchor.focus({ preventScroll: true });
  }

  function choose(entry: Extract<MenuEntry, { kind: 'item' }>) {
    close(true);
    entry.onselect();
  }

  function onkeydown(e: KeyboardEvent) {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      (list[i + 1] ?? list[0])?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      (list[i - 1] ?? list[list.length - 1])?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      (e.key === 'Home' ? list[0] : list[list.length - 1])?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') {
      close(false);
    }
  }

  onMount(() => {
    place();
    tick().then(() => {
      const list = items();
      (list.find((b) => b.getAttribute('aria-checked') === 'true') ?? list[0])?.focus({ preventScroll: true });
    });

    // Close on a press anywhere else (the anchor toggles the menu itself), or when the page moves.
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menu.contains(target) && !anchor.contains(target)) close(false);
    };
    const onMove = () => close(false);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onMove);
    document.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onMove);
      document.removeEventListener('scroll', onMove, true);
    };
  });
</script>

<!-- Moved to the body; the hidden placeholder keeps this component's place, so a block holding it never loses track of its own nodes -->
<div class="portal-home" hidden>
  <div
    bind:this={menu}
    use:portal
    class="menu"
    class:reduced
    role="menu"
    tabindex="-1"
    aria-label={label}
    style:left="{pos.left}px"
    style:top="{pos.top}px"
    style:transform-origin={pos.origin}
    {onkeydown}
  >
    {#each entries as entry, i (i)}
      {#if entry.kind === 'header'}
        <div class="mh" role="presentation">{entry.text}</div>
      {:else if entry.kind === 'separator'}
        <div class="md" role="separator"></div>
      {:else if entry.kind === 'note'}
        <div class="menu-note" role="presentation">{entry.text}</div>
      {:else if entry.checked !== undefined}
        <button
          type="button"
          class="mi sl"
          class:is-current={entry.checked}
          role="menuitemradio"
          aria-checked={entry.checked}
          onclick={() => choose(entry)}
        >
          {#if entry.checked}<Icon name="check" size={20} />{:else}<span class="mi-pad"></span>{/if}
          <span class="mi-t">{entry.label}</span>
        </button>
      {:else}
        <button type="button" class="mi sl" role="menuitem" onclick={() => choose(entry)}>
          {#if entry.icon}<span class="mi-i"><Icon name={entry.icon} size={20} /></span>{/if}
          <span class="mi-t">{entry.label}</span>
        </button>
      {/if}
    {/each}
  </div>
</div>

<style>
  .menu {
    position: fixed;
    z-index: 80;
    min-width: 232px;
    max-width: 320px;
    padding: 6px;
    border-radius: var(--shape-lg);
    background: var(--menu-bg);
    color: var(--md-sys-color-on-surface);
    box-shadow: var(--elev-3);
    outline: 0;
    animation: menu-in var(--dur-short4) var(--ease-emphasized-decel);
  }

  .menu.reduced {
    animation-duration: 1ms;
  }

  @keyframes menu-in {
    from {
      opacity: 0;
      transform: scaleY(0.85);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .mh {
    padding: 8px 12px;
    font: 500 14px/20px var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .mi {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-md);
    background-color: transparent;
    text-align: left;
    color: var(--md-sys-color-on-surface);
    font: 400 14px/20px var(--font-ui);
  }

  .mi-i {
    display: contents;
    color: var(--md-sys-color-on-surface-variant);
  }

  .mi-pad {
    width: 20px;
    flex: none;
  }

  .mi-t {
    flex: 1;
    white-space: nowrap;
  }

  .mi.is-current {
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }

  .md {
    height: 1px;
    margin: 6px 4px;
    background: var(--md-sys-color-outline-variant);
  }

  .menu-note {
    max-width: 300px;
    padding: 2px 12px 6px;
    font: 400 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  @media (pointer: coarse) {
    .mi {
      height: 48px;
    }
  }
</style>
