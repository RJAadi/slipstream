<!--
  Alarms: the automatic at-ETA notification plus the task's own alarms, each
  marked as went off and waiting (with Acknowledge), acknowledged, or still to
  come. "+ Alarm" adds one before the ETA (5, 15, 30, 60 min or custom) or at a time.
-->
<script lang="ts">
  import type { Alarm } from '@slipstream/shared';
  import { alarmFireAt, formatClock } from '@slipstream/shared';
  import Button from '../../ui/Button.svelte';
  import DateTimePicker from '../../ui/DateTimePicker.svelte';
  import DurationInput from '../../ui/DurationInput.svelte';
  import Icon from '../../ui/Icon.svelte';
  import Popover from '../../ui/Popover.svelte';
  import { whenShort } from '../../board/when.ts';
  import { useCard } from '../context.ts';
  import { alarmWhat, durationWords } from '../format.ts';
  import TileFrame from '../TileFrame.svelte';
  import type { TileSpec } from '../tiles.ts';

  interface Props {
    spec: TileSpec;
  }

  let { spec }: Props = $props();
  const card = useCard();

  const MIN = 60_000;
  const LEADS = [5, 15, 30, 60].map((m) => m * MIN);

  type Row = {
    id: string;
    what: string;
    state: 'firing' | 'acked' | 'waiting';
    when: string;
    alarm: Alarm | null;
  };

  const t = $derived(card.task);
  const eta = $derived(t.eta ? Date.parse(t.eta) : null);

  const rows = $derived.by((): Row[] => {
    const at = (ms: number) => whenShort(ms, card.now, card.clock);
    const out: (Row & { sort: number })[] = [];
    if (card.notifyAtEta && eta !== null) {
      const fired = eta <= card.now && t.status !== 'landed';
      const acked = fired && t.ackLevel >= 3;
      out.push({
        id: 'at-eta',
        what: 'At ETA',
        state: fired ? (acked ? 'acked' : 'firing') : 'waiting',
        when: fired ? `Went off ${at(eta)}` : `Goes off ${at(eta)}`,
        alarm: null,
        sort: eta,
      });
    }
    for (const a of card.alarms) {
      const fireAt = alarmFireAt(a, t);
      const firedAt = a.firedAt ? Date.parse(a.firedAt) : null;
      out.push({
        id: a.id,
        what: alarmWhat(a, card.now, card.clock),
        state: firedAt ? (a.acknowledgedAt ? 'acked' : 'firing') : 'waiting',
        when: firedAt ? `Went off ${at(firedAt)}` : fireAt !== null ? `Goes off ${at(fireAt)}` : 'Waits for an ETA',
        alarm: a,
        sort: fireAt ?? Number.MAX_SAFE_INTEGER,
      });
    }
    // What needs an answer first, then what is still to come, then what is done
    const RANK = { firing: 0, waiting: 1, acked: 2 } as const;
    return out.sort((a, b) =>
      RANK[a.state] - RANK[b.state] || (a.state === 'waiting' ? a.sort - b.sort : b.sort - a.sort)
    );
  });

  const STATE_WORDS = { firing: 'waiting for you', acked: 'acknowledged', waiting: '' } as const;

  function removeRow(row: Row) {
    if (row.alarm) void card.edit.removeAlarm(row.alarm.id);
    else void card.edit.patch({ notifyAtEta: false });
  }

  // ---- Adding ----
  let addBtn = $state<HTMLButtonElement>();
  let adding = $state(false);
  let custom = $state<number | null>(null);
  let at = $state<number | null>(null);
  let choice = $state<'lead' | 'custom' | 'at'>('lead');

  function openAdd() {
    choice = 'lead';
    custom = null;
    at = null;
    adding = true;
  }

  function addLead(ms: number) {
    adding = false;
    void card.edit.addAlarm({ kind: 'before_eta', offsetMs: ms });
  }

  function addCustom() {
    if (!custom) return;
    addLead(custom);
  }

  function addAt() {
    if (at === null) return;
    adding = false;
    void card.edit.addAlarm({ kind: 'at', at: new Date(at).toISOString() });
  }
</script>

<TileFrame {spec} area="alm">
  {#snippet label()}<Icon name="alarm" size={16} />Alarms{/snippet}

  {#each rows as row (row.id)}
    <div class="alm-row" class:firing={row.state === 'firing'}>
      <Icon
        name={row.state === 'firing' ? 'notifications_active-fill' : row.state === 'acked' ? 'done_all' : 'alarm'}
        size={20}
      />
      <div class="alm-t">
        {row.what}
        <small>{row.when}{STATE_WORDS[row.state] ? ` · ${STATE_WORDS[row.state]}` : ''}</small>
      </div>
      {#if row.state === 'firing' && !card.edit.creating}
        <span class="ack"><Button variant="tonal" small icon="done_all" onclick={() => card.edit.op('ack')}>Acknowledge</Button></span>
      {/if}
      <button
        type="button"
        class="x-mini sl alm-x"
        aria-label={row.alarm ? `Remove alarm ${row.what}` : 'Turn off the notification at ETA'}
        onclick={() => removeRow(row)}
      >
        <Icon name="close" size={18} />
      </button>
    </div>
  {:else}
    <div class="x-empty">No alarms on this task.</div>
  {/each}

  <Button variant="text" small icon="add" bind:el={addBtn} onclick={openAdd}>Alarm</Button>
</TileFrame>

{#if adding && addBtn}
  <Popover anchor={addBtn} label="Add an alarm" width={340} onclose={() => (adding = false)}>
    <div class="pop-title">Add an alarm</div>
    <div class="pop-seg" role="group" aria-label="Kind of alarm">
      <button type="button" aria-pressed={choice !== 'at'} onclick={() => (choice = 'lead')}>Before ETA</button>
      <button type="button" aria-pressed={choice === 'at'} onclick={() => (choice = 'at')}>At a time</button>
    </div>
    {#if choice !== 'at'}
      <div class="leads">
        {#each LEADS as ms (ms)}
          <button type="button" class="lead sl" onclick={() => addLead(ms)}>{durationWords(ms)} before</button>
        {/each}
        <button type="button" class="lead sl" aria-pressed={choice === 'custom'} onclick={() => (choice = 'custom')}
          >Custom…</button
        >
        {#if !card.notifyAtEta}
          <button type="button" class="lead sl" onclick={() => ((adding = false), card.edit.patch({ notifyAtEta: true }))}
            >At ETA</button
          >
        {/if}
      </div>
      {#if choice === 'custom'}
        <DurationInput variant="filled" value={custom} label="Time before ETA" onchange={(v) => (custom = v)} />
      {/if}
      {#if eta === null}<div class="pop-note">This task has no ETA yet; the alarm waits for one.</div>{/if}
    {:else}
      <DateTimePicker
        value={at}
        tz={card.clock.tz}
        hour12={card.clock.hour12}
        now={card.now}
        quick
        label="Alarm time"
        onchange={(v) => (at = v)}
      />
      {#if at !== null && at <= card.now}<div class="pop-note">That time has passed; pick a later one.</div>{/if}
    {/if}
    <div class="pop-actions">
      <Button variant="text" small onclick={() => (adding = false)}>Cancel</Button>
      {#if choice === 'custom'}
        <Button variant="filled" small disabled={!custom} onclick={addCustom}>Add</Button>
      {:else if choice === 'at'}
        <Button variant="filled" small disabled={at === null || at <= card.now} onclick={addAt}>
          Add at {at === null ? '…' : formatClock(at, card.clock)}
        </Button>
      {/if}
    </div>
  </Popover>
{/if}

<style>
  .alm-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    border-top: 1px solid color-mix(in srgb, var(--sc-ink) 14%, transparent);
  }

  .alm-row:first-of-type {
    border-top: 0;
  }

  .alm-row > :global(.i) {
    color: var(--sc-ink);
  }

  .ack {
    display: contents;
  }

  .ack :global(.i) {
    color: var(--over-ring);
  }

  .alm-row.firing > :global(.i) {
    color: var(--rem-icon);
  }

  .alm-t {
    flex: 1;
    min-width: 0;
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .alm-t small {
    display: block;
    font-size: calc(12px * var(--text-scale));
    line-height: calc(16px * var(--text-scale));
    color: var(--sc-ink);
  }

  .alm-x {
    opacity: 0;
    transition: opacity var(--dur-short4) linear;
  }

  .alm-row:hover .alm-x,
  .alm-row:focus-within .alm-x {
    opacity: 1;
  }

  @media (pointer: coarse) {
    .alm-x {
      opacity: 1;
    }
  }

  .leads {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .lead {
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-sm);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline);
    background-color: transparent;
    font: 500 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .lead[aria-pressed='true'] {
    box-shadow: none;
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }
</style>
