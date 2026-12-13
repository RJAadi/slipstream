<script lang="ts">
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import Clock from './Clock.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state, time }: Props = $props();
</script>

<div class="topbar">
  <div class="brand">
    <svg class="brand-mark" viewBox="0 0 36 36" fill="currentColor">
      <circle cx="18" cy="18" r="16" fill="var(--md-sys-color-primary)" />
      <path d="M18 8 L26 18 L18 28 L10 18 Z" fill="var(--md-sys-color-on-primary)" />
    </svg>
    <span class="brand-name">Slipstream</span>
  </div>

  <Clock {state} {time} />

  <div class="spacer"></div>

  <div class="search">
    <Icon name="search" size={24} />
    <input type="text" placeholder="Search" />
    <kbd>/</kbd>
  </div>

  <IconButton icon="notifications" ariaLabel="Notifications" />
  <IconButton icon="palette" ariaLabel="Themes" />
  <IconButton icon="settings" ariaLabel="Settings" />
</div>

<style>
  .topbar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 12px 0 20px;
    min-width: 0;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-right: 12px;
  }

  .brand-mark {
    width: 36px;
    height: 36px;
    flex: none;
  }

  .brand-name {
    font: 500 22px/28px var(--font-ui);
    white-space: nowrap;
  }

  .spacer {
    flex: 1 1 auto;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 48px;
    width: 380px;
    min-width: 220px;
    padding: 0 12px 0 16px;
    border-radius: var(--shape-full);
    background: var(--md-sys-color-surface-lowest);
    color: var(--md-sys-color-on-surface-variant);
    flex: 0 1 auto;
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font: 400 16px/24px var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .search input::placeholder {
    color: var(--md-sys-color-on-surface-3);
    opacity: 1;
  }

  .search kbd {
    display: grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    padding: 0 6px;
    border-radius: var(--shape-sm);
    background: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface-3);
    font: 500 11px/16px var(--font-ui);
  }

  :global([data-mode='dark']) .search {
    background: var(--md-sys-color-surface-low);
  }
</style>
