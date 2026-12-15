<!--
  The board switcher: while the main boards don't all fit side by side, a row
  of chips above them, one per main board in order, each with its name and
  task count. Chips for boards in view are filled; a ring marks a board with
  overdue or due-soon tasks (as a tucked standby header does), pulsing only
  while its board is out of view. A click brings the board in (BoardsArea's
  `go`). When the names don't all fit, every chip shows its board's code
  instead; the fit is read from a hidden copy in names mode, so it never
  depends on the mode it picks.
-->
<script lang="ts">
  import type { Board, Id } from '@slipstream/shared';
  import type { AppState } from '../lib/state.svelte.ts';
  import { ATTENTION_WORDS, boardAttention } from './attention.ts';
  import { revealDelta } from './overflow.ts';
  import { boardTaskCount } from './when.ts';

  interface Props {
    /** The main boards, in position order. */
    boards: Board[];
    /** The boards in view. */
    seen: ReadonlySet<Id>;
    state: AppState;
    now: number;
    reduced: boolean;
    onpick: (index: number) => void;
  }

  let { boards, seen, state: app, now, reduced, onpick }: Props = $props();

  // ---- Names or codes (read from the hidden copy below), and the row's own overflow ----
  let nav = $state<HTMLElement>();
  let copy = $state<HTMLElement>();
  let codes = $state(false);
  let off = $state<'before' | 'after' | 'both' | undefined>();

  const chips = $derived(
    boards.map((board, i) => {
      const view = app.boardView(board.id, now);
      const count = boardTaskCount(view);
      const att = boardAttention(view.active, (task) => app.attentionOf(task, now));
      const inView = seen.has(board.id);
      const code = board.code?.trim() || null;
      // The code a chip shows in codes mode is in its name too, so voice control can say what it sees
      const named = codes && code ? `${board.name} (${code})` : board.name;
      return {
        board,
        code,
        count,
        inView,
        level: att.level,
        pulsing: !inView && att.pulsing && !reduced,
        label: [`${named}, ${count} ${count === 1 ? 'task' : 'tasks'}, ${inView ? 'in view' : 'out of view'}`, ATTENTION_WORDS[att.level]]
          .filter(Boolean)
          .join(', '),
        title: i < 9 ? `${board.name} (Shift+${i + 1})` : board.name,
      };
    })
  );


  /** A side of the row with chips scrolled out of it (even the codes don't fit) fades. */
  function edges() {
    if (!nav) return;
    const max = nav.scrollWidth - nav.clientWidth;
    const b = nav.scrollLeft > 1;
    const a = nav.scrollLeft < max - 1;
    const next = b && a ? 'both' : b ? 'before' : a ? 'after' : undefined;
    if (next !== off) off = next;
  }

  function fit() {
    if (!nav || !copy) return;
    const cs = getComputedStyle(nav);
    const room = nav.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const next = copy.getBoundingClientRect().width > room + 0.5;
    if (next !== codes) codes = next;
    edges();
  }

  $effect(() => {
    if (!nav || !copy) return;
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(nav);
    ro.observe(copy);
    return () => ro.disconnect();
  });

  // When even the codes overflow, the first chip in view stays in the row
  $effect(() => {
    void codes;
    const first = boards.findIndex((b) => seen.has(b.id));
    const chip = nav?.querySelectorAll<HTMLElement>(':scope > .bsw-chip')[first];
    if (!nav || !chip) return;
    const d = revealDelta(chip.getBoundingClientRect(), nav.getBoundingClientRect(), 16);
    if (d) nav.scrollBy({ left: d, behavior: 'instant' });
  });
</script>

<div class="bsw-row">
  <nav bind:this={nav} class="bsw" aria-label="Boards" data-mode={codes ? 'codes' : 'names'} data-off={off} onscroll={edges}>
    {#each chips as c, i (c.board.id)}
      <button
        type="button"
        class="bsw-chip sl"
        data-board-id={c.board.id}
        data-seen={c.inView ? '' : null}
        data-level={c.level > 0 ? c.level : null}
        data-pulsing={c.pulsing ? '' : null}
        aria-label={c.label}
        title={c.title}
        onclick={(e) => {
          // Safari and Firefox on a Mac don't focus a clicked button: j and k go on from the chip's board
          e.currentTarget.focus({ preventScroll: true });
          onpick(i);
        }}
      >
        <span class="bsw-label" class:is-code={codes && c.code} class:is-cut={codes && !c.code}>{codes ? (c.code ?? c.board.name) : c.board.name}</span>
        <span class="bsw-n">{c.count}</span>
        <i class="flag" aria-hidden="true"></i>
      </button>
    {/each}
  </nav>
  <!-- The same chips in names mode, unseen: their width says whether names fit -->
  <div bind:this={copy} class="bsw-copy" aria-hidden="true">
    {#each chips as c (c.board.id)}
      <span class="bsw-chip"><span class="bsw-label">{c.board.name}</span><span class="bsw-n">{c.count}</span></span>
    {/each}
  </div>
</div>

<style>
  .bsw-row {
    /* Twice the block padding, so every chip keeps 6 px clear all round: a focus outline (6 px) never meets a neighbour's ring (3 px) */
    --bsw-gap: 12px;
    grid-row: 1;
    position: relative;
    min-width: 0;
    overflow: clip;
  }

  /* 32 px chips in 6 px of block padding: room for the ring, the flag and the focus ring, which the scroll clips */
  .bsw {
    display: flex;
    align-items: center;
    gap: var(--bsw-gap);
    padding: 6px 16px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
    scroll-padding-inline: 16px;
  }

  .bsw::-webkit-scrollbar {
    display: none;
  }

  .bsw[data-off='after'] {
    mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
  }

  .bsw[data-off='before'] {
    mask-image: linear-gradient(to left, #000 calc(100% - 24px), transparent);
  }

  .bsw[data-off='both'] {
    mask-image: linear-gradient(to right, transparent, #000 24px, #000 calc(100% - 24px), transparent);
  }

  .bsw-copy {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    gap: var(--bsw-gap);
    inline-size: max-content;
    visibility: hidden;
    pointer-events: none;
  }

  /* A chip: outlined while its board is out of view, filled while in view; its width never changes with either */
  .bsw-chip {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--shape-sm);
    background-color: transparent;
    box-shadow: inset 0 0 0 1px var(--md-sys-color-outline);
    color: var(--md-sys-color-on-surface-variant);
    white-space: nowrap;
    --sl-c: var(--md-sys-color-on-surface-variant);
    transition:
      background-color var(--dur-short4) var(--ease-standard),
      box-shadow var(--dur-short4) var(--ease-standard);
  }

  /* The state layer clips by default; the attention ring sits outside the chip */
  .bsw-chip.sl {
    overflow: visible;
  }

  .bsw-chip:focus-visible {
    outline-offset: 4px;
  }

  /* Under a dragged task the row doesn't react: the chips aren't drop targets */
  :global(body.is-dragging) .bsw-chip {
    --sl: 0%;
  }

  .bsw[data-mode='codes'] .bsw-chip {
    padding: 0 10px;
  }

  .bsw-chip[data-seen] {
    background-color: var(--md-sys-color-secondary-container);
    box-shadow: none;
    color: var(--md-sys-color-on-secondary-container);
    --sl-c: var(--md-sys-color-on-secondary-container);
  }

  .bsw-label {
    font: 500 calc(14px * var(--text-scale)) / calc(20px * var(--text-scale)) var(--font-ui);
  }

  .bsw-label.is-code,
  .bsw-label.is-cut {
    font: 600 calc(12px * var(--text-scale)) / calc(16px * var(--text-scale)) var(--font-ui);
    letter-spacing: 0.06em;
  }

  /* A board without a code, in codes mode: its name, cut to about a 6-letter code's width */
  .bsw-label.is-cut {
    max-width: calc(52px * var(--text-scale));
    overflow: hidden;
    letter-spacing: 0;
    text-overflow: ellipsis;
  }

  .bsw-n {
    font: 600 calc(12px * var(--text-scale)) / calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--md-sys-color-on-surface-3);
  }

  .bsw-chip[data-seen] .bsw-n {
    color: color-mix(in srgb, var(--md-sys-color-on-secondary-container) 80%, var(--md-sys-color-secondary-container));
  }

  /* Attention: the tucked headers' ring, concentric with the chip; pulses animate opacity/transform only */
  .bsw-chip::after {
    content: '';
    position: absolute;
    inset: -3px;
    border: 2px solid transparent;
    border-radius: 11px;
    opacity: 0;
    pointer-events: none;
  }

  .bsw-chip[data-level='1']::after,
  .bsw-chip[data-level='2']::after {
    border-color: var(--due-ring);
    opacity: 1;
  }

  /* On an outlined chip the outline takes the ring's colour, so the cue reads as one */
  .bsw-chip:not([data-seen])[data-level='1'],
  .bsw-chip:not([data-seen])[data-level='2'] {
    box-shadow: inset 0 0 0 1px var(--due-ring);
  }

  .bsw-chip[data-level='3'] {
    box-shadow: inset 0 0 0 2px var(--over-ring);
  }

  .bsw-chip[data-level='3']::after {
    border-color: var(--over-ring);
    opacity: 1;
  }

  .bsw-chip[data-pulsing][data-level='1']::after {
    animation: pulse-soft 2.6s var(--ease-standard) infinite;
  }

  .bsw-chip[data-pulsing][data-level='2']::after {
    animation: pulse-fast 1s ease-in-out infinite;
  }

  .bsw-chip[data-pulsing][data-level='3']::after {
    animation: pulse-strong-hd 2.8s cubic-bezier(0.3, 0, 0.2, 1) infinite;
  }

  :global(:root[data-motion='reduced']) .bsw-chip::after {
    animation: none;
  }

  /* Static marker: a corner dot, once acknowledged, while in view, or under reduced motion */
  .flag {
    position: absolute;
    top: -3px;
    right: -3px;
    display: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--page);
    pointer-events: none;
  }

  .bsw-chip[data-level='1'] > .flag,
  .bsw-chip[data-level='2'] > .flag {
    background: var(--due-ring);
  }

  .bsw-chip[data-level='3'] > .flag {
    background: var(--over-ring);
  }

  .bsw-chip[data-level]:not([data-pulsing]) > .flag {
    display: block;
  }
</style>
