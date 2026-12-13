<!--
  The extended FAB, "New task" with its N key hint: bottom right, 28 px in and
  20 px above the standby row, riding the row as it grows and shrinks (the page
  grid's --sb-row; it eases with the row, and moves at once while the splitter
  is dragged). It hides while a task is dragged, and while quick add, which grows
  out of it, is open (explode.ts lifts it as it does a strip).
-->
<script lang="ts">
  import Icon from '../ui/Icon.svelte';

  interface Props {
    onopen: (fab: HTMLButtonElement) => void;
    el?: HTMLButtonElement;
  }

  let { onopen, el = $bindable() }: Props = $props();
</script>

<button bind:this={el} type="button" class="fab sl" aria-keyshortcuts="n" onclick={() => el && onopen(el)}>
  <Icon name="add" size={24} />
  <span>New task</span>
  <kbd aria-hidden="true">N</kbd>
</button>

<style>
  .fab {
    position: fixed;
    right: 28px;
    bottom: calc(var(--sb-tucked) + 20px);
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 12px;
    height: 56px;
    padding: 0 22px 0 16px;
    border: 0;
    border-radius: var(--shape-lg);
    background-color: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
    font: 500 calc(16px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
    box-shadow: var(--elev-3);
    --sl-c: var(--md-sys-color-on-primary);
    /* Up by however much taller the standby row is than tucked */
    transform: translateY(calc(var(--sb-tucked) - var(--sb-row, var(--sb-tucked))));
    transition:
      box-shadow var(--dur-short4) var(--ease-standard),
      border-radius var(--dur-short4) var(--ease-standard),
      opacity var(--dur-short4) linear,
      transform var(--dur-long1) var(--ease-emphasized);
  }

  .fab:hover {
    box-shadow: var(--elev-4);
  }

  .fab:active {
    border-radius: var(--shape-md);
  }

  /* The key cap is drawn as a stroke, so its letter sits on the primary itself (5.3:1, not 3.9:1 on a tint) */
  .fab kbd {
    margin-left: 2px;
    padding: 0 6px;
    border-radius: var(--shape-xs);
    background: transparent;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--md-sys-color-on-primary) 55%, transparent);
    font: 600 calc(12px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  /* The splitter is being dragged, or the page has just loaded: no easing */
  :global(#app.sb-resizing) .fab {
    transition:
      box-shadow var(--dur-short4) var(--ease-standard),
      border-radius var(--dur-short4) var(--ease-standard),
      opacity var(--dur-short4) linear;
  }

  :global(body.is-dragging) .fab {
    opacity: 0;
    pointer-events: none;
  }

  /* Quick add has grown out of it: the morphing shell stands in its place until it collapses back */
  .fab:global(.is-lifted) {
    visibility: hidden;
  }
</style>
