<!--
  The notifications panel, hung from the bell and lined up with its right
  edge, in the menu's look. Under the header ("N waiting for you" or "all
  clear") the newest notifications come first (at most 50): the message with
  its task's title in bold, then a Late tag when it went off while nobody was
  there, when it went off (for an overdue notice, since when the task is
  overdue) and the board. A waiting one leads with its level's
  icon and has its own Acknowledge; an acknowledged one is muted. A row opens
  its task's card; Acknowledge all acks everything waiting. Opening it loads
  the history, so acknowledged notifications show too.
-->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Notification } from '@slipstream/shared';
  import { api } from '../lib/api.ts';
  import type { AppState } from '../lib/state.svelte.ts';
  import { clockOpts, whenShort } from '../board/when.ts';
  import Popover from '../ui/Popover.svelte';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import RichText from '../ui/RichText.svelte';
  import type { Rich } from '../lib/rich.ts';
  import { ALERT_LEVEL, newestFirst, notificationText, OVERDUE_LEVEL, overdueSince, PANEL_LIMIT, type Notifier } from './notifier.ts';

  interface Props {
    state: AppState;
    now: number;
    notifier: Pick<Notifier, 'ack' | 'ackAll' | 'openTask'>;
    anchor: HTMLElement;
    onclose: () => void;
  }

  let { state: app, now, notifier, anchor, onclose }: Props = $props();

  let body = $state<HTMLDivElement>();

  const waiting = $derived(app.unacknowledged.length);
  const shown = $derived(newestFirst(app.notifications).slice(0, PANEL_LIMIT));
  const clock = $derived(clockOpts(app.settings));

  interface Row {
    n: Notification;
    /** The task's title, else the message: what the row's Acknowledge names. */
    name: string;
    text: Rich;
    meta: string;
    acked: boolean;
    icon: string;
  }

  const rows = $derived(
    shown.map((n): Row => {
      const task = n.taskId ? app.tasksById.get(n.taskId) : undefined;
      const board = task ? app.boards.find((b) => b.id === task.boardId) : undefined;
      const acked = !!n.acknowledgedAt;
      // An alarm went off; an overdue notice says since when its task is overdue
      const when =
        n.level === OVERDUE_LEVEL && !n.alarmId
          ? `overdue since ${whenShort(overdueSince(n, task), now, clock)}`
          : `went off ${whenShort(Date.parse(n.createdAt), now, clock)}`;
      const meta = [when, board?.name ?? null, acked ? 'acknowledged' : null];
      return {
        n,
        name: task?.title ?? n.message,
        text: notificationText(n, task),
        meta: meta.filter(Boolean).join(' · '),
        acked,
        icon: acked ? 'done_all' : n.level === ALERT_LEVEL ? 'notifications_active-fill' : n.level > ALERT_LEVEL ? 'schedule' : 'notifications',
      };
    })
  );

  onMount(() => {
    // The bootstrap has only what is waiting: the history brings the acknowledged ones
    api.notifications
      .list(PANEL_LIMIT)
      .then((list) => app.mergeNotifications(list))
      .catch(() => {});
  });

  function open(row: Row) {
    if (!row.n.taskId) return;
    onclose();
    notifier.openTask(row.n.taskId);
  }

  /** The button pressed goes away with what it acked: focus stays in the panel, on that row or the panel. */
  async function keepFocus(row: HTMLElement | null) {
    await tick();
    if (body?.contains(document.activeElement)) return;
    (row?.querySelector<HTMLElement>('.nr-open[type="button"]') ?? body?.closest<HTMLElement>('[role="dialog"]'))?.focus({ preventScroll: true });
  }

  function ack(row: Row, e: MouseEvent) {
    const li = (e.currentTarget as HTMLElement).closest<HTMLElement>('.nr');
    void notifier.ack(row.n.id);
    void keepFocus(li);
  }

  function ackAll() {
    void notifier.ackAll();
    void keepFocus(body?.querySelector<HTMLElement>('.nr') ?? null);
  }
</script>

{#snippet rowText(row: Row)}
  <span class="nr-i"><Icon name={row.icon} size={20} /></span>
  <span class="nr-t">
    <span class="nr-msg"><RichText text={row.text} /></span>
    <span class="nr-line">
      {#if row.n.late}<span class="nr-late">Late</span>{/if}
      <span class="nr-m">{row.meta}</span>
    </span>
  </span>
{/snippet}

<Popover {anchor} label="Notifications" width={400} align="end" menu {onclose}>
  <div class="np" bind:this={body}>
    <div class="np-head">
      Notifications
      <span class="np-sub">{waiting ? `${waiting} waiting for you` : 'all clear'}</span>
    </div>

    {#if rows.length}
      <ul class="np-list">
        {#each rows as row (row.n.id)}
          <li class="nr" class:is-acked={row.acked} data-level={row.n.level}>
            {#if row.n.taskId}
              <button type="button" class="nr-open sl" onclick={() => open(row)}>{@render rowText(row)}</button>
            {:else}
              <div class="nr-open">{@render rowText(row)}</div>
            {/if}
            {#if !row.acked}
              <span class="nr-ack">
                <Button variant="tonal" small ariaLabel="Acknowledge {row.name}" onclick={(e) => ack(row, e)}>Acknowledge</Button>
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="np-note">Alarms that go off and overdue tasks show here.</p>
    {/if}

    {#if waiting}
      <div class="np-div" role="separator"></div>
      <button type="button" class="np-all sl" onclick={ackAll}>
        <span class="np-all-i"><Icon name="done_all" size={20} /></span>
        Acknowledge all
      </button>
    {/if}
  </div>
</Popover>

<style>
  .np {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .np-head {
    display: flex;
    flex-direction: column;
    padding: 8px 12px;
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .np-sub {
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .np-note {
    margin: 0;
    padding: 2px 12px 6px;
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .np-list {
    display: flex;
    flex-direction: column;
    max-height: min(520px, calc(100vh - 220px));
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  .nr {
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: var(--shape-md);
  }

  .nr-open {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-height: 56px;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--shape-md);
    background-color: transparent;
    color: var(--md-sys-color-on-surface);
    text-align: left;
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .nr-i {
    display: contents;
    color: var(--md-sys-color-on-surface-variant);
  }

  .nr-i :global(.i) {
    margin-top: 2px;
  }

  .nr[data-level='2'] .nr-i {
    color: var(--rem-icon);
  }

  .nr[data-level='3'] .nr-i {
    color: var(--over-text);
  }

  .nr-t {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  /* The message, its task's title in bold; two lines at most */
  .nr-msg {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .nr-msg :global(b) {
    font-weight: 500;
  }

  .nr-line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .nr-late {
    flex: none;
    height: 18px;
    padding: 0 7px;
    border-radius: var(--shape-full);
    background: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface-variant);
    font: 500 calc(11px * var(--text-scale))/calc(18px * var(--text-scale)) var(--font-ui);
  }

  .nr-m {
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .nr-ack {
    flex: none;
    margin-right: 6px;
  }

  /* Acknowledged: muted, nothing left to answer */
  .nr.is-acked .nr-msg {
    color: var(--md-sys-color-on-surface-variant);
  }

  .nr.is-acked .nr-msg :global(b) {
    font-weight: 400;
  }

  .nr.is-acked .nr-i {
    color: var(--md-sys-color-on-surface-3);
  }

  .np-div {
    height: 1px;
    margin: 6px 4px;
    background: var(--md-sys-color-outline-variant);
  }

  .np-all {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-md);
    background-color: transparent;
    color: var(--md-sys-color-on-surface);
    text-align: left;
    font: 400 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .np-all-i {
    display: contents;
    color: var(--md-sys-color-on-surface-variant);
  }

  @media (pointer: coarse) {
    .np-all {
      height: 48px;
    }
  }
</style>
