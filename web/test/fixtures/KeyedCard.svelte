<!-- A task card in a keyed block, the way the card host swaps one open card for the next. -->
<script lang="ts">
  import type { AppState } from '../../src/lib/state.svelte.ts';
  import type { TimeStore } from '../../src/lib/time.svelte.ts';
  import TaskCard from '../../src/card/TaskCard.svelte';

  let { state, time, id }: { state: AppState; time: TimeStore; id: string } = $props();
</script>

{#key id}
  <TaskCard {state} {time} taskId={id} open={true} onrequestclose={() => {}} onclosed={() => {}} />
{/key}
<p class="after">after the card</p>
