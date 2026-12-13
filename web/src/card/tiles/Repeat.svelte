<!--
  Repeat: the rule in words with the next date it would make, and an editor for
  the whole rule (every n days / weeks / months, weekdays, day of the month,
  anchored on the ETA or the landing, optional time).
-->
<script lang="ts">
  import type { RepeatRule } from '@slipstream/shared';
  import { nextOccurrence } from '@slipstream/shared';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import Popover from '../../ui/Popover.svelte';
  import { repeatLabel } from '../../board/face.ts';
  import { useCard } from '../context.ts';
  import { cleanRule, REPEAT_INTERVAL_MAX, REPEAT_TIME } from '../repeat.ts';
  import { dayAndTime } from '../format.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  const DAYS = [
    { d: 1, label: 'Mon' },
    { d: 2, label: 'Tue' },
    { d: 3, label: 'Wed' },
    { d: 4, label: 'Thu' },
    { d: 5, label: 'Fri' },
    { d: 6, label: 'Sat' },
    { d: 0, label: 'Sun' },
  ];
  const UNITS = { day: ['day', 'days'], week: ['week', 'weeks'], month: ['month', 'months'] } as const;

  const rule = $derived(card.task.repeat);

  function next(r: RepeatRule): string | null {
    try {
      const at = nextOccurrence(r, {
        prevEta: card.task.eta ? Date.parse(card.task.eta) : null,
        landedAt: card.now,
        // In the zone the server will use when the task lands; shown in the display zone
        tz: card.repeatZone,
      });
      return dayAndTime(Date.parse(at), card.now, card.clock);
    } catch {
      return null;
    }
  }

  const summary = $derived(rule ? `${repeatLabel(rule)} · from ${rule.anchor === 'eta' ? 'the ETA' : 'landing'}` : null);
  const upcoming = $derived(rule ? next(rule) : null);

  // ---- Editor ----
  let anchor = $state<HTMLButtonElement>();
  let editing = $state(false);
  let draft = $state<RepeatRule>({ freq: 'week', interval: 1, anchor: 'eta' });
  let withTime = $state(false);
  /** The button that opened the editor (the repeat button, or + Repeat): focus goes back to it. */
  let opener = $state<HTMLElement | null>(null);

  function openEditor(e: MouseEvent) {
    opener = e.currentTarget as HTMLElement;
    draft = rule ? { ...rule, weekdays: rule.weekdays ? [...rule.weekdays] : undefined } : { freq: 'week', interval: 1, anchor: 'eta' };
    withTime = !!draft.time;
    editing = true;
  }

  const cleaned = (r: RepeatRule) => cleanRule(r, withTime);

  function toggleDay(d: number) {
    const days = new Set(draft.weekdays ?? []);
    if (days.has(d)) days.delete(d);
    else days.add(d);
    draft = { ...draft, weekdays: [...days] };
  }

  function save() {
    editing = false;
    void card.edit.patch({ repeat: cleaned(draft) });
  }

  function remove() {
    editing = false;
    if (rule) void card.edit.patch({ repeat: null });
  }

  const preview = $derived(editing ? next(cleaned(draft)) : null);
</script>

<TileFrame {spec} area="rep">
  {#snippet label()}<Icon name="repeat" size={16} />Repeat{/snippet}
  <button
    bind:this={anchor}
    type="button"
    class="rep-btn"
    aria-haspopup="dialog"
    aria-expanded={editing}
    aria-label={summary ? `Repeats ${summary}. Change repeat` : 'Does not repeat. Set a repeat'}
    onclick={openEditor}
  >
    {#if summary}
      <span class="x-kv"><b>{repeatLabel(rule!)}</b></span>
      <span class="x-empty">{upcoming ? `Next ${upcoming}` : summary}</span>
    {:else}
      <span class="x-empty">Does not repeat.</span>
    {/if}
  </button>
  {#if !summary}<Button variant="text" small icon="add" onclick={openEditor}>Repeat</Button>{/if}
</TileFrame>

{#if editing && anchor}
  <Popover {anchor} {opener} label="Repeat" width={360} onclose={() => (editing = false)}>
    <div class="pop-title">Repeat</div>
    <div class="pop-seg" role="group" aria-label="How often">
      <button type="button" aria-pressed={draft.freq === 'day'} onclick={() => (draft = { ...draft, freq: 'day' })}>Daily</button>
      <button type="button" aria-pressed={draft.freq === 'week'} onclick={() => (draft = { ...draft, freq: 'week' })}>Weekly</button>
      <button type="button" aria-pressed={draft.freq === 'month'} onclick={() => (draft = { ...draft, freq: 'month' })}
        >Monthly</button
      >
    </div>
    <label class="pop-field">
      Every
      <input
        type="number"
        min="1"
        max={REPEAT_INTERVAL_MAX}
        style:width="64px"
        value={draft.interval}
        oninput={(e) => (draft = { ...draft, interval: +(e.currentTarget as HTMLInputElement).value })}
      />
      {UNITS[draft.freq][draft.interval === 1 ? 0 : 1]}
    </label>
    {#if draft.freq === 'week'}
      <div class="days" role="group" aria-label="On these days">
        {#each DAYS as day (day.d)}
          <button
            type="button"
            class="day sl"
            aria-pressed={draft.weekdays?.includes(day.d) ?? false}
            onclick={() => toggleDay(day.d)}>{day.label}</button
          >
        {/each}
      </div>
    {:else if draft.freq === 'month'}
      <div class="pop-field">
        On
        <select
          value={draft.monthDay === undefined ? '' : String(draft.monthDay)}
          aria-label="Day of the month"
          onchange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            draft = { ...draft, monthDay: v === '' ? undefined : v === 'last' ? 'last' : +v };
          }}
        >
          <option value="">the same day</option>
          {#each Array.from({ length: 31 }, (_, i) => i + 1) as d (d)}<option value={String(d)}>day {d}</option>{/each}
          <option value="last">the last day</option>
        </select>
      </div>
    {/if}
    <div class="pop-seg" role="group" aria-label="Count from">
      <button type="button" aria-pressed={draft.anchor === 'eta'} onclick={() => (draft = { ...draft, anchor: 'eta' })}
        >From the ETA</button
      >
      <button type="button" aria-pressed={draft.anchor === 'landed'} onclick={() => (draft = { ...draft, anchor: 'landed' })}
        >From landing</button
      >
    </div>
    <label class="pop-field">
      <input type="checkbox" bind:checked={withTime} />
      At a set time
      {#if withTime}
        <input
          type="time"
          value={draft.time ?? REPEAT_TIME}
          aria-label="Time"
          onchange={(e) => (draft = { ...draft, time: (e.currentTarget as HTMLInputElement).value })}
          oninput={(e) => (draft = { ...draft, time: (e.currentTarget as HTMLInputElement).value })}
        />
      {/if}
    </label>
    <div class="pop-note">
      {preview ? `Landing it makes the next one for ${preview}.` : 'The next one is made when you land this task.'}
    </div>
    <div class="pop-actions">
      {#if rule}<span class="spacer"><Button variant="danger" small onclick={remove}>Stop repeating</Button></span>{/if}
      <Button variant="text" small onclick={() => (editing = false)}>Cancel</Button>
      <Button variant="filled" small onclick={save}>Done</Button>
    </div>
  </Popover>
{/if}

<style>
  .rep-btn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    margin: -4px -6px;
    padding: 4px 6px;
    border: 0;
    border-radius: var(--shape-md);
    background: transparent;
    color: inherit;
    text-align: left;
  }

  .rep-btn:hover {
    background: color-mix(in srgb, var(--sc-ink) 6%, transparent);
  }

  .days {
    display: flex;
    gap: 4px;
  }

  .day {
    flex: 1;
    height: 34px;
    padding: 0;
    border: 0;
    border-radius: var(--shape-sm);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline);
    background-color: transparent;
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .day[aria-pressed='true'] {
    box-shadow: none;
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }
</style>
