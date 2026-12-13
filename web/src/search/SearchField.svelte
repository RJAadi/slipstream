<!--
  The top bar's search pill. While the field holds a query the boards dim the
  strips that miss it and ring the hits; the results panel under it lists the
  matches On boards, in the Archive and in the Trash. The field keeps focus
  while the panel shows: the arrows move through the results, Enter opens one
  (handing the keys to its card) or restores one, and Esc clears the field and
  leaves it. `/` and `#/search?q=` reach it through the shared search state.
-->
<script lang="ts">
  import type { Id } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TaskActions } from '../lib/actions.ts';
  import { router } from '../lib/router.svelte.ts';
  import Icon from '../ui/Icon.svelte';
  import SearchOverlay from './SearchOverlay.svelte';
  import { search } from './search.svelte.ts';

  interface Props {
    state: AppState;
    actions: TaskActions;
    /** Open a task's card. */
    onopen: (id: Id) => void;
  }

  let { state: app, actions, onopen }: Props = $props();

  let pill = $state<HTMLDivElement>();
  let results = $state<ReturnType<typeof SearchOverlay>>();
  let activeId = $state<string | null>(null);
  const showing = $derived(search.open && !!search.query.trim());

  function clear() {
    search.query = '';
    search.open = false;
    // The route no longer names a search that isn't there
    if (router.route.name === 'search') router.navigate({ name: 'board' });
  }

  function open(id: Id) {
    // The field lets go first, so the card gets the keys
    search.open = false;
    search.field?.blur();
    onopen(id);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      clear();
      search.field?.blur();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!search.query.trim()) return;
      e.preventDefault();
      if (!showing) search.open = true;
      else results?.move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter' && showing) {
      e.preventDefault();
      results?.activate();
    }
  }
</script>

<div bind:this={pill} class="search">
  <Icon name="search" size={24} />
  <input
    bind:this={search.field}
    type="text"
    placeholder="Search tasks"
    aria-label="Search tasks"
    role="combobox"
    aria-autocomplete="list"
    aria-expanded={showing}
    aria-controls={showing ? 'search-results' : undefined}
    aria-activedescendant={showing ? (activeId ?? undefined) : undefined}
    autocomplete="off"
    spellcheck="false"
    value={search.query}
    oninput={(e) => {
      search.query = e.currentTarget.value;
      search.open = true;
    }}
    onfocus={() => {
      if (search.query.trim()) search.open = true;
    }}
    onblur={(e) => {
      // Tabbing or clicking away closes the panel; a press inside it keeps it
      if (!results?.contains(e.relatedTarget as Node | null)) search.open = false;
    }}
    {onkeydown}
  />
  <kbd aria-hidden="true">/</kbd>
</div>

{#if showing && pill}
  <SearchOverlay
    bind:this={results}
    bind:activeId
    anchor={pill}
    query={search.query}
    state={app}
    {actions}
    onopen={open}
    onclose={() => (search.open = false)}
  />
{/if}

<style>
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

  :global([data-mode='dark']) .search {
    background: var(--md-sys-color-surface-low);
  }

  .search:focus-within {
    outline: 2px solid var(--md-sys-color-primary);
    outline-offset: 0;
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font: 400 calc(16px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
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
    font: 500 calc(11px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
  }

  @media (max-width: 1280px) {
    .search {
      width: 280px;
    }
  }
</style>
