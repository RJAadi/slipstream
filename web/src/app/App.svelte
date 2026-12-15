<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { AppState } from '../lib/state.svelte.ts';
  import { TimeStore } from '../lib/time.svelte.ts';
  import { connectEvents } from '../lib/sse.ts';
  import { api, ApiError } from '../lib/api.ts';
  import { session } from '../lib/session.svelte.ts';
  import { taskActions } from '../lib/actions.ts';
  import { installShortcuts, keepFocus } from '../lib/keyboard.ts';
  import { followAppearance } from '../theme/live.svelte.ts';
  import { motion } from '../motion/motion.svelte.ts';
  import TopBar from './TopBar.svelte';
  import Login from './Login.svelte';
  import ExposedBanner from './ExposedBanner.svelte';
  import ShortcutSheet from './ShortcutSheet.svelte';
  import BoardsArea from '../board/BoardsArea.svelte';
  import { boardNav } from '../board/boardNav.ts';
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
  import { confirms } from '../ui/confirm.svelte.ts';
  import { cardRequests, openTask } from '../card/open.svelte.ts';
  import { createNotifier, type Notifier } from '../notify/notifier.ts';
  import { electLeader, systemNotify, type LeaderElection } from '../notify/browser.ts';
  import { armChime, playChime } from '../notify/chime.ts';
  import { setBadge } from '../notify/badge.ts';
  import { router } from '../lib/router.svelte.ts';
  import { search } from '../search/search.svelte.ts';
  import SettingsSheet from '../settings/SettingsSheet.svelte';
  import Button from '../ui/Button.svelte';

  interface AppContext {
    appState: AppState;
    timeStore: TimeStore;
    disconnectSSE: (() => void) | null;
    notifier: Notifier;
    /** Stops the page following the appearance settings. */
    stopAppearance: () => void;
  }

  let ctx = $state<AppContext | null>(null);
  /** Why the first load failed (anything but a 401), shown with Retry; null while loading or loaded. */
  let bootError = $state<string | null>(null);

  // Which tab puts up system notifications, and the chime's audio (made on the first press or key)
  let election: LeaderElection | null = null;
  let disarmChime: (() => void) | null = null;

  onMount(async () => {
    disarmChime = armChime();

    // With a passcode set and no session here, Login first (asked of the one route that never refuses)
    const status = await api.auth.status().catch(() => null);
    if (status?.required && !status.authenticated) session.end('');
    else await boot();
  });

  /** What went wrong with a load, in a few words. */
  function loadFailure(error: unknown): string {
    if (error instanceof ApiError) return `The server answered ${error.status} (${error.code}).`;
    return 'The server can’t be reached.';
  }

  /** Load everything and go live: the board, its events, the theme. */
  async function boot() {
    bootError = null;
    let bootstrap;
    try {
      bootstrap = await api.bootstrap.get();
    } catch (error) {
      // A 401 has already put up Login; anything else is a failure to load, shown with Retry
      if (session.signedOut) return;
      bootError = loadFailure(error);
      return;
    }
    if (session.signedOut) return;
    const appState = new AppState(bootstrap);
    const timeStore = new TimeStore(appState.clockOffset);
    session.unsaved = () => appState.hasUnsaved();

    // The theme and text scale, from here on as the settings change (in any tab)
    const stopAppearance = followAppearance(appState);

    // One election for the page's life, through sign-outs and back
    const leader = (election ??= electLeader('slipstream-notify'));
    const notifier = createNotifier({
      app: appState,
      now: () => timeStore.now,
      election: leader,
      visible: () => document.visibilityState === 'visible',
      chime: playChime,
      systemNotify,
      openTask: (id) => void openTask(appState, id),
    });

    // Connect to SSE
    const disconnectSSE = connectEvents(
      (event) => {
        appState.apply(event);
        if (event.type === 'notification') notifier.announce(event);
      },
      () => {
        // Re-bootstrap on reconnect
        void rebootstrap(appState, notifier);
      },
      // The stream can't say why it was refused: ask whether this browser is still signed in
      () => void session.check()
    );

    ctx = { appState, timeStore, disconnectSSE, notifier, stopAppearance };
  }

  /** Leave the board for Login: stop its stream, timers and theme follow; drop what was open and unsaved. */
  function teardown(old: AppContext) {
    old.disconnectSSE?.();
    old.timeStore.stop();
    old.stopAppearance();
    session.unsaved = () => false;
    confirms.current?.answer(false);
    quickAdd.closed();
    cardRequests.create = null;
    taskMenus.close();
  }

  $effect(() => {
    if (session.signedOut && ctx) {
      const old = ctx;
      ctx = null;
      teardown(old);
    }
  });

  function signedIn() {
    session.begin();
    void boot();
  }

  // The tab's title and favicon carry the count of notifications waiting
  $effect(() => {
    if (ctx) setBadge(ctx.appState.unacknowledged.length);
  });

  /** A fresh bootstrap after a reconnect or a `reset` event; what went off meanwhile is said once. */
  async function rebootstrap(appState: AppState, notifier: Notifier) {
    let bootstrap;
    try {
      bootstrap = await api.bootstrap.get();
    } catch {
      // Signed out (Login is up) or unreachable (the stream tries again)
      return;
    }
    if (session.signedOut) return;
    const missed = appState.reload(bootstrap);
    notifier.announceMissed(missed);
  }

  // A `reset` event (demo loaded, backup restored) asks for a fresh bootstrap
  $effect(() => {
    if (ctx?.appState.needsBootstrap) void rebootstrap(ctx.appState, ctx.notifier);
  });

  // ---- Quick add: from the FAB, or `n` (on the board that has focus) ----

  let fab = $state<HTMLButtonElement>();
  let settingsButton = $state<HTMLButtonElement>();

  function openQuickAdd() {
    const active = document.activeElement;
    const from = active instanceof HTMLElement && active !== document.body ? active : null;
    quickAdd.open({ boardId: boardOf(from), returnFocus: from });
  }

  // ---- Keyboard shortcuts ----

  let helpOpen = $state(false);
  // Settings → Motion, as the page applies it (theme/live follows the setting)
  const reduced = $derived(motion.reduced);

  $effect(() => {
    if (!ctx) return;
    const { appState: app, timeStore: time } = ctx;
    const actions = taskActions(app, { now: () => time.now });
    return installShortcuts({
      // A task card, quick add or Settings is open (or on its way in or out)
      cardOpen: () => !!document.querySelector('.xo, .qa, .st-layer'),
      newTask: openQuickAdd,
      search: () => search.focus(),
      help: () => (helpOpen = true),
      task: (shortcut, id, strip) => {
        if (shortcut.kind === 'menu') {
          taskMenus.open({ taskId: id, strip, at: null, viaKeyboard: true });
          return;
        }
        const task = app.tasksById.get(id);
        if (task && taskKey(shortcut, task, app, { now: time.now, actions })) keepFocus(id);
      },
      board: (to, focusedBoard) => boardNav(to, focusedBoard),
    });
  });

  // `#/search?q=` fills the field and shows its results (again once the field is on the page)
  $effect(() => {
    if (ctx && router.route.name === 'search') search.fill(router.route.q);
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
    if (ctx) teardown(ctx);
    election?.close();
    disarmChime?.();
  });
</script>

{#if session.signedOut}
  <Login note={session.note || null} onsignedin={signedIn} />
{:else if ctx}
  {@const app = ctx.appState}
  {@const time = ctx.timeStore}
  {@const actions = taskActions(app, { now: () => time.now })}
  {#if app.auth.exposedWithoutPasscode}<ExposedBanner />{/if}
  <TopBar state={app} {time} notifier={ctx.notifier} {actions} onopen={(id) => void openTask(app, id)} {reduced} bind:settingsEl={settingsButton} />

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

  <SettingsSheet state={ctx.appState} time={ctx.timeStore} {reduced} returnFocus={settingsButton ?? null} />

  {#if helpOpen}
    <ShortcutSheet {reduced} onclose={() => (helpOpen = false)} />
  {/if}

  <ConfirmHost {reduced} />

  <Snackbar
    snack={ctx.appState.snack}
    ondismiss={(id) => ctx?.appState.dismissSnack(id)}
    onhold={(held) => ctx?.appState.holdSnack(held)}
  />
{:else if bootError}
  <div class="loading">
    <div class="load-failed" role="alert">
      <p>Couldn’t load Slipstream. {bootError}</p>
      <Button variant="filled" onclick={() => void boot()}>Retry</Button>
    </div>
  </div>
{:else}
  <div class="loading">Loading...</div>
{/if}

<style>
  .loading {
    display: grid;
    place-items: center;
    height: 100%;
    font: 400 calc(16px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .load-failed {
    display: grid;
    justify-items: center;
    gap: 16px;
    max-width: 40ch;
    text-align: center;
    color: var(--md-sys-color-on-surface);
  }

  .load-failed p {
    margin: 0;
  }
</style>
