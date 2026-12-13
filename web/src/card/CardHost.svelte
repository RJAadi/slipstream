<!--
  Shows the task card the route asks for (#/task/<id>) and the new-task form
  when one is requested. Closing a task card clears the route; a different task
  in the route closes the open card first.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { Id } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { router } from '../lib/router.svelte.ts';
  import { cardRequests } from './open.svelte.ts';
  import TaskCard from './TaskCard.svelte';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state: app, time }: Props = $props();

  type Shown = { id: Id; from: { strip: HTMLElement; liftedAt: number } | null; n: number };

  let shown = $state<Shown | null>(null);
  let shownOpen = $state(false);
  /** The create-mode card was asked to close and is collapsing. */
  let createClosing = $state(false);
  let n = 0;

  function routedId(): Id | null {
    return router.route.name === 'task' ? router.route.id : null;
  }

  function show(id: Id) {
    if (!app.tasksById.has(id)) {
      router.navigate({ name: 'board' });
      app.toast('That task isn’t here any more');
      return;
    }
    shown = { id, from: cardRequests.takeStrip(id), n: ++n };
    shownOpen = true;
  }

  $effect(() => {
    const id = routedId();
    untrack(() => {
      if (!shown) {
        if (id) show(id);
      } else if (shown.id !== id) {
        // Collapse the open card; a newly routed task opens once it is gone
        shownOpen = false;
      }
    });
  });

  // A new task needs a board to go on
  $effect(() => {
    if (cardRequests.create && !app.boards.length) {
      untrack(() => {
        cardRequests.create = null;
        app.toast('Add a board first');
      });
    }
  });

  function closed() {
    const was = shown?.id;
    shown = null;
    const id = routedId();
    if (id && id !== was) show(id);
    // The card closed itself (its task went away) while the route still names it
    else if (id) router.navigate({ name: 'board' });
  }
</script>

{#if shown}
  {#key shown.n}
    <TaskCard
      state={app}
      {time}
      taskId={shown?.id}
      from={shown?.from ?? null}
      open={shownOpen}
      onrequestclose={() => {
        if (routedId() === shown?.id) router.navigate({ name: 'board' });
        else shownOpen = false;
      }}
      onclosed={closed}
    />
  {/key}
{/if}

{#if cardRequests.create && app.boards.length}
  {#key cardRequests.create}
    <TaskCard
      state={app}
      {time}
      mode="create"
      draft={cardRequests.create.draft}
      origin={cardRequests.create.origin}
      closeTo={cardRequests.create.closeTo ?? null}
      open={!createClosing}
      onrequestclose={() => (createClosing = true)}
      onclosed={() => {
        cardRequests.create = null;
        createClosing = false;
      }}
    />
  {/key}
{/if}
