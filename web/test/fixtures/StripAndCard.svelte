<!-- A board with one task's strip (in its active or landed list) and that task's card, opened from the strip. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { AppState } from '../../src/lib/state.svelte.ts';
  import type { TimeStore } from '../../src/lib/time.svelte.ts';
  import TaskCard from '../../src/card/TaskCard.svelte';

  let { state: app, time }: { state: AppState; time: TimeStore } = $props();

  const task = $derived(app.tasksById.get('a'));
  let open = $state(true);
  let shown = $state(true);
  /** The strip the card was opened from, as a click hands it over. */
  let from = $state<{ strip: HTMLElement; liftedAt: number } | null>(null);

  onMount(() => {
    const strip = document.querySelector<HTMLElement>('.task[data-id="a"]')!;
    strip.querySelector<HTMLElement>('.t-hit')!.focus();
    from = { strip, liftedAt: performance.now() - 1000 };
  });
</script>

<section class="board">
  <ol class="active">
    {#if task && !task.landedAt}
      <li><div class="task" data-id="a"><button type="button" class="t-hit">{task.title}</button></div></li>
    {/if}
  </ol>
  <ol class="landed">
    {#if task?.landedAt}
      <li><div class="task" data-id="a"><button type="button" class="t-hit">{task.title}</button></div></li>
    {/if}
  </ol>
</section>

{#if from && shown}
  <TaskCard state={app} {time} taskId="a" {from} {open} onrequestclose={() => (open = false)} onclosed={() => (shown = false)} />
{/if}
