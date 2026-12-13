<!--
  Settings → Archive & Trash: the tasks off the boards, searchable. Restore
  takes one a step back, as search does (out of the archive onto its board,
  out of the trash to where it was), with Undo; a restored one leaves this
  list or moves to the other. Delete forever, in the trash only, asks first.
-->
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { filterTasks, type Id, type Task } from '@slipstream/shared';
  import { api } from '../../lib/api.ts';
  import { taskActions } from '../../lib/actions.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import type { TimeStore } from '../../lib/time.svelte.ts';
  import { clockOpts } from '../../board/when.ts';
  import { sectorLook } from '../../board/sector.ts';
  import { errorWords } from '../../card/edits.ts';
  import { dayAndTime } from '../../card/format.ts';
  import Button from '../../ui/Button.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { confirms } from '../../ui/confirm.svelte.ts';
  import { count } from '../save.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state: app, time }: Props = $props();

  type Scope = 'archive' | 'trash';

  const actions = untrack(() => taskActions(app, { now: () => time.now }));
  const clock = $derived(clockOpts(app.settings));
  const ctx = $derived({ sectors: app.sectors, fields: app.fields });

  let scope = $state<Scope>('archive');
  let query = $state('');
  let fetched = $state<Task[] | null>(null);
  let loadFailed = $state(false);
  let busy = $state<Id | null>(null);
  /** Deleted forever from here (the server's list was read before). */
  let gone = $state(new Set<Id>());

  onMount(async () => {
    try {
      const [archive, trash] = await Promise.all([api.tasks.list({ scope: 'archive' }), api.tasks.list({ scope: 'trash' })]);
      fetched = [...archive, ...trash];
    } catch {
      loadFailed = true;
    }
  });

  /** Each by its newest copy (a restore here, or a change elsewhere, is loaded), with those off the boards since. */
  const all = $derived.by(() => {
    const newest = new Map<Id, Task>();
    for (const t of [...(fetched ?? []), ...app.tasks]) {
      const seen = newest.get(t.id);
      if (!seen || t.version > seen.version) newest.set(t.id, t);
    }
    return [...newest.values()].filter((t) => !gone.has(t.id) && (t.archivedAt || t.trashedAt));
  });
  const inScope = (t: Task, s: Scope) => (s === 'trash' ? !!t.trashedAt : !!t.archivedAt && !t.trashedAt);
  const since = (t: Task) => Date.parse((scope === 'trash' ? t.trashedAt : t.archivedAt) ?? t.updatedAt);
  const counts = $derived({ archive: all.filter((t) => inScope(t, 'archive')).length, trash: all.filter((t) => inScope(t, 'trash')).length });
  const rows = $derived(filterTasks(all.filter((t) => inScope(t, scope)), query, ctx).sort((a, b) => since(b) - since(a)));

  function meta(task: Task): string {
    const sector = task.sectorId ? app.sectorsById.get(task.sectorId) : undefined;
    const board = app.boards.find((b) => b.id === task.boardId);
    const where = [...new Set([sector?.name, board?.name].filter(Boolean))].join(' · ');
    const when = `${scope === 'trash' ? 'Trashed' : 'Archived'} ${dayAndTime(since(task), time.now, clock)}`;
    return where ? `${where} · ${when}` : when;
  }

  async function restore(task: Task) {
    busy = task.id;
    try {
      await actions.restore(task.id, task);
    } finally {
      busy = null;
    }
  }

  async function destroy(task: Task) {
    const ok = await confirms.ask({
      title: 'Delete forever?',
      message: [{ strong: task.title }, ' is deleted for good. It can’t be restored.'],
      confirmLabel: 'Delete forever',
      danger: true,
    });
    if (!ok) return;
    busy = task.id;
    try {
      await api.tasks.destroy(task.id);
      gone = new Set([...gone, task.id]);
      if (app.tasksById.has(task.id)) app.apply({ type: 'delete', entity: 'task', id: task.id });
      app.toast([{ strong: task.title }, ' deleted forever']);
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t delete it'));
    } finally {
      busy = null;
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-archive">
  <div class="st-head">
    <h2 id="st-h-archive">Archive & Trash</h2>
    <p>Landed tasks go to the archive once they have lingered on their board; Move to trash puts a task in the trash. Cleanup rules empty both in time.</p>
  </div>

  <div class="at-bar">
    <Segmented
      label="Show"
      options={[
        { value: 'archive', label: `Archive (${counts.archive})` },
        { value: 'trash', label: `Trash (${counts.trash})` },
      ]}
      value={scope}
      onchange={(s) => (scope = s)}
    />
    <div class="at-search">
      <TextField label="Search {scope === 'trash' ? 'the trash' : 'the archive'}" value={query} oninput={(t) => (query = t)} onsave={() => {}} />
    </div>
  </div>

  {#if fetched === null}
    {#if loadFailed}<p class="st-hint err">Couldn’t load the archive and trash.</p>{/if}
  {:else if rows.length === 0}
    <p class="st-empty">
      {query.trim()
        ? `Nothing in the ${scope} matches “${query.trim()}”.`
        : scope === 'trash'
          ? 'The trash is empty.'
          : 'The archive is empty.'}
    </p>
  {:else}
    <p class="st-hint" role="status">{count(rows.length, 'task')}</p>
    <ul class="st-plain-list at-list" aria-label={scope === 'trash' ? 'Trash' : 'Archive'}>
      {#each rows as task (task.id)}
        {@const look = sectorLook(task.sectorId ? app.sectorsById.get(task.sectorId) : undefined)}
        <li data-sc={look.colorSet}>
          <span class="at-dot" aria-hidden="true"></span>
          <span class="at-text">
            <span class="at-title">{task.title}</span>
            <span class="st-hint">{meta(task)}</span>
          </span>
          <Button
            variant="text"
            icon="restore_from_trash"
            small
            ariaLabel="Restore {task.title}"
            disabled={busy === task.id}
            onclick={() => void restore(task)}>Restore</Button
          >
          {#if scope === 'trash'}
            <Button
              variant="danger"
              icon="delete_forever"
              small
              ariaLabel="Delete {task.title} forever"
              disabled={busy === task.id}
              onclick={() => void destroy(task)}>Delete forever</Button
            >
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .at-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
  }

  .at-search {
    flex: 1 1 260px;
    max-width: 420px;
  }

  .at-list > li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    padding-right: 8px;
  }

  .at-dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--sc);
  }

  .at-text {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    margin-left: 6px;
  }

  .at-title {
    overflow: hidden;
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
</style>
