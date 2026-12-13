<!--
  ETA: the countdown in display figures over the day and time, filled by the
  time state. Opens an editor for a date-time ETA or a timer, with Clear.
-->
<script lang="ts">
  import { formatCountdown } from '@slipstream/shared';
  import Button from '../../ui/Button.svelte';
  import DateTimePicker from '../../ui/DateTimePicker.svelte';
  import DurationInput from '../../ui/DurationInput.svelte';
  import Icon from '../../ui/Icon.svelte';
  import Popover from '../../ui/Popover.svelte';
  import { whenShort } from '../../board/when.ts';
  import { useCard } from '../context.ts';
  import { dayAndTime, durationWords } from '../format.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  const STATE_WORDS = ['', 'Due soon', 'Alert', 'Overdue'] as const;
  const TIMER_PRESETS = [15, 30, 45, 60, 120].map((m) => m * 60_000);

  const t = $derived(card.task);
  const eta = $derived(t.eta ? Date.parse(t.eta) : null);
  const hold = $derived(t.holdUntil && t.status !== 'landed' ? Date.parse(t.holdUntil) : null);
  const level = $derived(t.status === 'landed' || hold ? 0 : card.level);

  const view = $derived.by(() => {
    if (hold) {
      return {
        label: 'Holding until',
        main: formatCountdown(hold - card.now),
        sub: `${dayAndTime(hold, card.now, card.clock)}${eta ? ` · ETA ${dayAndTime(eta, card.now, card.clock)}` : ''}`,
      };
    }
    if (eta === null) return { label: 'ETA', main: '—', sub: 'No ETA set' };
    return {
      label: t.etaMode === 'timer' ? 'Timer' : 'ETA',
      main: formatCountdown(eta - card.now),
      sub:
        t.etaMode === 'timer' && t.timerDurationMs
          ? `${durationWords(t.timerDurationMs)} · ends ${dayAndTime(eta, card.now, card.clock).replace(/^Today /, '')}`
          : dayAndTime(eta, card.now, card.clock),
    };
  });

  const stateWord = $derived(
    level > 0
      ? STATE_WORDS[level]
      : eta !== null && !hold && t.status !== 'landed'
        ? `Due soon at ${whenShort(eta - card.dueSoonWindowMs, card.now, card.clock)}`
        : ''
  );

  // ---- Editor ----
  let anchor = $state<HTMLButtonElement>();
  let editing = $state(false);
  let mode = $state<'eta' | 'timer'>('eta');
  let at = $state<number | null>(null);
  let duration = $state<number | null>(null);

  function openEditor() {
    mode = t.etaMode === 'timer' ? 'timer' : 'eta';
    at = eta;
    duration = t.timerDurationMs ?? (mode === 'timer' && eta ? Math.max(60_000, eta - card.now) : null);
    editing = true;
  }

  function save() {
    editing = false;
    if (mode === 'timer') {
      if (!duration) return;
      void card.edit.patch({ eta: new Date(card.now + duration).toISOString(), etaMode: 'timer', timerDurationMs: duration });
    } else {
      if (at === null || at === eta) return;
      void card.edit.patch({ eta: new Date(at).toISOString(), etaMode: 'eta', timerDurationMs: null });
    }
  }

  function clear() {
    editing = false;
    if (t.eta !== null || t.etaMode !== 'eta') void card.edit.patch({ eta: null, etaMode: 'eta', timerDurationMs: null });
  }
</script>

<TileFrame {spec} area="eta" {level}>
  {#snippet label()}<Icon name="schedule" size={16} />{view.label}{/snippet}
  {#snippet aside()}{stateWord}{/snippet}
  <button
    bind:this={anchor}
    type="button"
    class="x-eta-btn"
    aria-haspopup="dialog"
    aria-expanded={editing}
    aria-label="{view.label} {view.main}, {view.sub}. Change ETA"
    onclick={openEditor}
  >
    <span class="x-eta">{view.main}</span>
    <span class="x-eta-sub">{view.sub}</span>
  </button>
</TileFrame>

{#if editing && anchor}
  <Popover {anchor} label="ETA" width={340} onclose={() => (editing = false)}>
    <div class="pop-title">ETA</div>
    <div class="pop-seg" role="group" aria-label="Kind of ETA">
      <button type="button" aria-pressed={mode === 'eta'} onclick={() => (mode = 'eta')}>Date and time</button>
      <button type="button" aria-pressed={mode === 'timer'} onclick={() => (mode = 'timer')}>Timer</button>
    </div>
    {#if mode === 'eta'}
      <DateTimePicker
        value={at}
        tz={card.clock.tz}
        hour12={card.clock.hour12}
        now={card.now}
        quick
        label="ETA"
        onchange={(v) => (at = v)}
      />
    {:else}
      <DurationInput variant="filled" value={duration} presets={TIMER_PRESETS} label="Timer" onchange={(v) => (duration = v)} />
      <div class="pop-note">The timer counts down from when you save.</div>
    {/if}
    <div class="pop-actions">
      <span class="spacer"><Button variant="text" small onclick={clear}>Clear</Button></span>
      <Button variant="text" small onclick={() => (editing = false)}>Cancel</Button>
      <Button variant="filled" small onclick={save}>Done</Button>
    </div>
  </Popover>
{/if}

<style>
  :global(.xo .tile.t-eta[data-level='1']) {
    background: var(--due-bg);
    color: var(--due-fg);
  }

  :global(.xo .tile.t-eta[data-level='2']) {
    background: var(--rem-bg);
    color: var(--rem-fg);
  }

  :global(.xo .tile.t-eta[data-level='3']) {
    background: var(--over-bg);
    color: var(--over-fg);
  }

  :global(.xo .tile.t-eta[data-level] .tile-label) {
    color: inherit;
  }

  .x-eta-btn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    margin: -4px -6px;
    padding: 4px 6px;
    border: 0;
    border-radius: var(--shape-md);
    background: transparent;
    color: inherit;
    text-align: left;
  }

  .x-eta-btn:hover {
    background: color-mix(in srgb, currentColor 8%, transparent);
  }

  .x-eta {
    font: 600 calc(36px * var(--text-scale))/calc(42px * var(--text-scale)) var(--font-ui);
    font-variation-settings: var(--rond);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .x-eta-sub {
    font: 400 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--sc-ink);
  }

  :global(.xo .tile.t-eta[data-level]) .x-eta-sub {
    color: inherit;
  }
</style>
