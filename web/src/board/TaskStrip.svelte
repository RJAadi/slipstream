<script lang="ts">
  import type { Task, Sector, FieldDef, Settings, Level } from '@slipstream/shared';
  import Icon from '../ui/Icon.svelte';
  import EtaPill from './EtaPill.svelte';

  interface Props {
    task: Task;
    sector: Sector | undefined;
    faceFields: FieldDef[];
    now: number;
    level: Level;
    pulsing: boolean;
    settings: Settings;
  }

  let { task, sector, faceFields, now, level, pulsing, settings }: Props = $props();

  const sectorColor = $derived(sector?.color || 'teal');
  const sectorIcon = $derived(sector?.icon || 'sell');
  const sectorName = $derived(sector?.name || 'No sector');

  const priorityLabel = $derived(() => {
    const labels = ['Low', '', 'High', 'Urgent'];
    return labels[task.priority];
  });

  const isLanded = $derived(!!task.landedAt);
  const isHolding = $derived(!!task.holdUntil && Date.parse(task.holdUntil) > now);

  const isFiring = $derived(() => {
    // Check if any alarm is fired and not acknowledged
    // This would need to be passed in from parent or computed from alarms
    return level === 2;
  });

  const attClass = $derived(() => {
    if (level === 1) return 'approach';
    if (level === 2) return 'advisory';
    if (level === 3) return 'overdue';
    return '';
  });

  // Build field chips
  const fieldChips = $derived(() => {
    const chips: Array<{ key: string; html: string }> = [];

    // State chip (In progress or Repeat)
    if (!isLanded) {
      if (task.status === 'in_progress') {
        chips.push({
          key: 'status',
          html: `<span class="fc fc-state"><svg class="i i-16" fill="currentColor"><use href="#i-play_circle"/></svg>In progress</span>`,
        });
      } else if (task.repeat) {
        const freq =
          task.repeat.freq.charAt(0).toUpperCase() + task.repeat.freq.slice(1);
        chips.push({
          key: 'repeat',
          html: `<span class="fc fc-state"><svg class="i i-16" fill="currentColor"><use href="#i-repeat"/></svg>${freq}ly</span>`,
        });
      }
    }

    // Face fields
    for (const field of faceFields) {
      if (field.key === 'builtin:checklist' && task.checklist && task.checklist.length > 0) {
        const done = task.checklist.filter((item) => item.done).length;
        const total = task.checklist.length;
        chips.push({
          key: 'checklist',
          html: `<span class="fc"><svg class="i i-16" fill="currentColor"><use href="#i-checklist"/></svg>${done}/${total}</span>`,
        });
      } else if (
        field.type === 'progress' &&
        task.values[field.id] != null
      ) {
        const progress = Number(task.values[field.id]);
        chips.push({
          key: 'progress',
          html: `<span class="fc fc-prog"><span class="bar"><b style="width:${progress}%"></b></span>${progress}%</span>`,
        });
      } else if (field.type === 'select' && task.values[field.id]) {
        const optionId = String(task.values[field.id]);
        const option = field.config.options?.find((o) => o.id === optionId);
        if (option) {
          chips.push({
            key: field.id,
            html: `<span class="fc fc-sel" data-dot="${option.color}"><span class="dot"></span>${option.label}</span>`,
          });
        }
      } else if (field.key === 'builtin:repeat' && task.repeat) {
        const freq =
          task.repeat.freq.charAt(0).toUpperCase() + task.repeat.freq.slice(1);
        chips.push({
          key: 'repeat',
          html: `<span class="fc fc-state"><svg class="i i-16" fill="currentColor"><use href="#i-repeat"/></svg>${freq}ly</span>`,
        });
      } else if (field.type === 'url' && task.link) {
        const host = new URL(task.link).hostname;
        chips.push({
          key: 'link',
          html: `<a class="fc fc-link" href="${task.link}" target="_blank" rel="noopener" aria-label="Open link ${host}"><svg class="i i-16" fill="currentColor"><use href="#i-link"/></svg></a>`,
        });
      }
    }

    return chips;
  });
</script>

<li
  class="task sl"
  class:is-landed={isLanded}
  class:is-holding={isHolding}
  data-id={task.id}
  data-sc={sectorColor}
  data-urg={task.priority}
  data-att={pulsing ? attClass() : null}
  data-pinned={task.pinned || null}
  tabindex="0"
  aria-label="{task.title}, {sectorName}, {priorityLabel() || 'Normal'} priority{task.pinned
    ? ', pinned'
    : ''}"
>
  <span class="t-av">
    <Icon name={sectorIcon} size={20} />
  </span>

  <div class="t-main">
    <span class="t-title">{task.title}</span>
    {#if task.pinned}
      <Icon name="keep-fill" size={16} />
    {/if}
    {#if isFiring()}
      <svg
        class="bell i-16"
        fill="currentColor"
        style="color: var(--rem-icon)"
        aria-hidden="true"
      >
        <use href="#i-notifications_active-fill"></use>
      </svg>
    {/if}
  </div>

  {#if priorityLabel()}
    <span class="t-pri" data-k="urg" data-p={task.priority}>
      {#if task.priority === 0}
        Low
      {:else if task.priority === 2}
        <Icon name="keyboard_double_arrow_up" size={14} />
        High
      {:else if task.priority === 3}
        <Icon name="priority_high" size={14} />
        Urgent
      {/if}
    </span>
  {/if}

  <div class="t-fields">
    {#each fieldChips() as chip (chip.key)}
      {@html chip.html}
    {/each}
  </div>

  <EtaPill
    {task}
    {now}
    {level}
    timeZone={settings.display.timeZone ||
      Intl.DateTimeFormat().resolvedOptions().timeZone}
    hour12={settings.display.clock.hour12}
  />

  <i class="flag" aria-hidden="true"></i>
</li>

<style>
  .task {
    position: relative;
    flex: none;
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr) auto 78px;
    grid-template-areas:
      'av main pri eta'
      'av fields fields eta';
    column-gap: 12px;
    row-gap: 6px;
    align-items: center;
    padding: 12px;
    min-height: 78px;
    border-radius: var(--shape-lg);
    background-color: var(--sc-c, var(--md-sys-color-surface-container));
    color: var(--md-sys-color-on-surface);
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: pan-y;
    outline-offset: 3px;
    --sl-c: var(--md-sys-color-on-surface);
    overflow: visible;
    transition: transform var(--dur-medium2) var(--ease-emphasized),
      box-shadow var(--dur-short4) var(--ease-standard),
      opacity var(--dur-medium2) linear,
      background-color var(--dur-medium2) linear;
  }

  .task:hover .t-av {
    transform: scale(1.06);
  }

  .t-av {
    grid-area: av;
    align-self: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--sc);
    color: var(--sc-on);
    transition: transform var(--dur-medium2) var(--ease-emphasized);
  }

  .t-main {
    grid-area: main;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 22px;
  }

  .t-title {
    font: 500 15px/20px var(--font-ui);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .bell {
    width: 16px;
    height: 16px;
    flex: none;
    transform-origin: 50% 12%;
  }

  .task[data-att='advisory'] .bell {
    animation: bell 2.2s var(--ease-standard) infinite;
  }

  @keyframes bell {
    0%,
    55%,
    100% {
      transform: rotate(0);
    }
    60% {
      transform: rotate(16deg);
    }
    66% {
      transform: rotate(-14deg);
    }
    72% {
      transform: rotate(9deg);
    }
    78% {
      transform: rotate(-5deg);
    }
    84% {
      transform: rotate(0);
    }
  }

  .t-pri {
    grid-area: pri;
    justify-self: end;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 9px 0 6px;
    border-radius: var(--shape-full);
    font: 600 12px/16px var(--font-ui);
    white-space: nowrap;
  }

  .t-pri[data-p='0'] {
    padding: 0 2px;
    font-weight: 500;
    color: var(--sc-ink);
  }

  .t-pri[data-p='2'] {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
  }

  .t-pri[data-p='3'] {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .t-fields {
    grid-area: fields;
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    overflow: hidden;
    height: 26px;
  }

  :global(.fc) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 8px 0 6px;
    flex: none;
    border-radius: var(--shape-sm);
    background: var(--sc-cc, var(--md-sys-color-surface-lowest));
    color: var(--sc-ink, var(--md-sys-color-on-surface-variant));
    font: 500 12px/16px var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    text-decoration: none;
  }

  :global(.fc-sel) {
    gap: 6px;
  }

  :global(.fc-sel .dot) {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
    background: var(--dot, #69797e);
    margin: 0 1px 0 2px;
  }

  :global(.fc-link) {
    width: 26px;
    padding: 0;
    justify-content: center;
    border-radius: 50%;
  }

  :global(.fc-link:hover) {
    background: var(--sc);
    color: var(--sc-on);
  }

  :global(.fc-prog) {
    gap: 6px;
    padding-left: 8px;
  }

  :global(.fc-prog .bar) {
    width: 22px;
    height: 4px;
    border-radius: 2px;
    background: color-mix(
      in srgb,
      var(--sc-ink) 22%,
      transparent
    );
    overflow: hidden;
  }

  :global(.fc-prog .bar b) {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--sc);
  }

  :global(.fc-state) {
    color: var(--sc-ink);
  }

  /* Landed / holding */
  .task.is-landed {
    --sc-c: var(--md-sys-color-surface-container);
    --sc-ink: var(--md-sys-color-on-surface-variant);
  }

  .task.is-landed .t-title {
    color: var(--md-sys-color-on-surface-variant);
  }

  .task.is-landed .t-av {
    filter: saturate(0);
    opacity: 0.7;
  }

  .task.is-holding {
    --sc-c: var(--md-sys-color-surface-container);
  }

  .task.is-holding .t-av {
    filter: saturate(0.45);
  }

  /* Attention pulses */
  .task::after {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: 20px;
    border: 2px solid transparent;
    pointer-events: none;
    opacity: 0;
  }

  .task[data-att='approach']::after {
    border-color: var(--due-ring);
    animation: pulse-soft 2.6s var(--ease-standard) infinite;
  }

  .task[data-att='advisory']::after {
    border-color: var(--due-ring);
    border-width: 2.5px;
    animation: pulse-fast 1s ease-in-out infinite;
  }

  .task[data-att='overdue'] {
    box-shadow: inset 0 0 0 2px var(--over-ring);
  }

  .task[data-att='overdue']::after {
    inset: -5px;
    border-radius: 21px;
    border: 3px solid var(--over-ring);
    animation: pulse-strong 2.8s cubic-bezier(0.3, 0, 0.2, 1) infinite;
  }

  @keyframes pulse-soft {
    0%,
    100% {
      opacity: 0.15;
    }
    50% {
      opacity: 0.9;
    }
  }

  @keyframes pulse-fast {
    0%,
    100% {
      opacity: 0.2;
      transform: scale(1);
    }
    50% {
      opacity: 1;
      transform: scale(1.008, 1.04);
    }
  }

  @keyframes pulse-strong {
    0% {
      opacity: 1;
      transform: scale(1, 1);
    }
    65% {
      opacity: 0;
      transform: scale(1.03, 1.2);
    }
    100% {
      opacity: 0;
      transform: scale(1.03, 1.2);
    }
  }

  /* Static marker for reduced motion */
  .flag {
    position: absolute;
    top: -3px;
    right: -3px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    display: none;
    box-shadow: 0 0 0 2px var(--md-sys-color-surface);
    pointer-events: none;
  }

  .task[data-att='approach'] > .flag,
  .task[data-att='advisory'] > .flag {
    background: var(--due-ring);
  }

  .task[data-att='overdue'] > .flag {
    background: var(--over-ring);
  }

  @media (prefers-reduced-motion: reduce) {
    .task::after,
    .bell {
      animation: none !important;
    }

    .task[data-att]::after {
      opacity: 1;
      transform: none;
    }

    .task[data-att] > .flag {
      display: block;
    }

    .task,
    .t-av {
      transition-duration: 1ms !important;
    }
  }

  /* Container queries for narrow boards */
  @container bd (max-width: 400px) {
    .task .t-fields > :global(.fc:nth-child(n + 3)) {
      display: none;
    }
  }

  @container bd (max-width: 340px) {
    .task .t-fields > :global(.fc:nth-child(n + 2)) {
      display: none;
    }
  }
</style>
