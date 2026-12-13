<!--
  The search results, in a popover under the search field: the matches On
  boards (loaded tasks, filtered here), then in the Archive and the Trash (the
  server's, asked 200 ms after the query last changed). The field keeps focus
  and drives it: `move` steps the highlight, `activate` opens the highlighted
  board result (or the first one when nothing is highlighted) or restores the
  highlighted archive or trash result. Archive and trash rows offer Restore;
  a restored task moves to the group it went back to (On boards, or the
  Archive for one cleanup had moved on from there to the Trash), and the
  highlight goes with it.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { filterTasks, type Id, type Task } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TaskActions } from '../lib/actions.ts';
  import Popover from '../ui/Popover.svelte';
  import { sectorLook } from '../board/sector.ts';
  import { remoteSearch, type RemoteResults } from './remote.ts';

  interface Props {
    /** The search pill: the panel hangs from it, as wide as it is. */
    anchor: HTMLElement;
    query: string;
    state: AppState;
    actions: TaskActions;
    /** The highlighted result's element id, for the field's aria-activedescendant. */
    activeId?: string | null;
    onopen: (id: Id) => void;
    onclose: () => void;
  }

  let { anchor, query, state: app, actions, activeId = $bindable(null), onopen, onclose }: Props = $props();

  type Group = 'board' | 'archive' | 'trash';
  interface Row {
    key: string;
    group: Group;
    task: Task;
  }

  const GROUPS: { group: Group; label: string }[] = [
    { group: 'board', label: 'On boards' },
    { group: 'archive', label: 'Archive' },
    { group: 'trash', label: 'Trash' },
  ];

  const width = $derived(anchor.offsetWidth || 380);
  let list = $state<HTMLDivElement>();

  let remote = $state<RemoteResults>({ q: '', archive: [], trash: [] });
  const asker = remoteSearch((results) => (remote = results));
  $effect(() => {
    asker.set(query);
  });
  $effect(() => () => asker.stop());

  const ctx = $derived({ sectors: app.sectors, fields: app.fields });
  /** On a board here now: loaded, and not in the archive or trash (a restored one included). */
  const onBoard = (id: Id) => {
    const here = app.tasksById.get(id);
    return !!here && !here.archivedAt && !here.trashedAt;
  };
  /**
   * The server's answers as they are now, narrowed to the query as it is now:
   * each by its newest copy (a restore here or a change elsewhere is loaded),
   * less those back on a board, which are among the loaded ones.
   */
  const offBoard = $derived.by(() => {
    const seen = new Set<Id>();
    const now: Task[] = [];
    for (const answer of [...remote.archive, ...remote.trash]) {
      if (seen.has(answer.id) || onBoard(answer.id)) continue;
      seen.add(answer.id);
      const here = app.tasksById.get(answer.id);
      now.push(here && here.version >= answer.version ? here : answer);
    }
    return filterTasks(now, query, ctx);
  });
  const toRow = (group: Group) => (task: Task): Row => ({ key: `${group}-${task.id}`, group, task });

  const rows = $derived<Row[]>([
    ...filterTasks(app.tasks.filter((t) => onBoard(t.id)), query, ctx).map(toRow('board')),
    ...offBoard.filter((t) => !t.trashedAt).map(toRow('archive')),
    ...offBoard.filter((t) => t.trashedAt).map(toRow('trash')),
  ]);
  const answered = $derived(remote.q === query.trim());

  /** The highlighted row, for the query it was picked under (typing starts over). */
  let picked = $state<{ key: string; query: string } | null>(null);
  const active = $derived(picked && picked.query === query ? (rows.find((r) => r.key === picked!.key) ?? null) : null);
  const rowId = (row: Row) => `sr-${row.key}`;

  $effect(() => {
    activeId = active ? rowId(active) : null;
  });

  let restoring = $state<Id | null>(null);

  /** Step the highlight down (1) or up (-1); from nothing, down starts at the top and up at the bottom. */
  export function move(delta: 1 | -1): void {
    if (!rows.length) return;
    const at = active ? rows.indexOf(active) : -1;
    const next = at < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + delta));
    picked = { key: rows[next].key, query };
    const id = rowId(rows[next]);
    void tick().then(() => document.getElementById(id)?.scrollIntoView?.({ block: 'nearest' }));
  }

  /** Enter: open the highlighted board result, or restore the highlighted archive or trash one; nothing highlighted opens the first board result. */
  export function activate(): void {
    const row = active ?? (rows[0]?.group === 'board' ? rows[0] : null);
    if (!row) return;
    if (row.group === 'board') onopen(row.task.id);
    else void restore(row);
  }

  /** Whether a node is inside the panel (focus moving there doesn't close it). */
  export function contains(node: Node | null): boolean {
    const panel = list?.closest('[role="dialog"]');
    return !!node && !!panel?.contains(node);
  }

  async function restore(from: Row) {
    if (restoring) return;
    restoring = from.task.id;
    try {
      await actions.restore(from.task.id, from.task);
    } finally {
      restoring = null;
    }
    // The highlight goes with it to the group it is in now (or stays put when it didn't move)
    if (picked?.key === from.key) {
      const moved = rows.find((r) => r.task.id === from.task.id);
      picked = moved ? { key: moved.key, query } : null;
    }
  }

  function meta(task: Task): string {
    const sector = task.sectorId ? app.sectorsById.get(task.sectorId) : undefined;
    const board = app.boards.find((b) => b.id === task.boardId);
    // A sector named like its board (Finance on Finance) says it once
    return [...new Set([sector?.name, board?.name].filter(Boolean))].join(' · ');
  }
</script>

<Popover {anchor} label="Search results" {width} menu autofocus={false} {onclose}>
  <!-- A press in here never takes focus from the field -->
  <div bind:this={list} class="sr" role="listbox" id="search-results" aria-label="Results" tabindex="-1" onmousedown={(e) => e.preventDefault()}>
    {#if !rows.length}
      <p class="sr-empty">
        {answered
          ? `No tasks match “${query.trim()}”. Search looks at titles, notes, sectors and fields, on the boards and in the archive and trash.`
          : 'Searching…'}
      </p>
    {/if}
    {#each GROUPS as { group, label } (group)}
      {@const inGroup = rows.filter((r) => r.group === group)}
      {#if inGroup.length}
        <div class="sr-group" role="group" aria-labelledby="sr-label-{group}">
          <div class="sr-cap" id="sr-label-{group}">{label}</div>
          {#each inGroup as row (row.key)}
            {@const look = sectorLook(row.task.sectorId ? app.sectorsById.get(row.task.sectorId) : undefined)}
            <!-- The field's arrows and Enter drive the options; a click does what Enter does, short of restoring -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
              id={rowId(row)}
              tabindex="-1"
              class="sr-row sl"
              class:is-active={active?.key === row.key}
              class:opens={row.group === 'board'}
              role="option"
              aria-selected={active?.key === row.key}
              data-sc={look.colorSet}
              onclick={() => (row.group === 'board' ? onopen(row.task.id) : (picked = { key: row.key, query }))}
            >
              <span class="sr-dot" aria-hidden="true"></span>
              <span class="sr-t">
                <span class="sr-title">{row.task.title}</span>
                <span class="sr-meta">{meta(row.task)}</span>
              </span>
              {#if row.group !== 'board'}
                <button
                  type="button"
                  class="sr-restore sl"
                  tabindex="-1"
                  aria-label="Restore {row.task.title}"
                  disabled={restoring === row.task.id}
                  onclick={(e) => {
                    e.stopPropagation();
                    void restore(row);
                  }}>Restore</button
                >
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    {/each}
  </div>
</Popover>

<style>
  .sr {
    display: flex;
    flex-direction: column;
    max-height: min(60vh, 520px);
    overflow-y: auto;
    outline: 0;
  }

  .sr-empty {
    margin: 0;
    padding: 12px;
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .sr-group + .sr-group {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--md-sys-color-outline-variant);
  }

  /* The menus' caption */
  .sr-cap {
    padding: 8px 12px 4px;
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .sr-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 52px;
    padding: 6px 8px 6px 12px;
    border-radius: var(--shape-md);
    color: var(--md-sys-color-on-surface);
  }

  .sr-row.opens {
    cursor: pointer;
  }

  .sr-row.is-active {
    --sl: 10%;
  }

  .sr-dot {
    width: 10px;
    height: 10px;
    flex: none;
    border-radius: 50%;
    background: var(--sc);
  }

  .sr-t {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .sr-title {
    overflow: hidden;
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sr-meta {
    overflow: hidden;
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* A small M3 text button */
  .sr-restore {
    flex: none;
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-full);
    background-color: transparent;
    color: var(--md-sys-color-primary);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    cursor: pointer;
    --sl-c: var(--md-sys-color-primary);
  }

  .sr-restore:disabled {
    opacity: 0.38;
    cursor: default;
  }
</style>
