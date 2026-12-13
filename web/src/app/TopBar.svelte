<script lang="ts">
  import type { Id } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import type { TaskActions } from '../lib/actions.ts';
  import Clock from './Clock.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import NotificationsPanel from '../notify/NotificationsPanel.svelte';
  import SearchField from '../search/SearchField.svelte';
  import { bellRings, type Notifier } from '../notify/notifier.ts';
  import { router } from '../lib/router.svelte.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
    notifier: Notifier;
    /** For the search results' Restore. */
    actions: TaskActions;
    /** Open a task's card (a search result). */
    onopen: (id: Id) => void;
    /** Settings → Motion or the OS asks for less motion: the bell stays still. */
    reduced: boolean;
    /** The Settings button, where focus goes back to when Settings closes. */
    settingsEl?: HTMLButtonElement;
  }

  let { state: app, time, notifier, actions, onopen, reduced, settingsEl = $bindable() }: Props = $props();

  let bell = $state<HTMLButtonElement>();
  let panelOpen = $state(false);

  const waiting = $derived(app.unacknowledged.length);
  // Rings while an alarm that went off is waiting; under reduced motion it only takes the alert colour
  const rings = $derived(bellRings(app.notifications));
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

  <SearchField state={app} {actions} {onopen} />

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
  <IconButton icon="palette" ariaLabel="Themes" onclick={() => router.navigate({ name: 'settings', section: 'appearance' })} />
  <IconButton
    bind:el={settingsEl}
    icon="settings"
    ariaLabel="Settings"
    ariaHaspopup="dialog"
    ariaExpanded={router.route.name === 'settings'}
    onclick={() => router.navigate({ name: 'settings', section: 'boards' })}
  />
</div>

{#if panelOpen && bell}
  <NotificationsPanel state={app} now={time.now} {notifier} anchor={bell} onclose={() => (panelOpen = false)} />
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
    font: 500 calc(22px * var(--text-scale))/calc(28px * var(--text-scale)) var(--font-ui);
    white-space: nowrap;
  }

  .spacer {
    flex: 1 1 auto;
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
    font: 600 calc(11px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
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
</style>
