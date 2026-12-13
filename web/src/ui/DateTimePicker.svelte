<!--
  Date and time entry in the effective time zone, with optional quick picks.
  Controlled: `value` is an instant (epoch ms) or null, and every complete
  entry calls `onchange`. Date-only use (`withTime={false}`) reads and writes
  the start of the day.
-->
<script lang="ts">
  import { formatClock } from '@slipstream/shared';
  import { fromWallClock, wallClock } from '../lib/zoned.ts';

  interface Props {
    value: number | null;
    tz: string;
    now: number;
    withTime?: boolean;
    hour12?: boolean;
    /** Show quick picks: in 1 h, today 17:00, tomorrow 09:00, next Monday 09:00. */
    quick?: boolean;
    label?: string;
    onchange: (value: number | null) => void;
  }

  let { value, tz, now, withTime = true, hour12 = false, quick = false, label = 'Date', onchange }: Props = $props();

  const wall = $derived(value === null ? null : wallClock(value, tz));
  let date = $state('');
  let time = $state('');

  // Follow the value from outside (a quick pick, a clear)
  $effect(() => {
    date = wall?.date ?? '';
    time = wall?.time ?? (withTime ? '' : '00:00');
  });

  function commit() {
    if (!date) return;
    const at = fromWallClock(date, withTime ? time || '09:00' : '00:00', tz);
    if (at !== null) onchange(at);
  }

  function dayAt(offsetDays: number, hhmm: string): number | null {
    const today = wallClock(now, tz);
    const base = fromWallClock(today.date, '12:00', 'UTC')! + offsetDays * 86_400_000;
    return fromWallClock(new Date(base).toISOString().slice(0, 10), hhmm, tz);
  }

  const picks = $derived.by(() => {
    if (!quick) return [];
    const today = wallClock(now, tz);
    const toMonday = ((8 - today.weekday) % 7) || 7;
    const out: { label: string; at: number | null }[] = [];
    if (withTime) out.push({ label: 'In 1 h', at: Math.ceil((now + 3_600_000) / 60_000) * 60_000 });
    const five = dayAt(0, '17:00');
    if (withTime && five !== null && five > now + 15 * 60_000) out.push({ label: `Today ${formatClock(five, { tz, hour12 })}`, at: five });
    out.push({ label: withTime ? 'Tomorrow 09:00' : 'Tomorrow', at: dayAt(1, withTime ? '09:00' : '00:00') });
    out.push({ label: withTime ? 'Monday 09:00' : 'Next Monday', at: dayAt(toMonday, withTime ? '09:00' : '00:00') });
    return out.filter((p) => p.at !== null);
  });
</script>

<div class="dtp" role="group" aria-label={label}>
  <div class="dtp-row">
    <label class="dtp-field">
      <span>Date</span>
      <input type="date" bind:value={date} onchange={commit} />
    </label>
    {#if withTime}
      <label class="dtp-field">
        <span>Time</span>
        <input type="time" bind:value={time} onchange={commit} />
      </label>
    {/if}
  </div>
  {#if picks.length}
    <div class="dtp-quick">
      {#each picks as pick (pick.label)}
        <button
          type="button"
          class="dtp-pick sl"
          aria-pressed={value !== null && pick.at === value}
          onclick={() => onchange(pick.at)}>{pick.label}</button
        >
      {/each}
    </div>
  {/if}
</div>

<style>
  .dtp {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .dtp-row {
    display: flex;
    gap: 8px;
  }

  .dtp-field {
    position: relative;
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    padding: 6px 12px 4px;
    border-radius: var(--shape-sm) var(--shape-sm) 0 0;
    background: var(--md-sys-color-surface-container);
    box-shadow: inset 0 -1px 0 var(--md-sys-color-outline-strong);
  }

  .dtp-field:focus-within {
    box-shadow: inset 0 -2px 0 var(--md-sys-color-primary);
  }

  .dtp-field span {
    font: 500 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .dtp-field:focus-within span {
    color: var(--md-sys-color-primary);
  }

  .dtp-field input {
    min-width: 0;
    height: 28px;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font: 500 15px/24px var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-on-surface);
    color-scheme: light dark;
  }

  .dtp-quick {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .dtp-pick {
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-sm);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline);
    background-color: transparent;
    font: 500 13px/18px var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .dtp-pick[aria-pressed='true'] {
    box-shadow: none;
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }
</style>
