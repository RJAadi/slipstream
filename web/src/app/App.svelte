<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { AppState } from '../lib/state.svelte.ts';
  import { TimeStore } from '../lib/time.svelte.ts';
  import { connectEvents } from '../lib/sse.ts';
  import { api } from '../lib/api.ts';
  import { applyTheme } from '../theme/apply.ts';
  import TopBar from './TopBar.svelte';
  import Snackbar from '../ui/Snackbar.svelte';

  let state = $state<AppState | null>(null);
  let time = $state<TimeStore | null>(null);
  let disconnectSSE: (() => void) | null = null;

  onMount(async () => {
    // Bootstrap
    const bootstrap = await api.bootstrap.get();
    state = new AppState(bootstrap);
    time = new TimeStore(state.clockOffset);

    // Apply theme
    applyTheme(state.settings.theme, state.settings.display);

    // Connect to SSE
    disconnectSSE = connectEvents(
      (event) => {
        if (state) state.apply(event);
      },
      async () => {
        // Re-bootstrap on reconnect
        const bootstrap = await api.bootstrap.get();
        if (state) {
          Object.assign(state, new AppState(bootstrap));
        }
      }
    );
  });

  onDestroy(() => {
    if (disconnectSSE) disconnectSSE();
    if (time) time.stop();
  });
</script>

{#if state && time}
  <TopBar {state} {time} />

  <div class="boards-area">
    <p class="placeholder">Boards area placeholder (Task 11+)</p>
  </div>

  {#if state.snackbarMessage}
    <Snackbar message={state.snackbarMessage} />
  {/if}
{:else}
  <div class="loading">Loading...</div>
{/if}

<style>
  .boards-area {
    display: grid;
    place-items: center;
    padding: 32px;
    color: var(--md-sys-color-on-surface-3);
  }

  .placeholder {
    font: 400 16px/24px var(--font-ui);
  }

  .loading {
    display: grid;
    place-items: center;
    height: 100%;
    font: 400 16px/24px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }
</style>
