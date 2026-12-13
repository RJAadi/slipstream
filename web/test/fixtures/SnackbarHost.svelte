<script lang="ts">
  import type { AppState } from '../../src/lib/state.svelte.ts';
  import Snackbar from '../../src/ui/Snackbar.svelte';

  let { state: app }: { state: AppState } = $props();
</script>

<Snackbar snack={app.snack} ondismiss={(id) => app.dismissSnack(id)} onhold={(held) => app.holdSnack(held)} />
