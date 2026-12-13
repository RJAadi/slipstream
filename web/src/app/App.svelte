<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { AppState } from '../lib/state.svelte.ts';
  import { TimeStore } from '../lib/time.svelte.ts';
  import { connectEvents } from '../lib/sse.ts';
  import { api } from '../lib/api.ts';
  import { applyTheme } from '../theme/apply.ts';
  import TopBar from './TopBar.svelte';
  import BoardsArea from '../board/BoardsArea.svelte';
  import CardHost from '../card/CardHost.svelte';
  import Snackbar from '../ui/Snackbar.svelte';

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

  onDestroy(() => {
    if (ctx?.disconnectSSE) ctx.disconnectSSE();
    if (ctx?.timeStore) ctx.timeStore.stop();
  });
</script>

{#if ctx}
  <TopBar state={ctx.appState} time={ctx.timeStore} />

  <BoardsArea state={ctx.appState} time={ctx.timeStore} />

  <CardHost state={ctx.appState} time={ctx.timeStore} />

  {#if ctx.appState.snackbarMessage}
    <Snackbar message={ctx.appState.snackbarMessage} />
  {/if}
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
