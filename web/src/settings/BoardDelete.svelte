<!--
  Deleting a board (Settings → Boards). It first counts the board's tasks
  (its archive and trash too), then asks where they go: "Move tasks to…" any
  other board, or "Move to trash". The only board on main can't go: the
  dialog says so instead (and so does the server's `last_main_board`).
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { Board, Id } from '@slipstream/shared';
  import { api, ApiError } from '../lib/api.ts';
  import type { AppState } from '../lib/state.svelte.ts';
  import { errorWords } from '../card/edits.ts';
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import Select from '../ui/Select.svelte';
  import { isOnlyMain, LAST_MAIN } from './mainBoard.ts';
  import { count } from './save.ts';

  interface Props {
    state: AppState;
    board: Board;
    reduced: boolean;
    onclose: () => void;
  }

  let { state: app, board, reduced, onclose }: Props = $props();


  const others = $derived(
    app.boards
      .filter((b) => b.id !== board.id)
      .sort((a, b) => a.position - b.position)
      .map((b) => ({ value: b.id, label: b.placement === 'standby' ? `${b.name} (standby)` : b.name }))
  );
  const onlyMain = $derived(isOnlyMain(board, app.boards));

  let tasks = $state<number | null>(null);
  let mode = $state<'move' | 'trash'>('move');
  let target = $state<Id>('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let refused = $state(false);

  $effect(() => {
    if (!others.some((o) => o.value === target)) target = others[0]?.value ?? '';
  });

  onMount(async () => {
    try {
      tasks = (await api.tasks.list({ scope: 'all', boardId: board.id })).length;
    } catch {
      error = 'Couldn’t count its tasks';
    }
  });

  async function remove() {
    busy = true;
    error = null;
    // Read now: once the board is gone (this reply, or its event first) the dialog closes and `board` with it
    const { id, name } = board;
    const had = tasks;
    const to = had && mode === 'move' ? target : undefined;
    const toName = others.find((o) => o.value === to)?.label;
    try {
      await api.boards.delete(id, to);
      app.apply({ type: 'delete', entity: 'board', id });
      app.toast(
        !had ? [{ strong: name }, ' deleted'] : to ? [{ strong: name }, ` deleted; its tasks are on ${toName}`] : [{ strong: name }, ' deleted; its tasks are in the trash']
      );
      onclose();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'last_main_board') refused = true;
      error = errorWords(e, 'Couldn’t delete the board');
    } finally {
      busy = false;
    }
  }
</script>

<Dialog labelledby="bd-title" describedby="bd-text" width={460} {reduced} {onclose}>
  <h2 id="bd-title">Delete {board.name}?</h2>
  {#if onlyMain || refused}
    <p id="bd-text">{LAST_MAIN}</p>
    <div class="bd-actions">
      <Button variant="text" autofocus onclick={onclose}>Close</Button>
    </div>
  {:else}
    <p id="bd-text">
      {#if tasks === null && !error}
        Counting its tasks…
      {:else if tasks === 0}
        It has no tasks.
      {:else if tasks !== null}
        {count(tasks, 'task')} {tasks === 1 ? 'is' : 'are'} on it, counting its archive and trash. Where should {tasks === 1 ? 'it' : 'they'} go?
      {/if}
    </p>
    {#if tasks}
      <div class="bd-options" role="radiogroup" aria-label="Its tasks">
        <label class="bd-opt">
          <input type="radio" name="bd-mode" value="move" checked={mode === 'move'} onchange={() => (mode = 'move')} />
          <span>Move tasks to…</span>
        </label>
        {#if mode === 'move'}
          <div class="bd-target">
            <Select label="Board" value={target} options={others} onchange={(id) => (target = id)} />
          </div>
        {/if}
        <label class="bd-opt">
          <input type="radio" name="bd-mode" value="trash" checked={mode === 'trash'} onchange={() => (mode = 'trash')} />
          <span>Move to trash</span>
        </label>
      </div>
    {/if}
    {#if error}<p class="bd-error" role="alert">{error}</p>{/if}
    <div class="bd-actions">
      <Button variant="text" autofocus onclick={onclose}>Cancel</Button>
      <Button variant="danger" disabled={busy || tasks === null} onclick={remove}>Delete board</Button>
    </div>
  {/if}
</Dialog>

<style>
  h2 {
    margin: 0 0 16px;
    font: 400 calc(24px * var(--text-scale))/calc(32px * var(--text-scale)) var(--font-ui);
  }

  p {
    margin: 0;
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .bd-options {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 16px;
  }

  .bd-opt {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    font: 400 calc(16px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
    cursor: pointer;
  }

  .bd-opt input {
    width: 20px;
    height: 20px;
    margin: 0 0 0 4px;
    accent-color: var(--md-sys-color-primary);
  }

  .bd-target {
    padding: 4px 0 8px 36px;
    --tf-bg: var(--card-bg);
  }

  .bd-error {
    margin-top: 16px;
    color: var(--over-text);
  }

  .bd-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 24px;
  }
</style>
