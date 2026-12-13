<!--
  A library field on the card, with the editor its type needs: text, long text,
  number with unit, single and multi select, checkbox, date, date-time,
  duration, URL, rating and progress.
-->
<script lang="ts">
  import type { FieldDef } from '@slipstream/shared';
  import { FLUENT_DOT_DARK, FLUENT_PRIMARY } from '../../theme/fluent.ts';
  import Button from '../../ui/Button.svelte';
  import DateTimePicker from '../../ui/DateTimePicker.svelte';
  import DurationInput from '../../ui/DurationInput.svelte';
  import Icon from '../../ui/Icon.svelte';
  import Popover from '../../ui/Popover.svelte';
  import { fromWallClock, wallClock } from '../../lib/zoned.ts';
  import { autosize } from '../autosize.ts';
  import { useCard } from '../context.ts';
  import { dayAndTime, dayDiff, dayWord, durationWords, shortDate } from '../format.ts';
  import LinkValue from '../LinkValue.svelte';
  import ProgressSlider from '../ProgressSlider.svelte';
  import TileFrame from '../TileFrame.svelte';
  import { hasValue, type TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec & { field: FieldDef };
  }

  let { spec }: Props = $props();
  const card = useCard();

  const field = $derived(spec.field);
  const config = $derived(field.config ?? {});
  const value = $derived(card.task.values[field.id]);
  type SelectOption = NonNullable<FieldDef['config']['options']>[number];
  const options = $derived<SelectOption[]>(config.options ?? []);

  function save(next: unknown) {
    const values = { ...card.task.values };
    if (next === null || next === undefined || next === '' || (Array.isArray(next) && !next.length)) delete values[field.id];
    else values[field.id] = next;
    void card.edit.patch({ values });
  }

  // ---- Text, long text and number: edited in place ----
  let text = $state('');
  let focused = $state(false);

  $effect(() => {
    if (!focused) text = value === undefined || value === null ? '' : String(value);
  });


  function commitText() {
    focused = false;
    if (field.type === 'number') {
      const raw = text.trim();
      if (raw === '') return value === undefined ? undefined : save(null);
      let n = Number(raw);
      if (!Number.isFinite(n)) {
        text = value === undefined || value === null ? '' : String(value);
        return;
      }
      if (config.min !== undefined) n = Math.max(config.min, n);
      if (config.max !== undefined) n = Math.min(config.max, n);
      if (n !== value) save(n);
      text = String(n);
      return;
    }
    const next = field.type === 'longtext' ? text.replace(/\s+$/, '') : text.trim();
    if (next !== (value ?? '')) save(next);
  }

  function onTextKey(e: KeyboardEvent) {
    const target = e.currentTarget as HTMLInputElement | HTMLTextAreaElement;
    if (e.key === 'Enter' && (field.type !== 'longtext' || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      target.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      focused = false;
      text = value === undefined || value === null ? '' : String(value);
      target.blur();
    }
  }

  // ---- Select and multi select ----
  const chosen = $derived(Array.isArray(value) ? (value as string[]) : typeof value === 'string' ? [value] : []);
  const picked = $derived(options.filter((o) => chosen.includes(o.id)));

  function pick(id: string) {
    if (field.type === 'multiselect') {
      save(chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]);
    } else {
      save(chosen[0] === id ? null : id);
    }
  }

  // ---- Date, date-time and duration: edited in a popover ----
  let anchor = $state<HTMLButtonElement>();
  let editing = $state(false);
  let pending = $state<number | null>(null);

  const instant = $derived.by((): number | null => {
    if (!hasValue(value)) return null;
    if (field.type === 'date' && typeof value === 'string') return fromWallClock(value, '00:00', card.clock.tz);
    if (field.type === 'datetime' && typeof value === 'string') {
      const t = Date.parse(value);
      return Number.isFinite(t) ? t : null;
    }
    if (field.type === 'duration' && typeof value === 'number') return value;
    return null;
  });

  const display = $derived.by(() => {
    if (instant === null) return null;
    if (field.type === 'date') return dayWord(instant, card.now, card.clock.tz);
    if (field.type === 'datetime') return dayAndTime(instant, card.now, card.clock);
    return durationWords(instant);
  });

  // "Tomorrow" says when; the date under it says which day
  const dateNote = $derived(
    field.type === 'date' && instant !== null && dayDiff(instant, card.now, card.clock.tz) >= -1 && dayDiff(instant, card.now, card.clock.tz) <= 1
      ? shortDate(instant, card.clock.tz)
      : null
  );

  function openEditor() {
    pending = instant;
    editing = true;
  }

  function commitPopover(next: number | null) {
    editing = false;
    if (next === null) return save(null);
    if (field.type === 'date') save(wallClock(next, card.clock.tz).date);
    else if (field.type === 'datetime') save(new Date(next).toISOString());
    else save(next);
  }

  // ---- URL ----
  let link = $state<LinkValue>();

  // ---- Rating ----
  const ratingMax = $derived(Math.max(1, Math.min(10, config.ratingMax ?? 5)));
  const rating = $derived(typeof value === 'number' ? value : 0);

  const icon = $derived(
    {
      text: 'notes',
      longtext: 'notes',
      number: null,
      select: null,
      multiselect: 'sell',
      checkbox: null,
      date: 'calendar_month',
      datetime: 'schedule',
      duration: 'timer',
      url: 'link',
      rating: null,
      progress: null,
    }[field.type as string] ?? null
  );
</script>

{#snippet option(o: SelectOption, role: 'radio' | 'toggle')}
  <button
    type="button"
    class="x-opt sl"
    class:no-dot={!chosen.includes(o.id)}
    role={role === 'radio' ? 'radio' : undefined}
    aria-checked={role === 'radio' ? chosen.includes(o.id) : undefined}
    aria-pressed={role === 'toggle' ? chosen.includes(o.id) : undefined}
    style:--dot-l={FLUENT_PRIMARY[o.color]}
    style:--dot-d={FLUENT_DOT_DARK[o.color] ?? FLUENT_PRIMARY[o.color]}
    onclick={() => pick(o.id)}>{o.label}</button
  >
{/snippet}

<TileFrame {spec} area="cust">
  {#snippet label()}{#if icon}<Icon name={icon} size={16} />{/if}{field.label}{/snippet}
  {#snippet aside()}
    {#if field.type === 'progress' && typeof value === 'number'}{Math.round(value)} %{/if}
    {#if field.type === 'url' && typeof value === 'string' && value}
      <button type="button" class="x-mini sl edit" aria-label="Edit {field.label}" onclick={() => link?.edit()}>
        <Icon name="edit" size={16} />
      </button>
    {/if}
  {/snippet}

  {#if field.type === 'text' || field.type === 'number'}
    <div class="val-row">
      <input
        class="x-input val"
        type={field.type === 'number' ? 'number' : 'text'}
        inputmode={field.type === 'number' ? 'decimal' : undefined}
        min={config.min}
        max={config.max}
        step={config.step ?? 'any'}
        placeholder={config.placeholder ?? (field.type === 'number' ? 'Add a number' : 'Add text')}
        aria-label={field.label}
        value={text}
        oninput={(e) => (text = (e.currentTarget as HTMLInputElement).value)}
        onfocus={() => (focused = true)}
        onblur={commitText}
        onkeydown={onTextKey}
      />
      {#if config.unit}<span class="unit">{config.unit}</span>{/if}
    </div>
  {:else if field.type === 'longtext'}
    <textarea
      use:autosize={text}
      class="x-input long"
      rows="2"
      placeholder={config.placeholder ?? 'Add text'}
      aria-label={field.label}
      bind:value={text}
      onfocus={() => (focused = true)}
      onblur={commitText}
      onkeydown={onTextKey}
    ></textarea>
  {:else if field.type === 'select'}
    {#if options.length}
      <div class="x-opts" role="radiogroup" aria-label={field.label}>
        {#each options as o (o.id)}
          {@render option(o, 'radio')}
        {/each}
      </div>
    {:else}
      <div class="x-empty">This field has no options yet.</div>
    {/if}
  {:else if field.type === 'multiselect'}
    <!-- The chosen tags; the full list opens in a popover -->
    <button
      bind:this={anchor}
      type="button"
      class="pick-btn"
      aria-haspopup="dialog"
      aria-expanded={editing}
      aria-label="{field.label}: {picked.map((o) => o.label).join(', ') || 'none'}. Change"
      onclick={() => (editing = true)}
    >
      {#if picked.length}
        <span class="x-opts">
          {#each picked as o (o.id)}
            <span class="x-opt no-dot tag"><Icon name="sell" size={16} />{o.label}</span>
          {/each}
        </span>
      {:else}
        <span class="x-empty">{options.length ? 'None.' : 'This field has no options yet.'}</span>
      {/if}
    </button>
  {:else if field.type === 'checkbox'}
    <button type="button" class="check sl" role="checkbox" aria-checked={value === true} onclick={() => save(value !== true)}>
      <Icon name={value === true ? 'check_box-fill' : 'check_box_outline_blank'} size={22} />
      {value === true ? 'Yes' : 'No'}
    </button>
  {:else if field.type === 'date' || field.type === 'datetime' || field.type === 'duration'}
    <button
      bind:this={anchor}
      type="button"
      class="pick-btn"
      aria-haspopup="dialog"
      aria-expanded={editing}
      aria-label="{field.label}: {display ?? 'not set'}. Change"
      onclick={openEditor}
    >
      {#if display}
        <span class="x-kv">
          <b>{display}</b>
          {#if dateNote}<small>{dateNote}</small>{/if}
        </span>
      {:else}
        <span class="x-empty">Not set.</span>
      {/if}
    </button>
  {:else if field.type === 'url'}
    <LinkValue
      bind:this={link}
      value={typeof value === 'string' ? value : null}
      label={field.label}
      emptyText="No link."
      onsave={save}
    />
  {:else if field.type === 'rating'}
    <div class="stars" role="radiogroup" aria-label={field.label}>
      {#each Array.from({ length: ratingMax }, (_, i) => i + 1) as n (n)}
        <button
          type="button"
          class="star"
          role="radio"
          aria-checked={rating === n}
          aria-label="{n} of {ratingMax}"
          class:on={n <= rating}
          onclick={() => save(rating === n ? null : n)}
        >
          <Icon name={n <= rating ? 'star-fill' : 'star'} size={22} />
        </button>
      {/each}
    </div>
  {:else if field.type === 'progress'}
    <ProgressSlider value={typeof value === 'number' ? value : null} label={field.label} onchange={save} />
    {#if typeof value !== 'number'}<div class="x-empty">Not tracked.</div>{/if}
  {/if}
</TileFrame>

{#if editing && anchor && field.type === 'multiselect'}
  <Popover {anchor} label={field.label} width={300} onclose={() => (editing = false)}>
    <div class="pop-title">{field.label}</div>
    {#if options.length}
      <div class="x-opts" role="group" aria-label={field.label}>
        {#each options as o (o.id)}
          {@render option(o, 'toggle')}
        {/each}
      </div>
    {:else}
      <div class="pop-note">This field has no options yet. Add them in Settings.</div>
    {/if}
    <div class="pop-actions">
      <span class="spacer">
        <Button variant="text" small disabled={!chosen.length} onclick={() => save(null)}>Clear</Button>
      </span>
      <Button variant="filled" small onclick={() => (editing = false)}>Done</Button>
    </div>
  </Popover>
{:else if editing && anchor}
  <Popover {anchor} label={field.label} width={field.type === 'duration' ? 300 : 340} onclose={() => (editing = false)}>
    <div class="pop-title">{field.label}</div>
    {#if field.type === 'duration'}
      <DurationInput
        value={pending}
        presets={[15, 30, 60, 120, 480].map((m) => m * 60_000)}
        label={field.label}
        onchange={(v) => (pending = v)}
      />
    {:else}
      <DateTimePicker
        value={pending}
        tz={card.clock.tz}
        hour12={card.clock.hour12}
        now={card.now}
        withTime={field.type === 'datetime'}
        quick
        label={field.label}
        onchange={(v) => (pending = v)}
      />
    {/if}
    <div class="pop-actions">
      <span class="spacer"><Button variant="text" small onclick={() => commitPopover(null)}>Clear</Button></span>
      <Button variant="text" small onclick={() => (editing = false)}>Cancel</Button>
      <Button variant="filled" small disabled={pending === null} onclick={() => commitPopover(pending)}>Done</Button>
    </div>
  </Popover>
{/if}

<style>
  .val-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  .val {
    font: 600 calc(16px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .unit {
    flex: none;
    font: 500 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    color: var(--sc-ink);
  }

  .long {
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    align-self: flex-start;
    height: 32px;
    margin-left: -6px;
    padding: 0 10px 0 4px;
    border: 0;
    border-radius: var(--shape-sm);
    background-color: transparent;
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
    --sl-c: var(--sc-ink);
  }

  .check[aria-checked='true'] :global(.i) {
    color: var(--sc);
  }

  .pick-btn {
    display: flex;
    align-self: stretch;
    margin: -4px -6px;
    padding: 4px 6px;
    border: 0;
    border-radius: var(--shape-md);
    background: transparent;
    color: inherit;
    text-align: left;
  }

  .pick-btn:hover {
    background: color-mix(in srgb, var(--sc-ink) 6%, transparent);
  }

  .x-opt.tag {
    gap: 4px;
    padding-left: 8px;
    box-shadow: none;
    background-color: var(--sc-cc);
    color: var(--md-sys-color-on-surface);
  }

  .x-opt.tag :global(.i) {
    color: var(--sc-ink);
  }

  .edit {
    width: 24px;
    height: 24px;
    margin: -4px -4px -4px 0;
  }

  .stars {
    display: flex;
    gap: 2px;
    margin-left: -4px;
  }

  .star {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--sc-ink);
  }

  .star.on {
    color: var(--sc);
  }

  .star:hover {
    background: color-mix(in srgb, var(--sc-ink) 8%, transparent);
  }
</style>
