<!--
  The shortcut sheet (`?`): a small M3 dialog listing the board's keys, on the
  shared Dialog. Escape, the Close button or a press on the scrim closes it,
  and focus goes back to where it was.
-->
<script lang="ts">
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';

  interface Props {
    reduced?: boolean;
    onclose: () => void;
  }

  let { reduced = false, onclose }: Props = $props();

  const KEYS: { keys: string[]; what: string }[] = [
    { keys: ['n'], what: 'New task' },
    { keys: ['/'], what: 'Search' },
    { keys: ['j', 'k'], what: 'Next and previous task' },
    { keys: ['[', ']'], what: 'Previous and next board' },
    { keys: ['Shift', '1–9'], what: 'Go to board 1–9' },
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
  const JOIN: Record<string, string> = { 'j k': '/', '[ ]': '/', 'Shift 1–9': '+', '1 4': '–', 'Shift F10': '+' };
</script>

<Dialog labelledby="shortcut-sheet-title" width={440} {reduced} {onclose}>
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
    <Button variant="text" autofocus onclick={onclose}>Close</Button>
  </div>
</Dialog>

<style>
  h2 {
    margin: 0 0 16px;
    font: 400 calc(24px * var(--text-scale))/calc(32px * var(--text-scale)) var(--font-ui);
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
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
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
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .join {
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .note {
    margin: 16px 0 0;
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 12px;
  }
</style>
