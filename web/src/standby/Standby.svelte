<!--
  Standby: boards kept out of the way until they're needed. Tucked, each is a
  slim header in a row along the bottom ("Standby · N boards", then the
  headers, then + for a new standby board). A click opens a board as a full
  board in a split below the main boards, which shrink upward; several can be
  open, and the headers still tucked stack in a rail beside them, with Tuck
  all. The split's height follows the splitter above it; the page grid eases
  the row as boards open and tuck. Headers move to their new places (FLIP)
  meanwhile, and an opened board's body rises in. Which boards are open and
  the split's height are kept in local prefs.
-->
<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { Board as BoardData, Id } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { api } from '../lib/api.ts';
  import { errorWords } from '../card/edits.ts';
  import { easing } from '../motion/tokens.ts';
  import Board from '../board/Board.svelte';
  import { clockOpts } from '../board/when.ts';
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import Icon from '../ui/Icon.svelte';
  import TuckedHeader from './TuckedHeader.svelte';
  import { MAX_SPLIT, MIN_SPLIT, standby } from './standby.svelte.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
    reduced: boolean;
  }

  let { state: app, time, reduced }: Props = $props();

  /** Headers move to their new places in step with the split growing or shrinking. */
  const MOVE_MS = 450;
  const RISE_MS = 320;
  const RISE_DELAY_MS = 110;
  const FILL_MS = 260;
  const SPLIT_STEP = 0.05;

  const clock = $derived(clockOpts(app.settings));
  const byPosition = (a: BoardData, b: BoardData) => a.position - b.position;
  const boards = $derived(app.boards.filter((b) => b.placement === 'standby').sort(byPosition));
  const openBoards = $derived(
    standby.open.map((id) => boards.find((b) => b.id === id)).filter((b): b is BoardData => !!b)
  );
  const tucked = $derived(boards.filter((b) => !standby.isOpen(b.id)));
  const hasOpen = $derived(openBoards.length > 0);

  // Boards that were deleted or put on main are no longer open
  $effect(() => {
    const ids = new Set(boards.map((b) => b.id));
    untrack(() => standby.keepOnly(ids));
  });

  // ---- The split's height ----

  let section = $state<HTMLElement>();
  let resizing = $state(false);

  const height = $derived(
    !hasOpen
      ? 'var(--sb-tucked)'
      : standby.ratio === null
        ? 'var(--sb-open)'
        : `calc((100vh - var(--top-h) - var(--banner-h)) * ${standby.ratio})`
  );

  /** False until the row first has its height: the page grid laid out with the tucked row before that. */
  let placed = false;

  // The page grid sizes this row, and eases it except while the splitter is dragged
  $effect(() => {
    const grid = section?.parentElement;
    if (!grid) return;
    grid.style.setProperty('--sb-row', height);
    grid.classList.toggle('sb-resizing', resizing);
    if (!placed) {
      // On load the row starts at its height (a standby board left open): no easing up from the tucked row.
      // The transition stays off while that height is applied and through the first frame drawn with it
      // (the FAB, which rides the row, included).
      placed = true;
      grid.classList.add('sb-resizing');
      void getComputedStyle(grid).gridTemplateRows;
      requestAnimationFrame(() => requestAnimationFrame(() => grid.classList.toggle('sb-resizing', resizing)));
    }
    return () => {
      grid.style.removeProperty('--sb-row');
      grid.classList.remove('sb-resizing');
    };
  });

  /** The window under the top bar (and the exposed banner, while it shows): what the split shares out. */
  function areaHeight(): number {
    const style = getComputedStyle(section ?? document.documentElement);
    const topBar = parseFloat(style.getPropertyValue('--top-h')) || 64;
    const banner = parseFloat(style.getPropertyValue('--banner-h')) || 0;
    return window.innerHeight - topBar - banner;
  }

  function onSplitDown(e: PointerEvent) {
    if (e.button !== 0 || !section) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    // Keep the grab point under the pointer
    const grab = e.clientY - section.getBoundingClientRect().top;
    resizing = true;
    const move = (ev: PointerEvent) => standby.resize((window.innerHeight - (ev.clientY - grab)) / areaHeight(), false);
    const up = () => {
      resizing = false;
      if (standby.ratio !== null) standby.resize(standby.ratio);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  function onSplitKey(e: KeyboardEvent) {
    const now = standby.ratio ?? defaultRatio();
    const to =
      e.key === 'ArrowUp' ? now + SPLIT_STEP : e.key === 'ArrowDown' ? now - SPLIT_STEP : e.key === 'Home' ? MAX_SPLIT : e.key === 'End' ? MIN_SPLIT : null;
    if (to === null) return;
    e.preventDefault();
    standby.resize(to);
  }

  /** The default split (`--sb-open`) as a share of the window under the top bar and banner. */
  function defaultRatio(): number {
    return Math.min(480, Math.max(340, window.innerHeight * 0.46)) / areaHeight();
  }

  const splitPercent = $derived(Math.round((standby.ratio ?? defaultRatio()) * 100));

  // ---- Opening and tucking, with headers moving to their new places ----

  let row = $state<HTMLElement>();
  const openKey = $derived(openBoards.map((b) => b.id).join(' '));
  let before: Map<Id, DOMRect> | null = null;
  let shownOpen = new Set<Id>();

  /** Each standby board's header box: the tucked header, or an open board's own header. */
  function headRects(): Map<Id, DOMRect> {
    const rects = new Map<Id, DOMRect>();
    const els = row ? Array.from(row.querySelectorAll<HTMLElement>('.sb-tucked[data-board-id], .board[data-board-id]')) : [];
    for (const el of els) {
      const head = el.matches('.board') ? el.querySelector('.board-head') : el;
      if (head) rects.set(el.dataset.boardId!, head.getBoundingClientRect());
    }
    return rects;
  }

  // Before the change reaches the page: where every header is now
  $effect.pre(() => {
    void openKey;
    untrack(() => {
      before = row ? headRects() : null;
    });
  });

  // After it: each header moves from there; a board just opened rises in
  $effect(() => {
    void openKey;
    untrack(() => {
      const first = before;
      const wasOpen = shownOpen;
      before = null;
      shownOpen = new Set(openBoards.map((b) => b.id));
      if (!first || !row || reduced) return;
      for (const el of Array.from(row.querySelectorAll<HTMLElement>('.sb-tucked[data-board-id], .board[data-board-id]'))) {
        const id = el.dataset.boardId!;
        const isBoard = el.matches('.board');
        const head = isBoard ? el.querySelector<HTMLElement>('.board-head') : el;
        const from = first.get(id);
        if (head && from) {
          const to = head.getBoundingClientRect();
          const dx = from.left - to.left;
          const dy = from.top - to.top;
          if (Math.abs(dx) + Math.abs(dy) > 1) {
            head.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
              duration: MOVE_MS,
              easing: easing.emphasized,
            });
          }
        }
        if (isBoard && !wasOpen.has(id)) {
          el.querySelector('.board-scroll')?.animate(
            [
              { opacity: 0, transform: 'translateY(18px)' },
              { opacity: 1, transform: 'none' },
            ],
            { duration: RISE_MS, delay: RISE_DELAY_MS, easing: easing.emphasizedDecelerate, fill: 'backwards' }
          );
          el.animate([{ backgroundColor: 'transparent' }, { backgroundColor: getComputedStyle(el).backgroundColor }], {
            duration: FILL_MS,
            easing: 'linear',
          });
        }
      }
    });
  });

  /** Whether keyboard focus is on (or in) this standby board, so it follows the board as it opens or tucks. */
  const focusIn = (id: Id) => !!document.activeElement?.closest?.(`[data-board-id="${CSS.escape(id)}"]`);

  async function openBoard(id: Id) {
    const follow = focusIn(id);
    standby.set(id, true);
    if (!follow) return;
    await tick();
    row?.querySelector<HTMLElement>(`.board[data-board-id="${CSS.escape(id)}"] .chev-btn`)?.focus({ preventScroll: true });
  }

  async function tuck(id: Id) {
    const follow = focusIn(id);
    standby.set(id, false);
    if (!follow) return;
    await tick();
    row?.querySelector<HTMLElement>(`.sb-tucked[data-board-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }

  async function tuckAll() {
    const first = openBoards[0]?.id;
    standby.tuckAll();
    await tick();
    if (first) row?.querySelector<HTMLElement>(`.sb-tucked[data-board-id="${CSS.escape(first)}"]`)?.focus({ preventScroll: true });
  }

  // ---- A new standby board ----

  let naming = $state(false);
  let newName = $state('');
  let saving = $state(false);

  function askName() {
    newName = '';
    naming = true;
  }

  async function create(e: SubmitEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || saving) return;
    saving = true;
    try {
      const position = Math.max(-1, ...app.boards.map((b) => b.position)) + 1;
      const board = await api.boards.create({ name, placement: 'standby', position });
      app.apply({ type: 'upsert', entity: 'board', data: board });
      naming = false;
      app.toast(['Added ', { strong: name }, ' to standby']);
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t add the board'));
    } finally {
      saving = false;
    }
  }
</script>

<section
  bind:this={section}
  class="standby"
  class:has-open={hasOpen}
  class:is-resizing={resizing}
  data-density={app.settings.display.density}
  data-motion={reduced ? 'reduced' : 'full'}
  aria-label="Standby"
>
  {#if hasOpen}
    <!-- A focusable separator is the ARIA window splitter: a widget, moved by pointer or arrow keys -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="splitter"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the standby boards"
      aria-valuemin={MIN_SPLIT * 100}
      aria-valuemax={MAX_SPLIT * 100}
      aria-valuenow={splitPercent}
      tabindex="0"
      onpointerdown={onSplitDown}
      onkeydown={onSplitKey}
      ondblclick={() => standby.resize(null)}
    >
      <span class="grip"></span>
    </div>
  {/if}

  <div class="sb-row" bind:this={row}>
    {#if hasOpen}
      <div class="sb-open">
        {#each openBoards as board (board.id)}
          <Board {board} state={app} now={time.now} {clock} {reduced} ontuck={() => tuck(board.id)} />
        {/each}
      </div>
    {/if}

    <div class="sb-rail">
      <div class="sb-label">
        <span>
          <span class="t">Standby</span>
          {#if !hasOpen}<span class="s">{boards.length} {boards.length === 1 ? 'board' : 'boards'}</span>{/if}
        </span>
        {#if hasOpen}
          <button type="button" class="icon-btn sb-tuck" aria-label="Tuck all standby boards away" title="Tuck all" onclick={tuckAll}>
            <Icon name="keyboard_arrow_down" size={24} />
          </button>
        {/if}
      </div>

      {#each tucked as board (board.id)}
        <TuckedHeader {board} state={app} now={time.now} {clock} {reduced} onopen={() => openBoard(board.id)} />
      {/each}

      <button type="button" class="sb-add sl" aria-label="New standby board" title="New standby board" onclick={askName}>
        <Icon name="add" size={24} />
      </button>
    </div>
  </div>
</section>

{#if naming}
  <Dialog labelledby="sb-new-title" width={360} {reduced} onclose={() => (naming = false)}>
    <form onsubmit={create}>
      <h2 id="sb-new-title">New standby board</h2>
      <label class="field">
        <span class="field-label">Name</span>
        <input bind:value={newName} data-autofocus maxlength="60" autocomplete="off" required />
      </label>
      <div class="actions">
        <Button variant="text" onclick={() => (naming = false)}>Cancel</Button>
        <Button variant="filled" type="submit" disabled={!newName.trim() || saving}>Add</Button>
      </div>
    </form>
  </Dialog>
{/if}

<style>
  /* Its height is its row in the page grid (app.css) */
  .standby {
    position: relative;
    min-width: 0;
    min-height: 0;
    padding: 6px 16px 14px;
  }

  /* The splitter sits in the gap above the split; its grip shows on hover and focus */
  .splitter {
    position: absolute;
    top: -12px;
    right: 16px;
    left: 16px;
    z-index: 2;
    display: grid;
    place-items: center;
    height: 18px;
    cursor: row-resize;
    touch-action: none;
  }

  .splitter:focus-visible {
    outline: 0;
  }

  .grip {
    width: 32px;
    height: 4px;
    border-radius: 2px;
    background: var(--md-sys-color-on-surface-variant);
    opacity: 0;
    transition: opacity var(--dur-short4) linear;
  }

  .splitter:hover .grip,
  .is-resizing .grip {
    opacity: 0.4;
  }

  .splitter:focus-visible .grip {
    opacity: 1;
    outline: 2px solid var(--md-sys-color-primary);
    outline-offset: 2px;
  }

  .sb-row {
    display: flex;
    gap: 16px;
    height: 100%;
    min-width: 0;
  }

  .sb-open {
    display: flex;
    flex: 1 1 auto;
    gap: 16px;
    min-width: 0;
  }

  .sb-open > :global(.board) {
    flex: 1 1 0;
  }

  .sb-rail {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 12px;
    min-width: 0;
    /* Room for the headers' rings, which sit outside them */
    margin: -8px -4px;
    padding: 8px 4px;
    overflow-x: auto;
  }

  .has-open .sb-rail {
    flex: 0 0 272px;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    margin: 0;
    padding: 8px;
    overflow: hidden auto;
    border-radius: var(--shape-xl);
    background: var(--sb-rail-bg);
  }

  .sb-label {
    display: flex;
    flex: none;
    flex-direction: column;
    padding: 0 6px;
  }

  .sb-label > span {
    display: flex;
    flex-direction: column;
  }

  .sb-label .t {
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .sb-label .s {
    font: 400 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-on-surface-3);
  }

  .has-open .sb-label {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    min-height: 40px;
    padding: 0 0 0 12px;
  }

  .icon-btn {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--md-sys-color-on-surface-variant);
  }

  .icon-btn::before {
    content: '';
    position: absolute;
    inset: 2px;
    border-radius: 50%;
    background: var(--md-sys-color-on-surface);
    opacity: 0;
    transition: opacity var(--dur-short2) linear;
  }

  .icon-btn:hover::before {
    opacity: 0.08;
  }

  .icon-btn:active::before,
  .icon-btn:focus-visible::before {
    opacity: 0.1;
  }

  .icon-btn :global(.i) {
    position: relative;
  }

  /* The only dashed outline: the add tile */
  .sb-add {
    display: grid;
    flex: none;
    place-items: center;
    width: 60px;
    height: 60px;
    border: 1.5px dashed var(--md-sys-color-outline);
    border-radius: var(--shape-xl);
    background-color: transparent;
    color: var(--md-sys-color-on-surface-3);
  }

  .has-open .sb-add {
    width: 100%;
    height: 48px;
  }

  /* New standby board */
  h2 {
    margin: 0 0 16px;
    font: 400 calc(24px * var(--text-scale))/calc(32px * var(--text-scale)) var(--font-ui);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    height: 56px;
    padding: 8px 16px 6px;
    border-radius: var(--shape-xs) var(--shape-xs) 0 0;
    background: var(--md-sys-color-surface-container);
    box-shadow: inset 0 -1px 0 var(--md-sys-color-on-surface-variant);
  }

  .field:focus-within {
    box-shadow: inset 0 -2px 0 var(--md-sys-color-primary);
  }

  .field-label {
    font: 500 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-primary);
  }

  .field input {
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    font: 400 calc(16px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 24px;
  }
</style>
