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
 * - reduced motion replaces all of it with a 150 ms fade.
 *
 * The pure planning helpers are exported for tests; `openCard` and `closeCard`
 * run the animations on the card's DOM.
 */

export const EXPLODE_MS = 400;
export const LIFT_MS = 110;
export const REDUCED_MS = 150;

const EMPH = 'cubic-bezier(0.2, 0, 0, 1)';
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
  // Walk cubic-bezier(0.2, 0, 0, 1) until its progress reaches p
  for (let u = 0; u <= 1; u += 0.002) {
    const x = 3 * (1 - u) * (1 - u) * u * 0.2 + u * u * u;
    const y = 3 * (1 - u) * u * u + u * u * u;
    if (y >= p) return x * duration;
  }
  return duration;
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
  /** Targets without a counterpart, and the chrome, with the delay at which each is covered. */
  rest: { el: HTMLElement; delay: number; rise: boolean }[];
  ghostEls: HTMLElement[];
  longest: number;
}

/**
 * Build the open animations from the strip's current rect to the card's current
 * rect. The fade-ins of the uncovered tiles are left to the caller: opening plays
 * them, closing replaces them with a fade-out.
 */
function buildMoves(
  source: { rect: Box; radius: string; background: string; segments: Map<string, SegmentSource & { el: HTMLElement }> },
  card: HTMLElement,
  parts: CardParts,
  opts: OpenOptions
): Moves {
  const vw = innerWidth;
  const vh = innerHeight;
  const cRect = toBox(card.getBoundingClientRect());
  const targetEls = Array.from(card.querySelectorAll<HTMLElement>('[data-k]'));
  const targets = targetEls.map((el) => ({ k: el.dataset.k!, rect: toBox(el.getBoundingClientRect()), radius: radiusOf(el) }));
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
    travel.push(
      el.animate(
        [
          { transform: `translate(${t.dx}px, ${t.dy}px)`, clipPath: t.clipFrom },
          { transform: 'translate(0px, 0px)', clipPath: t.clipTo },
        ],
        timing
      )
    );
    const inner = el.querySelector<HTMLElement>(':scope > .tile-in');
    if (inner) {
      anims.push(
        inner.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.6 }, { opacity: 1 }], {
          ...timing,
          easing: 'linear',
        })
      );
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

  for (const f of plan.fades) rest.push({ el: byK.get(f.k)!, delay: f.delay, rise: true });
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
  const fadeOut = (els: HTMLElement[]) => {
    for (const el of els) {
      const from = +getComputedStyle(el).opacity;
      el.animate([{ opacity: from }, { opacity: 0 }], { duration: 110, easing: FADE_OUT, fill: 'forwards' });
    }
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
      f.el.animate([{ opacity: from }, { opacity: 0 }], { duration: 110, easing: FADE_OUT, fill: 'forwards' });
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
  const moves = buildMoves(source, ex.card, ex.parts, ex.opts);
  ex.travel = moves.travel;
  ex.anims = moves.anims;
  ex.ghostEls = moves.ghostEls;
  fadeOut(moves.rest.map((r) => r.el));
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
