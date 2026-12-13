<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { AppState } from '../lib/state.svelte.ts';
  import { TimeStore } from '../lib/time.svelte.ts';
  import { connectEvents } from '../lib/sse.ts';
  import { api } from '../lib/api.ts';
  import { taskActions } from '../lib/actions.ts';
  import { installShortcuts, keepFocus } from '../lib/keyboard.ts';
  import { applyTheme } from '../theme/apply.ts';
  import { reducedMotion } from '../motion/tokens.ts';
  import TopBar from './TopBar.svelte';
  import ShortcutSheet from './ShortcutSheet.svelte';
  import BoardsArea from '../board/BoardsArea.svelte';
  import Standby from '../standby/Standby.svelte';
  import { standby } from '../standby/standby.svelte.ts';
  import { createDragController, handleDrop } from '../dnd/drag.ts';
  import CardHost from '../card/CardHost.svelte';
  import Fab from '../quickadd/Fab.svelte';
  import QuickAdd from '../quickadd/QuickAdd.svelte';
  import { boardOf, quickAdd } from '../quickadd/quickadd.svelte.ts';
  import ContextMenu, { taskMenus } from '../menu/ContextMenu.svelte';
  import { taskKey } from '../menu/taskMenu.ts';
  import Snackbar from '../ui/Snackbar.svelte';
  import ConfirmHost from '../ui/ConfirmHost.svelte';

  interface AppContext {
    appState: AppState;
    timeStore: TimeStore;
    disconnectSSE: (() => void) | null;
  }

  let ctx = $state<AppContext | null>(null);

  onMount(async () => {
    // Bootstrap
    const bootstrap = await api.bootstrap.get();
    const appState = new AppState(bootstrap);
    const timeStore = new TimeStore(appState.clockOffset);

    // Apply theme
    applyTheme(appState.settings.theme, appState.settings.display);

    // Connect to SSE
    const disconnectSSE = connectEvents(
      (event) => {
        appState.apply(event);
      },
      () => {
        // Re-bootstrap on reconnect
        void rebootstrap(appState);
      }
    );

    ctx = { appState, timeStore, disconnectSSE };
  });

  async function rebootstrap(appState: AppState) {
    const bootstrap = await api.bootstrap.get();
    appState.reload(bootstrap);
    applyTheme(appState.settings.theme, appState.settings.display);
  }

  // A `reset` event (demo loaded, backup restored) asks for a fresh bootstrap
  $effect(() => {
    if (ctx?.appState.needsBootstrap) void rebootstrap(ctx.appState);
  });

  // ---- Quick add: from the FAB, or `n` (on the board that has focus) ----

  let fab = $state<HTMLButtonElement>();

  function openQuickAdd() {
    const active = document.activeElement;
    const from = active instanceof HTMLElement && active !== document.body ? active : null;
    quickAdd.open({ boardId: boardOf(from), returnFocus: from });
  }

  // ---- Keyboard shortcuts ----

  let helpOpen = $state(false);
  const osReduced = new MediaQuery('prefers-reduced-motion: reduce');
  const reduced = $derived(!!ctx && reducedMotion(ctx.appState.settings.display.motion, osReduced.current));

  $effect(() => {
    if (!ctx) return;
    const { appState: app, timeStore: time } = ctx;
    const actions = taskActions(app, { now: () => time.now });
    return installShortcuts({
      // A task card or quick add is open (or on its way in or out)
      cardOpen: () => !!document.querySelector('.xo, .qa'),
      newTask: openQuickAdd,
      // Until search arrives this focuses the top bar's field, if there is one
      search: () => document.querySelector<HTMLInputElement>('.topbar .search input')?.focus(),
      help: () => (helpOpen = true),
      task: (shortcut, id, strip) => {
        if (shortcut.kind === 'menu') {
          taskMenus.open({ taskId: id, strip, at: null, viaKeyboard: true });
          return;
        }
        const task = app.tasksById.get(id);
        if (task && taskKey(shortcut, task, app, { now: time.now, actions })) keepFocus(id);
      },
    });
  });

  // ---- Drag and drop between boards ----

  $effect(() => {
    if (!ctx) return;
    const { appState: app, timeStore: time } = ctx;
    const actions = taskActions(app, { now: () => time.now });
    const now = () => time.now;
    const controller = createDragController({
      state: app,
      now,
      reduced: () => reduced,
      onDrop: (plan) => handleDrop(plan, { state: app, actions, now }),
      closeMenu: () => taskMenus.close(),
      springOpen: (boardId) => standby.set(boardId, true),
    });
    return () => controller.destroy();
  });

  onDestroy(() => {
    if (ctx?.disconnectSSE) ctx.disconnectSSE();
    if (ctx?.timeStore) ctx.timeStore.stop();
  });
</script>

{#if ctx}
  <TopBar state={ctx.appState} time={ctx.timeStore} />

  <BoardsArea state={ctx.appState} time={ctx.timeStore} />

  <Standby state={ctx.appState} time={ctx.timeStore} {reduced} />

  <Fab bind:el={fab} onopen={(el) => quickAdd.open({ boardId: null, returnFocus: el })} />

  {#if quickAdd.request}
    {#key quickAdd.request}
      <QuickAdd
        state={ctx.appState}
        time={ctx.timeStore}
        boardId={quickAdd.request.boardId}
        fab={fab ?? null}
        returnFocus={quickAdd.request.returnFocus}
        onclosed={() => quickAdd.closed()}
      />
    {/key}
  {/if}

  <CardHost state={ctx.appState} time={ctx.timeStore} />

  <ContextMenu state={ctx.appState} time={ctx.timeStore} />

  {#if helpOpen}
    <ShortcutSheet {reduced} onclose={() => (helpOpen = false)} />
  {/if}

  <ConfirmHost {reduced} />

  <Snackbar
    snack={ctx.appState.snack}
    ondismiss={(id) => ctx?.appState.dismissSnack(id)}
    onhold={(held) => ctx?.appState.holdSnack(held)}
  />
{:else}
  <div class="loading">Loading...</div>
{/if}

<style>
  .loading {
    display: grid;
    place-items: center;
    height: 100%;
    font: 400 16px/24px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }
</style>
