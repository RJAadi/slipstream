<!--
  A board's summary line, under its name on the board and on its tucked
  standby header: "5 tasks · overdue +12m" or "3 tasks · next Tue 20:00".
  The count is its own box, so it can bounce when a task is dropped in.
-->
<script lang="ts">
  import { formatCountdown } from '@slipstream/shared';
  import { whenShort, type BoardSummary, type ClockOpts } from './when.ts';

  interface Props {
    summary: BoardSummary;
    now: number;
    clock: ClockOpts;
  }

  let { summary, now, clock }: Props = $props();
</script>

<span class="bh-sub">
  <span class="bh-count">{summary.count}</span>
  {summary.count === 1 ? 'task' : 'tasks'}
  {#if summary.overdueMs !== null}
    · <span class="is-over">overdue <b>{formatCountdown(-summary.overdueMs)}</b></span>
  {:else if summary.next}
    ·
    {#if summary.next.dueSoon}
      <span class="is-due">next <b>{whenShort(summary.next.eta, now, clock)}</b></span>
    {:else}
      next <b>{whenShort(summary.next.eta, now, clock)}</b>
    {/if}
  {/if}
</span>

<style>
  .bh-sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 400 calc(13px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-on-surface-3);
  }

  .bh-count {
    display: inline-block;
  }

  .bh-sub b {
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
  }

  .bh-sub .is-over {
    color: var(--over-text);
  }

  .bh-sub .is-due {
    color: var(--due-ring);
  }

  .bh-sub .is-over b,
  .bh-sub .is-due b {
    color: inherit;
  }
</style>
