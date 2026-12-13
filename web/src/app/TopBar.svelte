<script lang="ts">
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import type { TaskActions } from '../lib/actions.ts';
  import Clock from './Clock.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import NotificationsPanel from '../notify/NotificationsPanel.svelte';
  import SearchOverlay from '../search/SearchOverlay.svelte';
  import { searchState } from '../search/search.svelte.ts';
  import { bellRings, type Notifier } from '../notify/notifier.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
    notifier: Notifier;
    actions: TaskActions;
    onopen: (id: string) => void;
    onsearch: () => void;
    /** Settings → Motion or the OS asks for less motion: the bell stays still. */
    reduced: boolean;
  }

  let { state: app, time, notifier, actions, onopen, onsearch, reduced }: Props = $props();

  let bell = $state<HTMLButtonElement>();
  let searchInput = $state<HTMLInputElement>();
  let searchPill = $state<HTMLDivElement>();
  let panelOpen = $state(false);
  let searchQuery = $state('');
  let searchOpen = $state(false);

  const waiting = $derived(app.unacknowledged.length);
  // Rings while an alarm that went off is waiting; under reduced motion it only takes the alert colour
  const rings = $derived(bellRings(app.notifications));

  export function focusSearch() {
    searchInput?.focus();
  }

  export function setSearchQuery(q: string) {
    searchQuery = q;
    searchState.query = q;
    if (q && searchInput) {
      searchInput.focus();
      searchOpen = true;
    }
  }

  function handleSearchInput(e: Event) {
    const target = e.target as HTMLInputElement;
    searchQuery = target.value;
    searchState.query = searchQuery;
    searchOpen = !!searchQuery.trim();
  }

  function handleSearchKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      searchQuery = '';
      searchState.query = '';
      searchOpen = false;
      searchInput?.blur();
    }
  }

  function handleSearchFocus() {
    if (searchQuery.trim()) {
      searchOpen = true;
    }
  }
</script>

<div class="topbar">
  <div class="brand">
    <svg class="brand-mark" viewBox="0 0 36 36" fill="currentColor">
      <circle cx="18" cy="18" r="16" fill="var(--md-sys-color-primary)" />
      <path d="M18 8 L26 18 L18 28 L10 18 Z" fill="var(--md-sys-color-on-primary)" />
    </svg>
    <span class="brand-name">Slipstream</span>
  </div>

  <Clock state={app} {time} />

  <div class="spacer"></div>

  <div bind:this={searchPill} class="search">
    <Icon name="search" size={24} />
    <input
      bind:this={searchInput}
      type="text"
      placeholder="Search"
      value={searchQuery}
      oninput={handleSearchInput}
      onkeydown={handleSearchKeydown}
      onfocus={handleSearchFocus}
    />
    <kbd>/</kbd>
  </div>

  <IconButton
    bind:el={bell}
    ariaLabel="Notifications, {waiting} waiting"
    ariaHaspopup="dialog"
    ariaExpanded={panelOpen}
    onclick={() => (panelOpen = !panelOpen)}
  >
    <span class="bell" class:is-ringing={rings} class:swing={rings && !reduced}>
      <Icon name={rings ? 'notifications_active-fill' : 'notifications'} size={24} />
    </span>
    {#if waiting}<span class="badge" aria-hidden="true">{waiting > 99 ? '99+' : waiting}</span>{/if}
  </IconButton>
  <IconButton icon="palette" ariaLabel="Themes" />
  <IconButton icon="settings" ariaLabel="Settings" />
</div>

{#if panelOpen && bell}
  <NotificationsPanel state={app} now={time.now} {notifier} anchor={bell} onclose={() => (panelOpen = false)} />
{/if}

{#if searchOpen && searchPill && searchQuery.trim()}
  <SearchOverlay
    anchor={searchPill}
    query={searchQuery}
    state={app}
    {actions}
    onopen={(id) => {
      searchOpen = false;
      onopen(id);
    }}
    onclose={() => {
      searchOpen = false;
    }}
  />
{/if}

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

  .bell {
    position: relative;
    display: grid;
    transform-origin: 50% 12%;
  }

  .bell.is-ringing {
    color: var(--rem-icon);
  }

  .bell.swing {
    animation: bell 2.2s var(--ease-standard) infinite;
  }

  /* The count, in Overdue Red, at the bell's top right */
  .badge {
    position: absolute;
    top: 6px;
    left: 26px;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: var(--shape-full);
    background: var(--over-bg);
    color: var(--over-fg);
    box-shadow: 0 0 0 2px var(--page);
    font: 600 11px/18px var(--font-ui);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  @keyframes bell {
    0%,
    55%,
    100% {
      transform: rotate(0);
    }
    60% {
      transform: rotate(16deg);
    }
    66% {
      transform: rotate(-14deg);
    }
    72% {
      transform: rotate(9deg);
    }
    78% {
      transform: rotate(-5deg);
    }
    84% {
      transform: rotate(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bell.swing {
      animation: none;
    }
  }

  :global([data-mode='dark']) .search {
    background: var(--md-sys-color-surface-low);
  }
</style>
