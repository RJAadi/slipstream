<!--
  M3 snackbar on the inverse surface, with an optional action (Undo) in
  inverse primary; a task's title shows in bold. It stays in the page as a
  polite live region, so each new message is announced; a newer message
  replaces the one on screen. While it is pointed at or has focus it is held
  (`onhold`), so its time doesn't run out under the pointer or the keyboard.
-->
<script lang="ts">
  import type { Snack } from '../lib/state.svelte.ts';
  import RichText from './RichText.svelte';

  interface Props {
    snack: Snack | null;
    ondismiss: (id: number) => void;
    /** Whether the snackbar is pointed at or has focus now. */
    onhold?: (held: boolean) => void;
  }

  let { snack, ondismiss, onhold }: Props = $props();

  let bar: HTMLDivElement;
  let pointed = $state(false);
  let focused = $state(false);
  const held = $derived(!!snack && (pointed || focused));
  $effect(() => onhold?.(held));

  // The last message stays rendered while the snackbar slides away
  let last: Snack | null = null;
  const shown = $derived.by(() => (snack ? (last = snack) : last));

  function act() {
    const current = snack;
    if (!current?.action) return;
    ondismiss(current.id);
    current.action.run();
  }
</script>

<div
  bind:this={bar}
  class="snackbar"
  class:is-on={!!snack}
  role="status"
  aria-live="polite"
  onpointerenter={() => (pointed = true)}
  onpointerleave={() => (pointed = false)}
  onfocusin={() => (focused = true)}
  onfocusout={(e) => (focused = bar.contains(e.relatedTarget as Node | null))}
>
  {#if shown}
    {#key shown.id}
      <span class="snackbar-text"><RichText text={shown.parts} /></span>
      {#if shown.action}
        <button type="button" class="snackbar-act sl" tabindex={snack ? 0 : -1} onclick={act}>{shown.action.label}</button>
      {/if}
    {/key}
  {/if}
</div>

<style>
  .snackbar {
    position: fixed;
    /* Above the tucked standby row when there is one (set in app.css) */
    bottom: var(--snack-bottom, 24px);
    /* Centred on the page, or on the Settings sheet while it is open (SettingsSheet sets these) */
    left: var(--snack-left, 50%);
    z-index: 85;
    display: flex;
    align-items: center;
    gap: 4px;
    max-width: min(560px, calc(var(--snack-room, 100vw) - 32px));
    min-height: 48px;
    padding: 0 8px 0 16px;
    border-radius: var(--shape-md);
    background: var(--md-sys-color-inverse-surface);
    color: var(--md-sys-color-inverse-on-surface);
    box-shadow: var(--elev-3);
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    opacity: 0;
    pointer-events: none;
    transform: translate(-50%, 12px);
    transition:
      transform var(--dur-medium2) var(--ease-emphasized),
      opacity var(--dur-short4) linear;
  }

  .snackbar.is-on {
    opacity: 1;
    pointer-events: auto;
    transform: translate(-50%, 0);
  }

  .snackbar:not(:has(.snackbar-act)) {
    padding-right: 16px;
  }

  .snackbar-text {
    padding: 14px 0;
  }

  .snackbar-text :global(b) {
    font-weight: 600;
  }

  .snackbar-act {
    flex: none;
    height: 40px;
    margin-left: 8px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-full);
    background-color: transparent;
    color: var(--md-sys-color-inverse-primary);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    --sl-c: var(--md-sys-color-inverse-primary);
  }

  .snackbar-act:focus-visible {
    outline-color: var(--md-sys-color-inverse-primary);
  }

  @media (prefers-reduced-motion: reduce) {
    .snackbar {
      transition-duration: 1ms;
    }
  }
</style>
