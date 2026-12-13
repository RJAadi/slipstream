<script lang="ts">
  import type { Task, Level } from '@slipstream/shared';
  import { formatCountdown, formatClock } from '@slipstream/shared';

  interface Props {
    task: Task;
    now: number;
    level: Level;
    timeZone: string;
    hour12: boolean;
  }

  let { task, now, level, timeZone, hour12 }: Props = $props();

  const isLanded = $derived(!!task.landedAt);
  const isHolding = $derived(!!task.holdUntil && Date.parse(task.holdUntil) > now);

  const main = $derived(() => {
    if (isLanded) return 'Landed';

    if (isHolding) {
      const holdMs = Date.parse(task.holdUntil!) - now;
      return formatCountdown(holdMs);
    }

    if (!task.eta) return '—';

    const etaMs = Date.parse(task.eta) - now;
    return formatCountdown(etaMs);
  });

  const sub = $derived(() => {
    if (isLanded) {
      return formatClock(Date.parse(task.landedAt!), { tz: timeZone, hour12 });
    }

    if (isHolding) {
      return 'until ' + formatClock(Date.parse(task.holdUntil!), { tz: timeZone, hour12 });
    }

    if (!task.eta) return 'No ETA';

    return formatClock(Date.parse(task.eta), { tz: timeZone, hour12 });
  });

  const attClass = $derived(() => {
    if (level === 1) return 'approach';
    if (level === 2) return 'advisory';
    if (level === 3) return 'overdue';
    return '';
  });
</script>

<div
  class="tk-eta"
  class:is-landed={isLanded}
  class:is-holding={isHolding}
  data-att={attClass() || null}
>
  <span class="eta-main">{main()}</span>
  <span class="eta-sub">{sub()}</span>
</div>

<style>
  .tk-eta {
    grid-area: eta;
    align-self: stretch;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border-radius: 14px;
    padding: 4px;
    text-align: center;
    min-width: 0;
    transition: background-color var(--dur-medium2) var(--ease-standard),
      color var(--dur-medium2) var(--ease-standard);
  }

  .eta-main {
    font: 650 16px/20px var(--font-ui);
    font-variation-settings: var(--rond);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .eta-sub {
    font: 500 12px/16px var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    margin-top: 1px;
    color: var(--sc-ink, var(--md-sys-color-on-surface-3));
  }

  .tk-eta[data-att='approach'] {
    background: var(--due-bg);
    color: var(--due-fg);
  }

  .tk-eta[data-att='approach'] .eta-sub {
    color: var(--due-fg);
  }

  .tk-eta[data-att='advisory'] {
    background: var(--rem-bg);
    color: var(--rem-fg);
  }

  .tk-eta[data-att='advisory'] .eta-sub {
    color: var(--rem-fg);
  }

  .tk-eta[data-att='overdue'] {
    background: var(--over-bg);
    color: var(--over-fg);
  }

  .tk-eta[data-att='overdue'] .eta-sub {
    color: var(--over-fg);
    opacity: 0.9;
  }

  .tk-eta.is-landed .eta-main {
    font: 600 13px/18px var(--font-ui);
    color: var(--ok-fg);
    background: var(--ok-bg);
    padding: 0 8px;
    border-radius: var(--shape-full);
  }

  .tk-eta.is-landed .eta-sub {
    color: var(--md-sys-color-on-surface-3);
    margin-top: 3px;
  }

  .tk-eta.is-holding .eta-main {
    color: var(--md-sys-color-on-surface-variant);
  }
</style>
