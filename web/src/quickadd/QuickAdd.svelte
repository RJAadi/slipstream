<!--
  Quick add: one line for a new task, parsed as it is typed (ETA, timer,
  priority, sector, board), with what the task will get shown as chips under
  it, and a row of templates that prefill it.

  It grows out of the FAB with the task card's container transform
  (explode.ts, the FAB standing in for the strip) over a graduated scrim:
  strongest at the bottom edge and clear from mid-screen, so the upper half of
  the board stays readable. The bar sits 30 % of the way up in every state, over
  the standby split when that is open. Enter adds the task and the bar
  collapses into its new strip; Shift+Enter (or Full form) hands what is parsed
  so far to the full form, the task card in create mode, grown from the bar
  (cancelled, it collapses into the FAB). Esc, the close button or a press on
  the scrim collapse it back into the FAB, and focus goes back to whatever
  opened it. Reduced motion fades it in and out instead.
-->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import type { Id, Task } from '@slipstream/shared';
  import { taskActions } from '../lib/actions.ts';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { reducedMotion } from '../motion/tokens.ts';
  import { clockOpts } from '../board/when.ts';
  import { createBody, createTask, draftTask, errorWords } from '../card/edits.ts';
  import { closeCard, fitSurface, landStrip, openCard, settleCard, stripOnScreen, toBox, type Explosion } from '../card/explode.ts';
  import { openCreateCard } from '../card/open.svelte.ts';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import { trapTab } from '../ui/focus.ts';
  import { CHIP_KIND_WORDS, quickDraft } from './draft.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
    /** The board it was opened from (the focused strip's or board's), if any. */
    boardId?: Id | null;
    /** The FAB: it grows out of it and collapses back into it. Without one it fades. */
    fab?: HTMLElement | null;
    /** Where focus goes back to when it closes; else the FAB. */
    returnFocus?: HTMLElement | null;
    onclosed: () => void;
  }

  let { state: app, time, boardId = null, fab = null, returnFocus = null, onclosed }: Props = $props();

  const uid = $props.id();
  const osReduced = new MediaQuery('prefers-reduced-motion: reduce');
  const reduced = $derived(reducedMotion(app.settings.display.motion, osReduced.current));
  const clock = $derived(clockOpts(app.settings));
  // Undo on the "Added" snackbar takes the new task back
  const actions = untrack(() => taskActions(app, { now: () => time.now }));

  // ---- The line, and the task it makes ----

  let text = $state('');
  let templateId = $state<Id | null>(null);
  const templates = $derived([...app.templates].sort((a, b) => a.position - b.position));
  const template = $derived(templates.find((t) => t.id === templateId) ?? null);
  const quick = $derived(
    quickDraft(text, {
      now: time.now,
      clock,
      boards: app.boards,
      sectors: app.sectors,
      settings: app.settings,
      template,
      boardId,
    })
  );

  function pick(id: Id) {
    templateId = templateId === id ? null : id;
    roving = id;
    input.focus();
  }

  // ---- The template row: one tab stop, and a cue while chips are out of view ----

  let tplRow = $state<HTMLDivElement>();
  /** The chip the arrows last moved to; the chosen template, else the first, when none. */
  let roving = $state<Id | null>(null);
  const tabStop = $derived(
    templates.find((t) => t.id === roving)?.id ?? templates.find((t) => t.id === templateId)?.id ?? templates[0]?.id ?? null
  );
  /** Which ends of the row have chips out of view. */
  let tplOff = $state<'before' | 'after' | 'both' | null>(null);

  function tplKey(e: KeyboardEvent, i: number) {
    const last = templates.length - 1;
    const to =
      e.key === 'ArrowRight' ? Math.min(last, i + 1)
      : e.key === 'ArrowLeft' ? Math.max(0, i - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (to === null) return;
    e.preventDefault();
    roving = templates[to].id;
    tplRow?.querySelectorAll<HTMLButtonElement>('.qa-tpl')[to]?.focus();
  }

  function measureTpls() {
    const row = tplRow;
    if (!row) return;
    const before = row.scrollLeft > 1;
    const after = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
    tplOff = before && after ? 'both' : before ? 'before' : after ? 'after' : null;
  }

  /** Bring the next chip cut by the edge (or the one before) fully into view. */
  function stepTpls(dir: -1 | 1) {
    const row = tplRow;
    if (!row) return;
    const view = row.getBoundingClientRect();
    const edge = 40; // the fade and the button over it
    const chips = Array.from(row.querySelectorAll<HTMLElement>('.qa-tpl'), (el) => el.getBoundingClientRect());
    const next = dir > 0 ? chips.find((c) => c.right > view.right - edge) : [...chips].reverse().find((c) => c.left < view.left + edge);
    if (!next) return;
    const by = dir > 0 ? next.right - (view.right - edge) : next.left - (view.left + edge);
    row.scrollBy({ left: by, behavior: reduced ? 'auto' : 'smooth' });
  }

  function watchRow(node: HTMLElement) {
    const ro = new ResizeObserver(measureTpls);
    ro.observe(node);
    for (const chip of Array.from(node.children)) ro.observe(chip);
    node.addEventListener('scroll', measureTpls, { passive: true });
    measureTpls();
    return {
      destroy() {
        ro.disconnect();
        node.removeEventListener('scroll', measureTpls);
      },
    };
  }

  // ---- Open and close ----

  let overlay: HTMLDivElement;
  let scrim: HTMLDivElement;
  let surface: HTMLDivElement;
  let ghosts: HTMLDivElement;
  let box: HTMLDivElement;
  let input: HTMLInputElement;

  let pending = $state(true);
  let saving = $state(false);
  let closing = false;
  let ex: Explosion | null = null;
  /** False once unmounted: a late open callback then does nothing. */
  let alive = true;

  /** The FAB, when it is there to grow out of (it rides the standby row, so it is measured each time). */
  const fabOnScreen = () => (stripOnScreen(fab) ? fab : null);

  function begin() {
    if (closing) return;
    pending = false;
    ex = openCard(fabOnScreen(), box, { overlay, scrim, surface, ghosts }, { reduced });
    const opened = ex;
    opened.opened.then(() => {
      if (alive && !closing && ex === opened) settleCard(opened);
    });
    // Once shown (it is laid out hidden until now), so what is typed straight away lands in it
    void tick().then(() => alive && !closing && input.focus({ preventScroll: true }));
  }

  /** Where focus goes back to: what opened it, or the FAB. */
  function focusBack(): HTMLElement | null {
    if (returnFocus?.isConnected && returnFocus !== document.body) return returnFocus;
    return fab?.isConnected ? fab : null;
  }

  /**
   * Collapse into `to` (the FAB, or a new task's strip), or fade with `fade` or
   * when it isn't on screen; then hand focus back unless something else has it.
   */
  async function runClose(to: HTMLElement | null, opts: { fade?: boolean; refocus?: boolean } = {}) {
    if (closing) return;
    closing = true;
    const active = document.activeElement;
    if (active instanceof HTMLElement && overlay.contains(active)) active.blur();
    if (ex) await closeCard(ex, to, { fade: opts.fade });
    if (to && to !== fab) landStrip(to);
    if (fab) landStrip(fab);
    const back = opts.refocus === false ? null : focusBack();
    onclosed();
    await tick();
    back?.focus({ preventScroll: true });
  }

  const close = () => void runClose(fab);

  /** Where a new task went: its strip, else its board's tucked header (a standby board), when on screen. */
  function landingOf(task: Task): HTMLElement | null {
    const strip = Array.from(document.querySelectorAll<HTMLElement>('.task[data-id]')).find(
      (el) => el.dataset.id === task.id && !el.closest('.qa, .xo, .drag-layer')
    );
    strip?.scrollIntoView?.({ block: 'nearest' });
    if (stripOnScreen(strip ?? null)) return strip!;
    const tucked = Array.from(document.querySelectorAll<HTMLElement>('.sb-tucked[data-board-id]')).find(
      (el) => el.dataset.boardId === task.boardId
    );
    return stripOnScreen(tucked ?? null) ? tucked! : null;
  }

  async function submit() {
    if (closing || saving) return;
    const q = quick;
    // Nothing typed and no template: Enter just closes
    if (!text.trim() && !template) return close();
    if (!q.title) {
      app.toast('Give the task a title first');
      return;
    }
    if (!q.draft.boardId) {
      app.toast('Add a board first');
      return;
    }
    const { alarms, ...draft } = q.draft;
    saving = true;
    let created: Task;
    try {
      created = await createTask(app, createBody(draftTask({ ...draft, boardId: q.draft.boardId }, time.now)), alarms, actions);
    } catch (e) {
      // The text stays, to try again
      saving = false;
      app.toast(errorWords(e, 'Couldn’t add the task'));
      input.focus({ preventScroll: true });
      return;
    }
    // Into the new strip once its board shows it
    await tick();
    void runClose(landingOf(created));
  }

  /** The full form (the task card in create mode) with what is parsed so far, grown out of this bar. */
  function fullForm() {
    if (closing || saving) return;
    const { alarms, ...draft } = quick.draft;
    const origin = { rect: toBox(box.getBoundingClientRect()), radius: '28px' };
    // The FAB is back under the card, which collapses into it if cancelled (this bar is gone by then), and
    // focus goes back first so the card returns it there when it closes
    if (fab) landStrip(fab);
    focusBack()?.focus({ preventScroll: true });
    openCreateCard({ ...draft, boardId: draft.boardId ?? undefined, alarms }, origin, fab);
    void runClose(null, { fade: true, refocus: false });
  }

  onMount(() => {
    void tick().then(() => alive && begin());
    const ro = new ResizeObserver(() => ex?.settled && fitSurface(ex));
    ro.observe(box);
    const onResize = () => ex?.settled && fitSurface(ex);
    window.addEventListener('resize', onResize);
    return () => {
      alive = false;
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  });

  // ---- Keys ----

  // Template chips other than the row's tab stop are left out: the arrows reach them
  const CONTROLS = 'button:not([disabled]):not([tabindex="-1"]), input:not([disabled])';

  function onKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Enter' && e.target === input) {
      e.preventDefault();
      if (e.shiftKey) fullForm();
      else void submit();
    } else {
      trapTab(e, box, CONTROLS);
    }
  }
</script>

<div bind:this={overlay} class="qa" class:is-pending={pending}>
  <div bind:this={scrim} class="qa-scrim" role="presentation" onclick={close}></div>
  <div class="qa-morph"><div bind:this={surface} class="qa-surface"></div></div>

  <div
    bind:this={box}
    class="qa-box"
    role="dialog"
    aria-modal="true"
    aria-label="New task"
    aria-busy={saving}
    tabindex="-1"
    onkeydown={onKey}
  >
    <div class="qa-line">
      <div class="qa-field" data-k="qa-field">
        <label for="{uid}-in">New task</label>
        <span class="qa-syntax" aria-hidden="true">
          <code>@fri 15:30</code> ETA · <code>+45m</code> timer · <code>!</code> <code>!!</code> priority · <code>#sector</code> · <code>&gt;board</code>
        </span>
        <input
          bind:this={input}
          bind:value={text}
          id="{uid}-in"
          autocomplete="off"
          spellcheck="false"
          placeholder="Title @15:30 or +45m"
          aria-describedby="{uid}-chips"
        />
      </div>
      <div class="qa-acts" data-chrome>
        <Button variant="text" onclick={fullForm}>Full form</Button>
        <IconButton size="sm" icon="close" ariaLabel="Close quick add" title="Close · Esc" onclick={close} />
      </div>
    </div>

    <ul class="qa-chips" id="{uid}-chips" aria-label="The new task" data-k="qa-chips">
      {#each quick.chips as chip (chip.kind)}
        <li class="qa-chip" data-kind={chip.kind} data-from={chip.from} data-p={chip.priority} data-sc={chip.colorSet}>
          <Icon name={chip.icon} size={18} />
          <span class="vh">{CHIP_KIND_WORDS[chip.kind]}:</span>
          <span class="qa-chip-label">{chip.label}</span>
        </li>
      {/each}
    </ul>

    <div class="qa-foot" data-k="qa-foot">
      {#if templates.length}
        <div class="qa-tpl-row" data-off={tplOff}>
          <span class="qa-cap" id="{uid}-tpl">Templates</span>
          <div class="qa-tpl-view">
            <div bind:this={tplRow} class="qa-tpls" role="group" aria-labelledby="{uid}-tpl" use:watchRow>
              {#each templates as t, i (t.id)}
                <button
                  type="button"
                  class="qa-tpl sl"
                  aria-pressed={t.id === templateId}
                  tabindex={t.id === tabStop ? 0 : -1}
                  onclick={() => pick(t.id)}
                  onkeydown={(e) => tplKey(e, i)}
                >
                  <Icon name={t.id === templateId ? 'check' : 'bookmark_add'} size={18} />{t.name}
                </button>
              {/each}
            </div>
            {#if tplOff === 'before' || tplOff === 'both'}
              <button type="button" class="qa-tpl-step sl before" aria-label="Earlier templates" title="Earlier templates" onclick={() => stepTpls(-1)}>
                <Icon name="keyboard_arrow_left" size={20} />
              </button>
            {/if}
            {#if tplOff === 'after' || tplOff === 'both'}
              <button type="button" class="qa-tpl-step sl after" aria-label="More templates" title="More templates" onclick={() => stepTpls(1)}>
                <Icon name="keyboard_arrow_right" size={20} />
              </button>
            {/if}
          </div>
        </div>
      {/if}
      <span class="qa-keys" aria-hidden="true"><kbd>Enter</kbd> adds · <kbd>Shift</kbd> <kbd>Enter</kbd> full form</span>
    </div>
  </div>

  <div bind:this={ghosts} class="qa-ghosts"></div>
</div>

<style>
  .qa {
    position: fixed;
    inset: 0;
    z-index: 60;
  }

  .qa.is-pending {
    visibility: hidden;
  }

  /*
   * The graduated scrim: the theme's scrim at 1.5 times its strength (60 % in light) at the bottom edge,
   * clear from mid-screen up. Browsers without relative colours get the plain scrim colour. That has to be
   * an @supports and not a second declaration: one with var() in it always parses, so where relative
   * colours aren't known it would only fail once computed, leaving no background at all.
   */
  .qa-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(to top, var(--md-sys-color-scrim), transparent 50%);
  }

  @supports (color: rgb(from red r g b / alpha)) {
    .qa-scrim {
      background: linear-gradient(to top, rgb(from var(--md-sys-color-scrim) r g b / calc(alpha * 1.5)), transparent 50%);
    }
  }

  .qa-morph {
    position: absolute;
    inset: 0;
    filter: var(--drop-4);
    pointer-events: none;
  }

  .qa-surface {
    position: absolute;
    inset: 0;
    background: var(--card-bg);
  }

  .qa-ghosts {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  /*
   * Its bottom edge 30 % of the way up whatever the standby row is doing: with the split open it floats
   * over the split, so the upper half of the screen stays clear above it.
   */
  .qa-box {
    position: absolute;
    inset-inline: 0;
    bottom: 30vh;
    width: min(720px, calc(100vw - 32px));
    margin-inline: auto;
    padding: 12px 12px 14px 14px;
    border-radius: var(--shape-xl);
    color: var(--md-sys-color-on-surface);
    outline: 0;
  }

  .qa-line {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .qa-field {
    position: relative;
    flex: 1;
    min-width: 0;
  }

  .qa-field input {
    display: block;
    width: 100%;
    height: 64px;
    padding: 26px 16px 10px;
    border: 0;
    border-radius: var(--shape-lg);
    background: var(--md-sys-color-surface-container);
    outline: 0;
    font: 500 calc(22px * var(--text-scale))/calc(28px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .qa-field input::placeholder {
    color: var(--md-sys-color-on-surface-3);
  }

  .qa-field input:focus {
    box-shadow: inset 0 -2px 0 var(--md-sys-color-primary);
  }

  .qa-field label {
    position: absolute;
    top: 8px;
    left: 16px;
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-primary);
    pointer-events: none;
  }

  /* The caps and what each one sets, in the hint ink (the reference's "! to !!! priority · #sector") */
  .qa-syntax {
    position: absolute;
    top: 8px;
    right: 12px;
    white-space: nowrap;
    font: 400 calc(11px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
    pointer-events: none;
  }

  code,
  kbd {
    padding: 0 5px;
    border-radius: var(--shape-xs);
    font: 600 calc(11px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
  }

  .qa-syntax code {
    background: var(--md-sys-color-surface-lowest);
  }

  .qa-acts {
    display: flex;
    align-items: center;
    flex: none;
  }

  .qa-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-height: 32px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
  }

  /* What the task gets: tonal chips; the board it goes on when nothing chose it is outlined */
  .qa-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px 0 8px;
    border-radius: var(--shape-sm);
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .qa-chip[data-from='default'] {
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline-variant);
    color: var(--md-sys-color-on-surface-variant);
  }

  .qa-chip[data-kind='priority'][data-p='0'] {
    background: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface-variant);
  }

  .qa-chip[data-kind='priority'][data-p='2'] {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
  }

  .qa-chip[data-kind='priority'][data-p='3'] {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .qa-chip[data-kind='sector'] {
    background: var(--sc-c);
    color: var(--sc-ink);
  }

  .qa-chip[data-kind='sector'] :global(.i) {
    color: var(--sc);
  }

  /* The templates take the full width; the keys sit under them, on the right */
  .qa-foot {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
  }

  .qa-keys {
    align-self: flex-end;
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
    white-space: nowrap;
  }

  .qa-tpl-row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }

  .qa-tpl-view {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
  }

  /* Chips out of view fade at that edge, under a button that brings the next one in */
  .qa-tpl-row[data-off='after'] .qa-tpls {
    mask-image: linear-gradient(to right, #000 calc(100% - 40px), transparent);
  }

  .qa-tpl-row[data-off='before'] .qa-tpls {
    mask-image: linear-gradient(to left, #000 calc(100% - 40px), transparent);
  }

  .qa-tpl-row[data-off='both'] .qa-tpls {
    mask-image: linear-gradient(to right, transparent, #000 40px, #000 calc(100% - 40px), transparent);
  }

  .qa-tpl-step {
    position: absolute;
    top: 0;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--shape-full, 50%);
    background-color: var(--md-sys-color-surface-high);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline-variant);
    color: var(--md-sys-color-on-surface-variant);
    --sl-c: var(--md-sys-color-on-surface-variant);
  }

  .qa-tpl-step.before {
    left: 0;
  }

  .qa-tpl-step.after {
    right: 0;
  }

  .qa-keys kbd {
    background: var(--md-sys-color-surface-container);
  }

  .qa-tpls {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .qa-cap {
    flex: none;
    margin-right: 4px;
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  /* Templates as filter chips: outlined, tonal once chosen */
  .qa-tpl {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px 0 8px;
    border: 0;
    border-radius: var(--shape-sm);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline-variant);
    background-color: transparent;
    color: var(--md-sys-color-on-surface-variant);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    white-space: nowrap;
  }

  .qa-tpl :global(.i) {
    color: var(--md-sys-color-primary);
  }

  .qa-tpl[aria-pressed='true'] {
    box-shadow: none;
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
    --sl-c: var(--md-sys-color-on-secondary-container);
  }

  .qa-tpl[aria-pressed='true'] :global(.i) {
    color: inherit;
  }

  .vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @media (max-width: 720px) {
    .qa-syntax,
    .qa-keys {
      display: none;
    }
  }
</style>
