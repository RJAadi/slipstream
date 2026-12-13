<!--
  The shortcut sheet (`?`): a small M3 dialog listing the board's keys. Escape,
  the Close button or a press on the scrim closes it, and focus goes back to
  where it was.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import Button from '../ui/Button.svelte';

  interface Props {
    reduced?: boolean;
    onclose: () => void;
  }

  let { reduced = false, onclose }: Props = $props();

  const KEYS: { keys: string[]; what: string }[] = [
    { keys: ['n'], what: 'New task' },
    { keys: ['/'], what: 'Search' },
    { keys: ['j', 'k'], what: 'Next and previous task' },
    { keys: ['Enter'], what: 'Open the task' },
    { keys: ['Esc'], what: 'Close' },
    { keys: ['l'], what: 'Land' },
    { keys: ['h'], what: 'Hold 1 h' },
    { keys: ['p'], what: 'Pin or unpin' },
    { keys: ['1', '4'], what: 'Priority: Low, Normal, High, Urgent' },
    { keys: ['a'], what: 'Acknowledge' },
    { keys: ['Del'], what: 'Move to trash' },
    { keys: ['Shift', 'F10'], what: 'Task actions (or the Menu key)' },
    { keys: ['?'], what: 'This list' },
  ];
  const JOIN: Record<string, string> = { 'j k': '/', '1 4': '–', 'Shift F10': '+' };

  let closeBtn = $state<HTMLButtonElement>();
  let returnTo: HTMLElement | null = null;

  function close() {
    onclose();
    if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      // The only control is Close: Tab stays on it
      e.preventDefault();
      closeBtn?.focus();
    }
  }

  onMount(() => {
    returnTo = document.activeElement as HTMLElement | null;
    closeBtn?.focus({ preventScroll: true });
  });
</script>

<div class="sheet" class:reduced>
  <div class="sheet-scrim" role="presentation" onclick={close}></div>
  <div
    class="sheet-box"
    role="dialog"
    aria-modal="true"
    aria-labelledby="shortcut-sheet-title"
    tabindex="-1"
    {onkeydown}
  >
    <h2 id="shortcut-sheet-title">Keyboard shortcuts</h2>
    <dl>
      {#each KEYS as row (row.what)}
        <div class="row">
          <dt>
            {#each row.keys as k, i (k)}
              {#if i > 0}<span class="join">{JOIN[row.keys.join(' ')]}</span>{/if}<kbd>{k}</kbd>
            {/each}
          </dt>
          <dd>{row.what}</dd>
        </div>
      {/each}
    </dl>
    <p class="note">On a focused task. Right-click or long-press a task for all its actions.</p>
    <div class="actions">
      <Button variant="text" bind:el={closeBtn} onclick={close}>Close</Button>
    </div>
  </div>
</div>

<style>
  .sheet {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: grid;
    place-items: center;
    padding: 24px;
  }

  .sheet-scrim {
    position: absolute;
    inset: 0;
    background: var(--md-sys-color-scrim);
    animation: sheet-fade var(--dur-medium2) linear;
  }

  .sheet-box {
    position: relative;
    width: min(440px, 100%);
    max-height: 100%;
    overflow-y: auto;
    padding: 24px 24px 16px;
    border-radius: var(--shape-xl);
    background: var(--card-bg);
    color: var(--md-sys-color-on-surface);
    box-shadow: var(--elev-3);
    outline: 0;
    animation: sheet-in var(--dur-medium2) var(--ease-emphasized-decel);
  }

  .reduced .sheet-scrim,
  .reduced .sheet-box {
    animation-duration: 1ms;
  }

  h2 {
    margin: 0 0 16px;
    font: 400 24px/32px var(--font-ui);
  }

  dl {
    display: grid;
    gap: 2px;
    margin: 0;
  }

  .row {
    display: grid;
    grid-template-columns: 112px 1fr;
    align-items: center;
    gap: 12px;
    min-height: 32px;
  }

  dt {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  dd {
    margin: 0;
    font: 400 14px/20px var(--font-ui);
  }

  kbd {
    display: inline-grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    padding: 0 6px;
    border-radius: var(--shape-sm);
    background: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface-variant);
    font: 500 12px/16px var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .join {
    font: 400 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .note {
    margin: 16px 0 0;
    font: 400 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 12px;
  }

  @keyframes sheet-fade {
    from {
      opacity: 0;
    }
  }

  @keyframes sheet-in {
    from {
      opacity: 0;
      transform: scale(0.94);
    }
  }
</style>
