<!--
  Search results panel: shows On boards / Archive / Trash groups, with arrow key
  navigation and Enter to open. Anchored under the search field.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import type { Task, Id } from '@slipstream/shared';
  import { filterTasks, type FilterContext } from './filter.ts';
  import { api } from '../lib/api.ts';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TaskActions } from '../lib/actions.ts';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';

  interface Props {
    anchor: HTMLElement;
    query: string;
    state: AppState;
    actions: TaskActions;
    onopen: (id: Id) => void;
    onclose: () => void;
  }

  let { anchor, query, state: app, actions, onopen, onclose }: Props = $props();

  let panel: HTMLDivElement;
  let pos = $state({ left: 0, top: 0 });
  let archiveResults = $state<Task[]>([]);
  let trashResults = $state<Task[]>([]);
  let highlighted = $state<number>(0);

  // Debounce archive/trash fetching
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let fetchGen = 0;

  const ctx = $derived<FilterContext>({ sectors: app.sectors, fields: app.fields });
  const onBoardResults = $derived(filterTasks(app.tasks.filter((t) => !t.archivedAt && !t.trashedAt), query, ctx));
  const allResults = $derived([
    ...onBoardResults.map((t) => ({ task: t, group: 'board' as const })),
    ...archiveResults.map((t) => ({ task: t, group: 'archive' as const })),
    ...trashResults.map((t) => ({ task: t, group: 'trash' as const })),
  ]);

  function portal(node: HTMLElement) {
    (anchor.closest('.xo') ?? document.body).appendChild(node);
    return { destroy: () => node.remove() };
  }

  function place() {
    const r = anchor.getBoundingClientRect();
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
    const below = r.bottom + 6;
    const top = below + h > innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : Math.min(below, innerHeight - h - 8);
    pos = { left, top: Math.max(8, top) };
  }

  async function fetchArchiveTrash(q: string) {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (!q.trim()) {
      archiveResults = [];
      trashResults = [];
      return;
    }

    debounceTimer = setTimeout(async () => {
      const gen = ++fetchGen;
      try {
        const [archive, trash] = await Promise.all([
          api.tasks.list({ scope: 'archive', q }),
          api.tasks.list({ scope: 'trash', q }),
        ]);
        // Ignore stale responses
        if (gen === fetchGen) {
          archiveResults = archive;
          trashResults = trash;
        }
      } catch (error) {
        if (gen === fetchGen) {
          archiveResults = [];
          trashResults = [];
        }
      }
    }, 200);
  }

  $effect(() => {
    fetchArchiveTrash(query);
  });

  function close() {
    onclose();
  }

  function handleOpen(id: Id) {
    // Clear focus from the search field before opening the card
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onopen(id);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      highlighted = Math.min(allResults.length - 1, highlighted + 1);
      scrollToHighlighted();
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      highlighted = Math.max(0, highlighted - 1);
      scrollToHighlighted();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const result = allResults[highlighted];
      if (result) {
        handleOpen(result.task.id);
      } else if (allResults.length > 0) {
        // No highlight: open the first
        handleOpen(allResults[0].task.id);
      }
    }
  }

  function scrollToHighlighted() {
    const item = panel.querySelector(`[data-index="${highlighted}"]`);
    if (item) {
      item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  async function handleRestore(id: Id) {
    await actions.restore(id);
  }

  onMount(() => {
    place();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.contains(target) && !anchor.contains(target)) onclose();
    };
    const ro = new ResizeObserver(place);
    ro.observe(panel);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', place);
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  });
</script>

<div class="portal-home" hidden>
  <div
    bind:this={panel}
    use:portal
    class="search-results"
    role="dialog"
    aria-label="Search results"
    tabindex="-1"
    style:left="{pos.left}px"
    style:top="{pos.top}px"
    {onkeydown}
  >
    {#if allResults.length === 0}
      <div class="empty">No results</div>
    {:else}
      {#if onBoardResults.length > 0}
        <div class="group">
          <div class="group-label">On boards</div>
          {#each onBoardResults as task, i}
            {@const idx = i}
            <button
              class="result"
              class:highlighted={highlighted === idx}
              data-index={idx}
              onclick={() => handleOpen(task.id)}
            >
              <div class="result-title">{task.title}</div>
              {#if task.sectorId}
                {@const sector = app.sectorsById.get(task.sectorId)}
                {#if sector}
                  <div class="result-meta">{sector.name}</div>
                {/if}
              {/if}
            </button>
          {/each}
        </div>
      {/if}

      {#if archiveResults.length > 0}
        <div class="group">
          <div class="group-label">Archive</div>
          {#each archiveResults as task, i}
            {@const idx = onBoardResults.length + i}
            <div class="result-row" class:highlighted={highlighted === idx} data-index={idx}>
              <button class="result" onclick={() => handleOpen(task.id)}>
                <div class="result-title">{task.title}</div>
                {#if task.sectorId}
                  {@const sector = app.sectorsById.get(task.sectorId)}
                  {#if sector}
                    <div class="result-meta">{sector.name}</div>
                  {/if}
                {/if}
              </button>
              <IconButton
                icon="unarchive"
                ariaLabel="Restore"
                onclick={() => handleRestore(task.id)}
              />
            </div>
          {/each}
        </div>
      {/if}

      {#if trashResults.length > 0}
        <div class="group">
          <div class="group-label">Trash</div>
          {#each trashResults as task, i}
            {@const idx = onBoardResults.length + archiveResults.length + i}
            <div class="result-row" class:highlighted={highlighted === idx} data-index={idx}>
              <button class="result" onclick={() => handleOpen(task.id)}>
                <div class="result-title">{task.title}</div>
                {#if task.sectorId}
                  {@const sector = app.sectorsById.get(task.sectorId)}
                  {#if sector}
                    <div class="result-meta">{sector.name}</div>
                  {/if}
                {/if}
              </button>
              <IconButton
                icon="restore_from_trash"
                ariaLabel="Restore"
                onclick={() => handleRestore(task.id)}
              />
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .search-results {
    position: fixed;
    z-index: 75;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 380px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 100px);
    padding: 8px;
    border-radius: var(--shape-lg);
    background: var(--menu-bg);
    color: var(--md-sys-color-on-surface);
    box-shadow: var(--elev-3);
    outline: 0;
    overflow-y: auto;
    animation: pop-in var(--dur-short4) var(--ease-emphasized-decel);
  }

  .empty {
    padding: 24px 16px;
    text-align: center;
    color: var(--md-sys-color-on-surface-3);
    font: 400 14px/20px var(--font-ui);
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group + .group {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--md-sys-color-outline-variant);
  }

  .group-label {
    padding: 4px 12px;
    font: 500 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .result-row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    border-radius: var(--shape-sm);
  }

  .result-row.highlighted {
    background: var(--md-sys-color-surface-container);
  }

  .result {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--shape-sm);
    background: transparent;
    color: var(--md-sys-color-on-surface);
    text-align: left;
    cursor: pointer;
    transition: background var(--dur-short2) var(--ease-standard);
  }

  .result:hover {
    background: var(--md-sys-color-surface-container);
  }

  .result-row:not(.highlighted) .result:hover {
    background: var(--md-sys-color-surface-container);
  }

  .result-title {
    font: 400 14px/20px var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    width: 100%;
  }

  .result-meta {
    font: 400 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  @keyframes pop-in {
    from {
      opacity: 0;
      transform: scaleY(0.85);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .search-results {
      animation-duration: 1ms;
    }
  }
</style>
