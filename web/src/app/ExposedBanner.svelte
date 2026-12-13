<!--
  The warning across the top of the app while the server listens beyond this
  machine with no passcode. "Set a passcode" opens Settings → Security. It
  can't be turned off for good, only dismissed for this browser session (it
  is back in a new one, and goes once a passcode is set).
-->
<script lang="ts">
  import { router } from '../lib/router.svelte.ts';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';

  const KEY = 'slipstream:exposed-dismissed';

  function wasDismissed(): boolean {
    try {
      return sessionStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  }

  let dismissed = $state(wasDismissed());

  function dismiss() {
    dismissed = true;
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      // Storage refused: it goes for this page only
    }
  }
</script>

{#if !dismissed}
  <div class="exposed" role="alert">
    <Icon name="warning" size={20} />
    <p>Slipstream is reachable from other devices and has no passcode.</p>
    <Button variant="text" small onclick={() => router.navigate({ name: 'settings', section: 'security' })}>Set a passcode</Button>
    <IconButton size="sm" icon="close" ariaLabel="Dismiss for this session" onclick={dismiss} />
  </div>
{/if}

<style>
  /* The page grid gains a row above the top bar while the banner shows */
  :global(#app:has(> .exposed)) {
    grid-template-rows: auto var(--top-h) minmax(0, 1fr) var(--sb-row, var(--sb-tucked));
  }

  .exposed {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 4px 12px 4px 20px;
    background: var(--due-bg);
    color: var(--due-fg);
    --sl-c: var(--due-fg);
  }

  p {
    flex: 1 1 auto;
    margin: 0;
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .exposed :global(.btn) {
    color: var(--due-fg);
  }
</style>
