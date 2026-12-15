/**
 * The explode: a task strip opening into its card, and collapsing back.
 *
 * The choreography is fixed:
 * - the strip lifts for 110 ms;
 * - one shell morphs its clip-path from the strip's rect and radius to the
 *   card's rect at 28 px over 400 ms emphasized, its fill crossfading from the
 *   task colour to the card colour by 45 %;
 * - every element with a counterpart on the strip (`data-k` keys) travels from
 *   its strip spot to its tile with a clip-path reveal, staggered 16 ms, while a
 *   ghost of the strip segment rides along and fades out by 30 % and the tile's
 *   content fades in between 30 % and 60 %;
 * - tiles with no counterpart wait until the shell covers them (110 ms at the
 *   earliest, then +14 ms each) and rise 10 px over 240 ms decelerate; the head
 *   and footer fade in over 200 ms (160 ms at the earliest);
 * - closing cancels the fade-ins to a 110 ms fade-out and reverses the rest;
 * - closing a card that scrolls, only what shows at rest flies: a tile wholly
 *   under the scrolled head's band or the footer's (or scrolled out of view)
 *   is hidden at once while the band still covers it, and a tile partly under
 *   one flies with that part clipped off until the band has faded;
 * - reduced motion replaces all of it with a 150 ms fade.
 *
 * The pure planning helpers are exported for tests; `openCard` and `closeCard`
 * run the animations on the card's DOM.
 */

export const EXPLODE_MS = 400;
export const LIFT_MS = 110;
export const REDUCED_MS = 150;
/** Closing, the head, the footer and the tiles without a strip counterpart fade out over this. */
export const CLOSE_FADE_MS = 110;

const EMPH = 'cubic-bezier(0.2, 0, 0, 1)';
/** EMPH's time (x) and progress (y) at its curve parameter u, for the planning helpers. */
const emphX = (u: number) => 3 * (1 - u) * (1 - u) * u * 0.2 + u * u * u;
const emphY = (u: number) => 3 * (1 - u) * u * u + u * u * u;
const DECEL = 'cubic-bezier(0.05, 0.7, 0.1, 1)';
const FADE_OUT = 'cubic-bezier(0.3, 0, 1, 1)';
const CARD_RADIUS = '28px';
const SEGMENT_STAGGER_MS = 16;
const TILE_STAGGER_MS = 14;
/** How long to wait past the planned end before assuming the animations will never report back. */
const FALLBACK_SLACK_MS = 200;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface SegmentSource {
  rect: Box;
  radius: string;
}

export interface SegmentTarget {
  k: string;
  rect: Box;
  radius: string;
}

export interface TravelPlan {
  k: string;
  from: Box;
  to: Box;
  /** Translation that puts the tile on its strip spot (the start of its move). */
  dx: number;
  dy: number;
  /** Clip that shows only the strip segment's size of the tile, then all of it. */
  clipFrom: string;
  clipTo: string;
  delay: number;
}

export interface FadePlan {
  k: string;
  delay: number;
}

export interface ExplodePlan {
  shell: { from: string; to: string };
  travel: TravelPlan[];
  fades: FadePlan[];
}

export function toBox(r: DOMRect | Box): Box {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
}

/** A viewport-sized clip-path that shows only `r`. */
export function insetClip(r: Box, vw: number, vh: number, radius: string): string {
  return `inset(${r.top}px ${vw - r.right}px ${vh - r.bottom}px ${r.left}px round ${radius})`;
}

/**
 * When the shell (strip rect S → card rect C, emphasized easing) first covers box B, in ms.
 * `pad` widens B at the bottom so a tile is covered a little before its edge is reached.
 */
export function coverTime(S: Box, C: Box, B: Box, pad = 0, duration = EXPLODE_MS): number {
  function need(s0: number, c0: number, b0: number, low: boolean): number {
    if (low ? s0 <= b0 : s0 >= b0) return 0;
    const span = c0 - s0;
    return span ? Math.min(1, (b0 - s0) / span) : 1;
  }
  const p = Math.max(
    need(S.top, C.top, B.top, true),
    need(S.left, C.left, B.left, true),
    need(S.bottom, C.bottom, B.bottom + pad, false),
    need(S.right, C.right, B.right, false)
  );
  // Walk EMPH until its progress reaches p
  for (let u = 0; u <= 1; u += 0.002) {
    const x = emphX(u);
    const y = emphY(u);
    if (y >= p) return x * duration;
  }
  return duration;
}

/** EMPH's progress a fraction `x` of the way through its time. */
export function emphasizedAt(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const u = (lo + hi) / 2;
    if (emphX(u) < x) lo = u;
    else hi = u;
  }
  return emphY((lo + hi) / 2);
}

/**
 * Where a tile's move stands once the close's first CLOSE_FADE_MS are over:
 * played backwards, the forward move's progress at that point (about 0.97).
 */
const CLOSE_FADE_PROGRESS = emphasizedAt(1 - CLOSE_FADE_MS / EXPLODE_MS);

/** How far in from a tile's top and bottom edges the part that shows begins and ends. */
export interface Shown {
  top: number;
  bottom: number;
}

/** Sub-pixel slack for edges that meet (a stuck band and the scrollport, a sliver of a tile). */
const EDGE_SLACK = 0.5;

/**
 * The part of a tile that shows in a card at rest: inside the card's scrollport
 * `view` and not under an opaque band (the scrolled head, the footer). The bands
 * sit at the scrollport's edges, so each trims the shown part from its own side.
 * Null when none of the tile shows.
 */
export function shownPart(tile: Box, view: Pick<Box, 'top' | 'bottom'>, bands: readonly Box[]): Shown | null {
  let top = Math.max(tile.top, view.top);
  let bottom = Math.min(tile.bottom, view.bottom);
  for (const b of bands) {
    if (b.right <= tile.left || b.left >= tile.right) continue;
    if (b.top <= top + EDGE_SLACK && b.bottom > top) top = b.bottom;
    if (b.bottom >= bottom - EDGE_SLACK && b.top < bottom) bottom = b.top;
  }
  if (bottom - top <= EDGE_SLACK) return null;
  return { top: top - tile.top, bottom: tile.bottom - bottom };
}

/**
 * A clip-path showing only the shown part, its corners square where it was cut.
 * With the tile moved `shift` px down from its place, the cuts move the other
 * way, so they stay where the bands' edges are.
 */
export function shownClip(s: Shown, radius: string, shift = 0): string {
  const top = s.top > 0 ? Math.max(0, s.top - shift) : 0;
  const bottom = s.bottom > 0 ? Math.max(0, s.bottom + shift) : 0;
  const topR = s.top > 0 ? '0px' : radius;
  const bottomR = s.bottom > 0 ? '0px' : radius;
  return `inset(${top}px 0px ${bottom}px 0px round ${topR} ${topR} ${bottomR} ${bottomR})`;
}

/**
 * A tile's keyframes from its strip spot to its place. Given a tile that shows
 * only in part at rest (closing), the rest of it stays clipped off at the card's
 * bands for the close's first CLOSE_FADE_MS, while they fade. Played backwards,
 * those are the forward move's last stretch, from CLOSE_FADE_PROGRESS to the
 * end: the move and the cuts are both linear in progress there, so the cuts
 * hold still while the tile starts to move. The path is the same; only the
 * clip changes.
 */
export function travelFrames(t: Pick<TravelPlan, 'dx' | 'dy' | 'clipFrom' | 'clipTo'>, shown?: Shown, radius = '0px'): Keyframe[] {
  const start = { transform: `translate(${t.dx}px, ${t.dy}px)`, clipPath: t.clipFrom };
  if (!shown || (shown.top <= 0 && shown.bottom <= 0)) return [start, { transform: 'translate(0px, 0px)', clipPath: t.clipTo }];
  const p = CLOSE_FADE_PROGRESS;
  const [x, y] = [t.dx * (1 - p), t.dy * (1 - p)];
  return [
    start,
    { transform: `translate(${x}px, ${y}px)`, clipPath: shownClip(shown, radius, y), offset: p },
    { transform: 'translate(0px, 0px)', clipPath: shownClip(shown, radius) },
  ];
}

/** The card's width, left edge and height cap in a viewport. */
export function cardFrame(vw: number, vh: number): { width: number; left: number; maxHeight: number } {
  const width = Math.min(940, vw - 48);
  return { width, left: Math.round((vw - width) / 2), maxHeight: vh - 40 };
}

/** The card's top edge once its height is known: centred, at least 20 px down. */
export function cardTop(vh: number, height: number): number {
  return Math.round(Math.max(20, (vh - height) / 2));
}

/** Plan the explode from measured rects. */
export function planExplode(input: {
  strip: Box;
  stripRadius: string;
  card: Box;
  sources: ReadonlyMap<string, SegmentSource>;
  targets: readonly SegmentTarget[];
  viewport: Viewport;
}): ExplodePlan {
  const { strip, stripRadius, card, sources, targets, viewport } = input;
  const travel: TravelPlan[] = [];
  const fades: FadePlan[] = [];

  for (const t of targets) {
    const src = sources.get(t.k);
    if (src) {
      const F = src.rect;
      const L = t.rect;
      travel.push({
        k: t.k,
        from: F,
        to: L,
        dx: F.left - L.left,
        dy: F.top - L.top,
        clipFrom: `inset(0px ${Math.max(0, L.width - F.width)}px ${Math.max(0, L.height - F.height)}px 0px round ${src.radius})`,
        clipTo: `inset(0px 0px 0px 0px round ${t.radius})`,
        delay: travel.length * SEGMENT_STAGGER_MS,
      });
    } else {
      fades.push({ k: t.k, delay: Math.max(110, coverTime(strip, card, t.rect, 10)) + fades.length * TILE_STAGGER_MS });
    }
  }

  return {
    shell: {
      from: insetClip(strip, viewport.width, viewport.height, stripRadius),
      to: insetClip(card, viewport.width, viewport.height, CARD_RADIUS),
    },
    travel,
    fades,
  };
}

// ---------------------------------------------------------------------------
// DOM

export interface CardParts {
  /** The fixed overlay holding everything below. */
  overlay: HTMLElement;
  scrim: HTMLElement;
  /** The morphing shell: card colour, drop shadow, clip-path. */
  surface: HTMLElement;
  /** Where the ghost clones of strip segments ride. */
  ghosts: HTMLElement;
}

/** A plain rect to grow from or collapse into, when there is no strip. */
export interface Origin {
  rect: Box;
  radius: string;
  background?: string;
}

export interface OpenOptions {
  reduced: boolean;
  /**
   * Where to grow from when there is no strip (a new task opening out of a
   * button). Without a strip or an origin the card fades in.
   */
  origin?: Origin | null;
  /** Data attributes for the ghosts, so cloned segments keep their sector colours. */
  ghostData?: Record<string, string>;
}

interface Fade {
  el: HTMLElement;
  a: Animation;
}

export interface Explosion {
  card: HTMLElement;
  parts: CardParts;
  opts: OpenOptions;
  /** The animations that carry things from place to place; their end is the end of the move. */
  travel: Animation[];
  /** The rest of the reversible animations: scrim, content crossfades, ghosts. */
  anims: Animation[];
  /** Fade-ins of the tiles and chrome without a strip counterpart. */
  fades: Fade[];
  ghostEls: HTMLElement[];
  /** True when the card opened (or will close) as a plain fade. */
  faded: boolean;
  /** True once the open has finished and its animations were committed. */
  settled: boolean;
  /** Resolves when the opening move has finished (or its fallback timer fired). */
  opened: Promise<void>;
}

function radiusOf(el: Element): string {
  const r = getComputedStyle(el).borderTopLeftRadius;
  return r && r !== '0px' ? r : '0px';
}

function visibleRect(el: Element): Box | null {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? toBox(r) : null;
}

/** The strip's segments by key; the first segment with a key wins. */
function segmentsOf(strip: HTMLElement): Map<string, SegmentSource & { el: HTMLElement }> {
  const out = new Map<string, SegmentSource & { el: HTMLElement }>();
  for (const el of Array.from(strip.querySelectorAll<HTMLElement>('[data-k]'))) {
    const k = el.dataset.k!;
    const rect = visibleRect(el);
    if (rect && !out.has(k)) out.set(k, { rect, radius: radiusOf(el), el });
  }
  return out;
}

/** A strip is a usable origin only while it is laid out and on screen. */
export function stripOnScreen(strip: HTMLElement | null): strip is HTMLElement {
  if (!strip || !strip.isConnected) return false;
  const r = visibleRect(strip);
  return !!r && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
}

function waitAll(anims: Animation[], fallbackMs: number): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    // The finished promises are the normal path; the timer covers animations that never report back
    Promise.all(anims.map((a) => a.finished))
      .catch(() => {})
      .then(finish);
    setTimeout(finish, fallbackMs);
  });
}

interface Moves {
  travel: Animation[];
  anims: Animation[];
  /**
   * Targets without a counterpart, and the chrome: what fades in on the open
   * (from `delay`, rising with `rise`) and out on the close. Built for closing,
   * a tile's entry also says what of it shows at rest (`shown`, null for
   * nothing), and the travelling tiles that don't show at all join them, with
   * no delay or rise: only the close reads those.
   */
  rest: { el: HTMLElement; delay: number; rise: boolean; shown?: Shown | null }[];
  ghostEls: HTMLElement[];
  longest: number;
}

/** Measure what of each tile shows at rest, from its rect: the card's scrollport and its opaque bands. */
function restView(card: HTMLElement, cRect: Box): (el: HTMLElement, rect: Box) => Shown | null | undefined {
  const top = cRect.top + card.clientTop;
  const view = { top, bottom: top + card.clientHeight };
  const bands = Array.from(card.querySelectorAll<HTMLElement>('[data-chrome]'))
    .filter((el) => {
      const bg = getComputedStyle(el).backgroundColor;
      return bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
    })
    .map((el) => toBox(el.getBoundingClientRect()));
  // Only tiles pass under the bands; the sector button rides above the head
  return (el, rect) => (el.classList.contains('tile') ? shownPart(rect, view, bands) : undefined);
}

/**
 * Build the open animations from the strip's current rect to the card's current
 * rect. The fade-ins of the uncovered tiles are left to the caller: opening plays
 * them, closing replaces them with a fade-out. Built for `closing`, they also
 * keep what doesn't show at rest from showing while the head and footer fade
 * (see `rest`).
 */
function buildMoves(
  source: { rect: Box; radius: string; background: string; segments: Map<string, SegmentSource & { el: HTMLElement }> },
  card: HTMLElement,
  parts: CardParts,
  opts: OpenOptions,
  closing = false
): Moves {
  const vw = innerWidth;
  const vh = innerHeight;
  const cRect = toBox(card.getBoundingClientRect());
  const targetEls = Array.from(card.querySelectorAll<HTMLElement>('[data-k]'));
  const targets = targetEls.map((el) => ({ k: el.dataset.k!, rect: toBox(el.getBoundingClientRect()), radius: radiusOf(el) }));
  // Everything is measured at rest, before the first animation moves anything
  const shownOf = closing ? restView(card, cRect) : null;
  const atRest = new Map(targetEls.map((el, i) => [el, { radius: targets[i].radius, shown: shownOf?.(el, targets[i].rect) }]));
  const plan = planExplode({
    strip: source.rect,
    stripRadius: source.radius,
    card: cRect,
    sources: source.segments,
    targets,
    viewport: { width: vw, height: vh },
  });

  const cardBg = getComputedStyle(parts.surface).backgroundColor;
  parts.surface.style.clipPath = plan.shell.to;

  const travel: Animation[] = [];
  const anims: Animation[] = [];
  const ghostEls: HTMLElement[] = [];
  const rest: Moves['rest'] = [];
  let longest = EXPLODE_MS;

  anims.push(parts.scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'linear', fill: 'both' }));
  travel.push(
    parts.surface.animate(
      [
        { clipPath: plan.shell.from, backgroundColor: source.background },
        { backgroundColor: cardBg, offset: 0.45 },
        { clipPath: plan.shell.to, backgroundColor: cardBg },
      ],
      { duration: EXPLODE_MS, easing: EMPH, fill: 'both' }
    )
  );

  const byK = new Map(targetEls.map((el) => [el.dataset.k!, el]));
  for (const t of plan.travel) {
    const el = byK.get(t.k)!;
    const timing = { duration: EXPLODE_MS, delay: t.delay, easing: EMPH, fill: 'both' as const };
    longest = Math.max(longest, EXPLODE_MS + t.delay);
    const { shown, radius } = atRest.get(el)!;
    if (shown === null) {
      // Nothing of it shows at rest: it stays out of the flight (its ghost still rides to the strip)
      rest.push({ el, delay: 0, rise: false, shown });
    } else {
      travel.push(el.animate(travelFrames(t, shown, radius), timing));
      const inner = el.querySelector<HTMLElement>(':scope > .tile-in');
      if (inner) {
        anims.push(
          inner.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.6 }, { opacity: 1 }], {
            ...timing,
            easing: 'linear',
          })
        );
      }
    }

    const src = source.segments.get(t.k)!;
    const ghost = document.createElement('div');
    ghost.className = 'ghost';
    for (const [name, value] of Object.entries(opts.ghostData ?? {})) ghost.dataset[name] = value;
    Object.assign(ghost.style, {
      left: `${t.from.left}px`,
      top: `${t.from.top}px`,
      width: `${t.from.width}px`,
      height: `${t.from.height}px`,
      borderRadius: src.radius,
    });
    const clone = src.el.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    for (const withId of Array.from(clone.querySelectorAll('[id]'))) withId.removeAttribute('id');
    ghost.appendChild(clone);
    parts.ghosts.appendChild(ghost);
    ghostEls.push(ghost);
    anims.push(
      ghost.animate(
        [{ transform: 'translate(0px, 0px)' }, { transform: `translate(${t.to.left - t.from.left}px, ${t.to.top - t.from.top}px)` }],
        timing
      )
    );
    anims.push(
      ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }], {
        ...timing,
        easing: 'linear',
      })
    );
  }

  for (const f of plan.fades) {
    const el = byK.get(f.k)!;
    rest.push({ el, delay: f.delay, rise: true, shown: atRest.get(el)!.shown });
  }
  for (const el of Array.from(card.querySelectorAll<HTMLElement>('[data-chrome]'))) {
    rest.push({ el, delay: Math.max(160, coverTime(source.rect, cRect, toBox(el.getBoundingClientRect()), 0)), rise: false });
  }

  return { travel, anims, rest, ghostEls, longest };
}

/**
 * Before a flight, measured at rest: a card that fits gets `is-flying`
 * (overflow: hidden), so tiles flying in from a strip below it don't bring up
 * a scrollbar for the frames they overflow it. A card that scrolls at rest
 * keeps its scrollbar, so its tiles fly to the layout they settle in.
 */
function holdScrollbar(card: HTMLElement): void {
  card.classList.toggle('is-flying', card.scrollHeight - card.clientHeight <= 1);
}

/**
 * Open the card. `strip` is the task's strip (already lifted for 110 ms by the
 * caller), or null to grow from `opts.origin` or simply fade in. The card must
 * already be laid out in its final place.
 */
export function openCard(strip: HTMLElement | null, card: HTMLElement, parts: CardParts, opts: OpenOptions): Explosion {
  const cRect = toBox(card.getBoundingClientRect());
  parts.surface.style.clipPath = insetClip(cRect, innerWidth, innerHeight, CARD_RADIUS);

  const source = strip
    ? {
        rect: toBox(strip.getBoundingClientRect()),
        radius: radiusOf(strip),
        background: getComputedStyle(strip).backgroundColor,
        segments: segmentsOf(strip),
      }
    : opts.origin
      ? {
          rect: opts.origin.rect,
          radius: opts.origin.radius,
          background: opts.origin.background ?? getComputedStyle(parts.surface).backgroundColor,
          segments: new Map(),
        }
      : null;

  strip?.classList.add('is-lifted');
  holdScrollbar(card);

  const ex: Explosion = {
    card,
    parts,
    opts,
    travel: [],
    anims: [],
    fades: [],
    ghostEls: [],
    faded: opts.reduced || !source,
    settled: false,
    opened: Promise.resolve(),
  };

  if (ex.faded || !source) {
    ex.travel.push(parts.overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_MS, easing: 'linear', fill: 'both' }));
    ex.opened = waitAll(ex.travel, REDUCED_MS + FALLBACK_SLACK_MS);
    return ex;
  }

  const moves = buildMoves(source, card, parts, opts);
  ex.travel = moves.travel;
  ex.anims = moves.anims;
  ex.ghostEls = moves.ghostEls;
  for (const r of moves.rest) {
    const frames = r.rise
      ? [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }]
      : [{ opacity: 0 }, { opacity: 1 }];
    ex.fades.push({
      el: r.el,
      a: r.el.animate(frames, { duration: r.rise ? 240 : 200, delay: r.delay, easing: DECEL, fill: 'both' }),
    });
  }
  ex.opened = waitAll(ex.travel, moves.longest + FALLBACK_SLACK_MS);
  return ex;
}

/**
 * Once open, commit the end state: drop the animations and ghosts so the card
 * can change size freely. Closing then rebuilds the move from where things are.
 */
export function settleCard(ex: Explosion): void {
  if (ex.settled) return;
  ex.settled = true;
  for (const a of [...ex.travel, ...ex.anims, ...ex.fades.map((f) => f.a)]) a.cancel();
  for (const g of ex.ghostEls) g.remove();
  ex.travel = [];
  ex.anims = [];
  ex.fades = [];
  ex.ghostEls = [];
  ex.card.classList.remove('is-flying');
  fitSurface(ex);
}

/** Keep the settled shell on the card's current rect (after edits change its size). */
export function fitSurface(ex: Explosion): void {
  if (!ex.settled) return;
  ex.parts.surface.style.clipPath = insetClip(toBox(ex.card.getBoundingClientRect()), innerWidth, innerHeight, CARD_RADIUS);
}

/**
 * Collapse the card back into its strip (found fresh, since the board may have
 * re-rendered it) or into an origin rect, and resolve when the move is over.
 * Mid-open, the running animations simply reverse. Once settled, the move is
 * rebuilt from the current layout and played backwards. With nothing on screen
 * to collapse into, or with `fade`, it fades out.
 */
export function closeCard(
  ex: Explosion,
  to: HTMLElement | Origin | null,
  opts: { fade?: boolean } = {}
): Promise<void> {
  const fadeOut = (el: HTMLElement, shown?: Shown | null) => {
    // None of it shows at rest: hidden at once, while the band over it is still opaque
    if (shown === null) {
      el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: CLOSE_FADE_MS, fill: 'forwards' });
      return;
    }
    const from = +getComputedStyle(el).opacity;
    // Part of it shows: the rest stays cut off while the band over it fades with it
    const clip = shown && (shown.top > 0 || shown.bottom > 0) ? shownClip(shown, radiusOf(el)) : null;
    const frames = clip ? [{ opacity: from, clipPath: clip }, { opacity: 0, clipPath: clip }] : [{ opacity: from }, { opacity: 0 }];
    el.animate(frames, { duration: CLOSE_FADE_MS, easing: FADE_OUT, fill: 'forwards' });
  };

  // Mid-open the card keeps what the open chose; settled, it is measured as it is now
  if (ex.settled) holdScrollbar(ex.card);
  const strip = to instanceof HTMLElement ? to : null;
  const toStrip = stripOnScreen(strip) && !opts.fade && !ex.opts.reduced ? strip : null;
  const toOrigin = !strip && to && !opts.fade && !ex.opts.reduced ? (to as Origin) : null;

  if (!ex.settled && !opts.fade) {
    // Mid-open: cancel the fade-ins to a quick fade-out and play everything else backwards
    for (const f of ex.fades) {
      const from = +getComputedStyle(f.el).opacity;
      f.a.cancel();
      f.el.animate([{ opacity: from }, { opacity: 0 }], { duration: CLOSE_FADE_MS, easing: FADE_OUT, fill: 'forwards' });
    }
    const all = [...ex.anims, ...ex.travel];
    for (const a of all) a.reverse();
    return waitAll(ex.travel, EXPLODE_MS + FALLBACK_SLACK_MS * 2);
  }

  if (!toStrip && !toOrigin) {
    for (const a of [...ex.travel, ...ex.anims, ...ex.fades.map((f) => f.a)]) a.cancel();
    const a = ex.parts.overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: REDUCED_MS, easing: 'linear', fill: 'forwards' });
    return waitAll([a], REDUCED_MS + FALLBACK_SLACK_MS);
  }

  toStrip?.classList.add('is-lifted');
  const source = toStrip
    ? {
        rect: toBox(toStrip.getBoundingClientRect()),
        radius: radiusOf(toStrip),
        background: getComputedStyle(toStrip).backgroundColor,
        segments: segmentsOf(toStrip),
      }
    : {
        rect: toOrigin!.rect,
        radius: toOrigin!.radius,
        background: toOrigin!.background ?? getComputedStyle(ex.parts.surface).backgroundColor,
        segments: new Map<string, SegmentSource & { el: HTMLElement }>(),
      };
  const moves = buildMoves(source, ex.card, ex.parts, ex.opts, true);
  ex.travel = moves.travel;
  ex.anims = moves.anims;
  ex.ghostEls = moves.ghostEls;
  for (const r of moves.rest) fadeOut(r.el, r.shown);
  for (const a of [...moves.anims, ...moves.travel]) {
    a.finish();
    a.reverse();
  }
  return waitAll(moves.travel, moves.longest + FALLBACK_SLACK_MS);
}

/** Lift a strip before its card opens. */
export function liftStrip(strip: HTMLElement): void {
  strip.classList.add('is-lifting');
}

/** Put a strip back after its card closed: show it again and let it settle down. */
export function landStrip(strip: HTMLElement | null): void {
  if (!strip) return;
  strip.classList.remove('is-lifted');
  strip.classList.add('is-lifting');
  requestAnimationFrame(() => requestAnimationFrame(() => strip.classList.remove('is-lifting')));
}
