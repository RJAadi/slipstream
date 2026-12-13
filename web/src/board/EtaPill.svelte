<!--
  The fixed ETA column: a countdown over the clock time, filled by time state.
-->
<script lang="ts">
  import type { Level, Task } from '@slipstream/shared';
  import { formatCountdown } from '@slipstream/shared';
  import { whenShort, type ClockOpts } from './when.ts';

  interface Props {
    task: Task;
    now: number;
    level: Level;
    variant: 'active' | 'holding' | 'landed';
    clock: ClockOpts;
  }

  let { task, now, level, variant, clock }: Props = $props();

  const times = $derived.by((): { main: string; sub: string } => {
    if (variant === 'landed' && task.landedAt) {
      return { main: 'Landed', sub: whenShort(Date.parse(task.landedAt), now, clock) };
    }
    if (variant === 'holding' && task.holdUntil) {
      const until = Date.parse(task.holdUntil);
      return { main: formatCountdown(until - now), sub: `until ${whenShort(until, now, clock)}` };
    }
    if (!task.eta) return { main: '—', sub: 'No ETA' };
    const eta = Date.parse(task.eta);
    return { main: formatCountdown(eta - now), sub: whenShort(eta, now, clock) };
  });
</script>

<div
  class="tk-eta"
  data-k="eta"
  class:is-landed={variant === 'landed'}
  class:is-holding={variant === 'holding'}
  data-level={variant === 'active' && level > 0 ? level : null}
>
  <span class="eta-main">{times.main}</span>
  <span class="eta-sub">{times.sub}</span>
</div>

<style>
  .tk-eta {
    grid-area: eta;
    align-self: stretch;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-width: 0;
    padding: 4px;
    border-radius: 14px;
    text-align: center;
    transition:
      background-color var(--dur-medium2) var(--ease-standard),
      color var(--dur-medium2) var(--ease-standard);
  }

  .eta-main {
    font: 650 calc(16px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    font-variation-settings: var(--rond);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .eta-sub {
    margin-top: 1px;
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--sc-ink, var(--md-sys-color-on-surface-3));
  }

  /* Time states: due soon, alert, overdue */
  .tk-eta[data-level='1'] {
    background: var(--due-bg);
    color: var(--due-fg);
  }
  .tk-eta[data-level='2'] {
    background: var(--rem-bg);
    color: var(--rem-fg);
  }
  .tk-eta[data-level='3'] {
    background: var(--over-bg);
    color: var(--over-fg);
  }
  .tk-eta[data-level] .eta-sub {
    color: inherit;
  }
  .tk-eta[data-level='3'] .eta-sub {
    opacity: 0.9;
  }

  .is-landed .eta-main {
    padding: 0 8px;
    border-radius: var(--shape-full);
    background: var(--ok-bg);
    color: var(--ok-fg);
    font: 600 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
  }
  .is-landed .eta-sub {
    margin-top: 3px;
    color: var(--md-sys-color-on-surface-3);
  }

  .is-holding .eta-main {
    color: var(--md-sys-color-on-surface-variant);
  }
</style>
