<!--
  A task on a board: a sector-tinted card with a sector disc, the title row,
  face-field chips and the fixed ETA column. Attention (data-level) paints the
  ETA fill and a ring; data-pulsing animates the ring on a pseudo-element.
-->
<script lang="ts">
  import { filterTasks, type FieldDef, type Id, type Level, type Sector, type Task } from '@slipstream/shared';
  import { FLUENT_DOT_DARK, FLUENT_PRIMARY } from '../theme/fluent.ts';
  import Icon from '../ui/Icon.svelte';
  import EtaPill from './EtaPill.svelte';
  import { cardRequests } from '../card/open.svelte.ts';
  import { chipSegment, faceChips } from './face.ts';
  import { fitChips } from './fitChips.ts';
  import { sectorLook } from './sector.ts';
  import { whenShort, type ClockOpts } from './when.ts';
  import { search } from '../search/search.svelte.ts';

  interface Props {
    task: Task;
    sector: Sector | undefined;
    faceFields: Id[];
    fields: ReadonlyMap<Id, FieldDef>;
    now: number;
    level: Level;
    pulsing: boolean;
    variant?: 'active' | 'holding' | 'landed';
    clock: ClockOpts;
  }

  let { task, sector, faceFields, fields, now, level, pulsing, variant = 'active', clock }: Props = $props();

  const PRIORITY = ['Low', 'Normal', 'High', 'Urgent'] as const;
  const ATTENTION = ['', 'due soon', 'alert', 'overdue'] as const;

  let stripEl = $state<HTMLElement>();
  const look = $derived(sectorLook(sector));
  const chips = $derived(faceChips(task, faceFields, fields));
  const fieldsId = $derived(`strip-${task.id}-fields`);

  // While the search field holds a query, a miss dims and a hit gets a ring
  const searchMatch = $derived.by((): 'hit' | 'miss' | null => {
    const q = search.query.trim();
    if (!q) return null;
    return filterTasks([task], q, { sectors: sector ? [sector] : [], fields: [...fields.values()] }).length ? 'hit' : 'miss';
  });

  const label = $derived.by(() => {
    const parts: string[] = [task.title, look.name, `${PRIORITY[task.priority]} priority`];
    if (variant === 'landed' && task.landedAt) parts.push(`landed ${whenShort(Date.parse(task.landedAt), now, clock)}`);
    else if (variant === 'holding' && task.holdUntil)
      parts.push(`holding until ${whenShort(Date.parse(task.holdUntil), now, clock)}`);
    else parts.push(task.eta ? `ETA ${whenShort(Date.parse(task.eta), now, clock)}` : 'no ETA');
    if (level > 0) parts.push(ATTENTION[level]);
    if (task.pinned) parts.push('pinned');
    return parts.join(', ');
  });

  /** Click or Enter: the strip explodes into its card. (Keys that move between strips are in lib/keyboard.ts.) */
  function open() {
    if (stripEl) cardRequests.openFromStrip(task.id, stripEl);
  }
</script>

<div
  bind:this={stripEl}
  class="task sl"
  class:is-landed={variant === 'landed'}
  class:is-holding={variant === 'holding'}
  class:no-fields={chips.length === 0}
  class:search-miss={searchMatch === 'miss'}
  class:search-hit={searchMatch === 'hit'}
  data-id={task.id}
  data-sc={look.colorSet}
  data-level={level > 0 ? level : null}
  data-pulsing={level > 0 && pulsing ? '' : null}
>
  <button
    type="button"
    class="t-hit"
    aria-label={label}
    aria-describedby={chips.length ? fieldsId : null}
    aria-haspopup="dialog"
    aria-keyshortcuts="Shift+F10"
    onclick={open}
  ></button>

  <span class="t-av" data-k="band" aria-hidden="true"><Icon name={look.icon} size={20} /></span>

  <div class="t-main" data-k="title">
    <span class="t-title">{task.title}</span>
    {#if task.pinned}<span class="t-pin" aria-hidden="true"><Icon name="keep-fill" size={16} /></span>{/if}
    {#if level === 2}<span class="bell" aria-hidden="true"><Icon name="notifications_active-fill" size={16} /></span>{/if}
  </div>

  {#if task.priority !== 1}
    <span class="t-pri" data-k="priority" data-p={task.priority} aria-hidden="true">
      {#if task.priority === 2}<Icon name="keyboard_double_arrow_up" size={14} />{/if}
      {#if task.priority === 3}<Icon name="priority_high" size={14} />{/if}
      {PRIORITY[task.priority]}
    </span>
  {/if}

  {#if chips.length}
    <div class="t-fields" id={fieldsId} use:fitChips={chips}>
      {#each chips as chip (chip.key)}
        {#if chip.kind === 'state' || chip.kind === 'repeat'}
          <span class="fc fc-state" data-k={chipSegment(chip)} data-chip={chip.kind}><Icon name={chip.icon} size={16} />{chip.label}</span>
        {:else if chip.kind === 'checklist'}
          <span class="fc" data-k="checklist" data-chip="checklist"><Icon name="checklist" size={16} />{chip.label}</span>
        {:else if chip.kind === 'progress'}
          <span class="fc fc-prog" data-k="progress" data-chip="progress"><span class="bar"><b style:clip-path="inset(0 {100 - chip.value}% 0 0 round 2px)"></b></span>{chip.label}</span>
        {:else if chip.kind === 'select'}
          <span
            class="fc fc-sel"
            data-k={chipSegment(chip)}
            data-chip="select"
            style:--dot-l={FLUENT_PRIMARY[chip.color]}
            style:--dot-d={FLUENT_DOT_DARK[chip.color] ?? FLUENT_PRIMARY[chip.color]}>{chip.label}</span
          >
        {:else if chip.kind === 'link'}
          <a
            class="fc fc-link"
            data-k="link"
            data-chip="link"
            href={chip.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open link {chip.host}"
            title="Opens {chip.host}"><Icon name="link" size={16} /></a
          >
        {/if}
      {/each}
      <!-- Stands in for the chips that don't fit (fitChips.ts) -->
      <span class="fc fc-more" hidden><span class="n"></span><span class="vh">{' more'}</span></span>
    </div>
  {/if}

  <EtaPill {task} {now} {level} {variant} {clock} />

  <i class="flag" aria-hidden="true"></i>
</div>

<style>
  .task {
    position: relative;
    display: grid;
    /* The time column widens only for long labels, such as a hold until another day */
    grid-template-columns: var(--task-disc, 36px) minmax(0, 1fr) auto minmax(78px, max-content);
    grid-template-areas:
      'av main pri eta'
      'av fields fields eta';
    column-gap: 12px;
    row-gap: var(--task-row-gap, 6px);
    align-items: center;
    min-height: var(--task-min-h, 78px);
    padding: var(--task-pad, 12px);
    border-radius: var(--shape-lg);
    background-color: var(--sc-c, var(--md-sys-color-surface-container));
    color: var(--md-sys-color-on-surface);
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: pan-y;
    --sl-c: var(--md-sys-color-on-surface);
    transition:
      transform var(--dur-medium2) var(--ease-emphasized),
      box-shadow var(--dur-short4) var(--ease-standard),
      background-color var(--dur-medium2) linear,
      opacity var(--dur-medium2) linear;
  }

  /* The state layer clips by default; the attention ring sits outside the card */
  .task.sl {
    overflow: visible;
  }

  .task.no-fields {
    grid-template-areas: 'av main pri eta';
  }

  /* Search: misses dim, hits get a 2 px primary ring */
  .task.search-miss {
    opacity: 0.3;
  }

  .task.search-hit {
    box-shadow: 0 0 0 2px var(--md-sys-color-primary);
  }

  .task:has(.t-hit:focus-visible) {
    --sl: 10%;
  }

  /* One focus target and hit area for the whole strip */
  .t-hit {
    position: absolute;
    inset: 0;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: inherit;
    background: transparent;
    cursor: pointer;
  }

  .t-hit:focus-visible {
    outline: 2px solid var(--md-sys-color-primary);
    outline-offset: 3px;
  }

  /* Leading sector disc */
  .t-av {
    grid-area: av;
    display: grid;
    place-items: center;
    width: var(--task-disc, 36px);
    height: var(--task-disc, 36px);
    border-radius: 50%;
    background: var(--sc);
    color: var(--sc-on);
    transition: transform var(--dur-medium2) var(--ease-emphasized);
  }

  .task:hover .t-av {
    transform: scale(1.06);
  }

  /* Title row */
  .t-main {
    grid-area: main;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 22px;
  }

  .t-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 500 calc(15px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .t-pin {
    display: contents;
    color: var(--md-sys-color-primary);
  }

  .bell {
    flex: none;
    color: var(--rem-icon);
    transform-origin: 50% 12%;
  }

  .task[data-pulsing] .bell {
    animation: bell 2.2s var(--ease-standard) infinite;
  }

  /* Priority: Low quiet, Normal nothing, High tonal pill, Urgent filled pill */
  .t-pri {
    grid-area: pri;
    justify-self: end;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 9px 0 6px;
    border-radius: var(--shape-full);
    font: 600 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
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

  /* Face fields as soft chips */
  .t-fields {
    grid-area: fields;
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    height: 26px;
    overflow: hidden;
  }

  .fc {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 8px 0 6px;
    border-radius: var(--shape-sm);
    background: var(--sc-cc, var(--md-sys-color-surface-lowest));
    color: var(--sc-ink, var(--md-sys-color-on-surface-variant));
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    text-decoration: none;
  }

  .fc-sel {
    --dot: var(--dot-l);
  }

  :global(:root[data-mode='dark']) .fc-sel {
    --dot: var(--dot-d);
  }

  .fc-sel::before {
    content: '';
    flex: none;
    width: 8px;
    height: 8px;
    margin: 0 1px 0 2px;
    border-radius: 50%;
    background: var(--dot);
  }

  /* The link opens on its own, above the strip's hit area */
  .fc-link {
    position: relative;
    z-index: 1;
    justify-content: center;
    width: 26px;
    padding: 0;
    border-radius: 50%;
  }

  .fc-link:hover {
    background: var(--sc);
    color: var(--sc-on);
  }

  .fc-prog {
    gap: 6px;
    padding-left: 8px;
  }

  .fc-prog .bar {
    width: 22px;
    height: 4px;
    overflow: hidden;
    border-radius: 2px;
    background: color-mix(in srgb, var(--sc-ink) 22%, transparent);
  }

  .fc-prog .bar b {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 2px;
    background: var(--sc);
    clip-path: inset(0 0 0 0 round 2px);
    transition: clip-path var(--dur-medium2) var(--ease-emphasized);
  }

  /* Narrow boards drop the trailing chips first */
  /* A chip that doesn't fit; "+N" stands in for it */
  .fc:global(.is-cut),
  .fc-more[hidden] {
    display: none;
  }

  .vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @container bd (max-width: 400px) {
    .t-fields > .fc:not(.fc-more):nth-child(n + 3) {
      display: none;
    }
  }

  @container bd (max-width: 340px) {
    .t-fields > .fc:not(.fc-more):nth-child(n + 2) {
      display: none;
    }
  }

  /* Landed and holding: neutral containers at full opacity so text keeps AA */
  :global(:root[data-mode]) .task.is-landed {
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

  :global(:root[data-mode]) .task.is-holding {
    --sc-c: var(--md-sys-color-surface-container);
  }

  .task.is-holding .t-av {
    filter: saturate(0.45);
  }

  /* Attention: rings on a pseudo-element; pulses animate opacity/transform only */
  .task::after {
    content: '';
    position: absolute;
    inset: -4px;
    border: 2px solid transparent;
    border-radius: 20px;
    opacity: 0;
    pointer-events: none;
  }

  .task[data-level='1']::after,
  .task[data-level='2']::after {
    border-color: var(--due-ring);
    opacity: 1;
  }

  .task[data-level='2']::after {
    border-width: 2.5px;
  }

  .task[data-level='3'] {
    box-shadow: inset 0 0 0 2px var(--over-ring);
  }

  /* An overdue search hit keeps its red ring inside the search ring */
  .task.search-hit[data-level='3'] {
    box-shadow:
      0 0 0 2px var(--md-sys-color-primary),
      inset 0 0 0 2px var(--over-ring);
  }

  .task[data-level='3']::after {
    inset: -5px;
    border: 3px solid var(--over-ring);
    border-radius: 21px;
    opacity: 1;
  }

  .task[data-pulsing][data-level='1']::after {
    animation: pulse-soft 2.6s var(--ease-standard) infinite;
  }

  .task[data-pulsing][data-level='2']::after {
    animation: pulse-fast 1s ease-in-out infinite;
  }

  .task[data-pulsing][data-level='3']::after {
    animation: pulse-strong 2.8s cubic-bezier(0.3, 0, 0.2, 1) infinite;
  }

  /* Static marker: a corner dot with a solid ring, once acknowledged or under reduced motion */
  .flag {
    position: absolute;
    top: -3px;
    right: -3px;
    display: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--board-bg);
    pointer-events: none;
  }

  .task[data-level='1'] > .flag,
  .task[data-level='2'] > .flag {
    background: var(--due-ring);
  }

  .task[data-level='3'] > .flag {
    background: var(--over-ring);
  }

  .task[data-level]:not([data-pulsing]) > .flag {
    display: block;
  }

  :global(:root[data-motion='reduced']) .task[data-level]::after,
  :global(:root[data-motion='reduced']) .task[data-level] .bell {
    animation: none;
  }

  :global(:root[data-motion='reduced']) .task[data-level] > .flag {
    display: block;
  }

  :global(:root[data-motion='reduced']) .t-av {
    transition-duration: 1ms;
  }

  /* A search dims and undims at once (the last transition, opacity, is left out) */
  :global(:root[data-motion='reduced']) .task {
    transition-property: transform, box-shadow, background-color;
  }

  /* pulse-soft, pulse-fast and pulse-strong are global (app.css): tucked standby headers pulse the same way */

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
</style>
