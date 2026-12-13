<!--
  Settings → Behaviour: how long a press takes to open a task's menu, which
  board quick add files a task on when it isn't opened from one, and whether
  Move to trash asks first. Each saves as it is changed.
-->
<script lang="ts">
  import type { AppState } from '../../lib/state.svelte.ts';
  import Segmented from '../../ui/Segmented.svelte';
  import Select from '../../ui/Select.svelte';
  import Switch from '../../ui/Switch.svelte';
  import { saveSettings } from '../save.ts';
  import { withCurrent } from '../withCurrent.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  const LONG_PRESS = [300, 500, 800, 1200];
  const FIRST_MAIN = '';

  const behaviour = $derived(app.settings.behaviour);
  const boards = $derived([...app.boards].sort((a, b) => a.position - b.position));
  const defaultBoard = $derived(boards.some((b) => b.id === behaviour.defaultBoardId) ? behaviour.defaultBoardId! : FIRST_MAIN);
  const uid = $props.id();
</script>

<section class="st-section" aria-labelledby="st-h-behaviour">
  <div class="st-head">
    <h2 id="st-h-behaviour">Behaviour</h2>
    <p>How Slipstream answers a press, where new tasks go, and when it asks first.</p>
  </div>

  <div class="st-block">
    <div class="st-group" role="group" aria-labelledby="bh-lp-{uid}">
      <span class="st-cap" id="bh-lp-{uid}">Long-press</span>
      <p class="st-hint">How long to press and hold a task before its menu opens (on touch screens, or instead of a right-click).</p>
      <Segmented
        label="Long-press"
        options={withCurrent(LONG_PRESS, behaviour.longPressMs).map((ms) => ({ value: ms, label: `${ms / 1000} s` }))}
        value={behaviour.longPressMs}
        onchange={(longPressMs) => void saveSettings(app, { behaviour: { longPressMs } })}
      />
    </div>

    <div class="st-group st-narrow-select">
      <Select
        label="Quick add files tasks on"
        value={defaultBoard}
        options={[{ value: FIRST_MAIN, label: 'The first main board' }, ...boards.map((b) => ({ value: b.id, label: b.name }))]}
        supporting="When quick add isn’t opened from a board. A board name typed with > still wins."
        onchange={(id) => void saveSettings(app, { behaviour: { defaultBoardId: id === FIRST_MAIN ? null : id } })}
      />
    </div>

    <div class="st-toggle">
      <span class="st-cap" id="bh-ct-{uid}">Confirm before moving to trash</span>
      <p class="st-hint">Ask before a task goes to the trash. Either way, Undo brings it back.</p>
      <Switch
        checked={behaviour.confirmTrash}
        labelledby="bh-ct-{uid}"
        onchange={(confirmTrash) => void saveSettings(app, { behaviour: { confirmTrash } })}
      />
    </div>
  </div>
</section>

<style>
  .st-narrow-select {
    max-width: 420px;
  }
</style>
