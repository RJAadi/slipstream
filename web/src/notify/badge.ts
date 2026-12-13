/**
 * The tab carries the count of unacknowledged notifications: in its title,
 * "(3) Slipstream", and as a badge in Overdue Red drawn over the favicon. At 0
 * the title goes back to plain and the favicon is the mark alone, still in
 * the theme's colours.
 */

import { STATUS_COLORS } from '../theme/fluent.ts';
import { MARK, markColors } from '../ui/brand.ts';

export const APP_NAME = 'Slipstream';

/** The badge disc: Overdue Red (`--over-bg`), white figures (`--over-fg`). */
const BADGE_BG = STATUS_COLORS.red.primary;
const BADGE_FG = '#ffffff';

/** The canvas is drawn at 64 px, so the icon stays sharp on high-density tab strips. */
const SIZE = 64;

/** "(3) Slipstream", or the plain name at 0. */
export function badgeTitle(count: number): string {
  return count > 0 ? `(${count}) ${APP_NAME}` : APP_NAME;
}

/** Room for one figure on the icon: more than 9 shows as 9+. */
function iconCount(count: number): string {
  return count > 9 ? '9+' : String(count);
}

type Ctx = CanvasRenderingContext2D;

function rounded(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** The app mark as the top bar draws it (`brand.ts`, scaled), then any count on a red disc at its top right. */
function draw(ctx: Ctx, label: string, colors: { bg: string; fg: string }) {
  const u = SIZE / MARK.size;
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = colors.bg;
  rounded(ctx, 0, 0, MARK.size * u, MARK.size * u, MARK.radius * u);
  ctx.fill();
  ctx.fillStyle = colors.fg;
  for (const bar of MARK.bars) {
    ctx.globalAlpha = bar.opacity;
    rounded(ctx, bar.x * u, bar.y * u, bar.w * u, bar.h * u, bar.r * u);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (!label) return;

  // A clear ring parts the disc from the mark, whatever the colour of the tab behind
  const cx = SIZE - 21;
  const cy = 21;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = BADGE_BG;
  ctx.beginPath();
  ctx.arc(cx, cy, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = BADGE_FG;
  ctx.font = `700 ${label.length > 1 ? 24 : 30}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, cy + 2);
}

function iconLink(doc: Document): HTMLLinkElement | null {
  return doc.head.querySelector<HTMLLinkElement>('link[rel~="icon"]');
}

/** The count last shown, so a theme change can redraw it. */
let shown = 0;

/**
 * Show `count` on the tab: the title, and the favicon drawn in the theme's
 * colours, with the badge when there is a count and the mark alone at 0.
 * Where no canvas can be drawn on, only the title changes and the page's own
 * icon (its address kept on the link) stays.
 */
export function setBadge(count: number, doc: Document = document): void {
  shown = count;
  const title = badgeTitle(count);
  if (doc.title !== title) doc.title = title;

  const link = iconLink(doc);
  if (!link) return;
  if (link.dataset.plain === undefined) link.dataset.plain = link.getAttribute('href') ?? '';
  const label = count > 0 ? iconCount(count) : '';
  const colors = markColors(doc);
  // What is drawn: the figure (none at 0) and the mark's colours (a theme change redraws it)
  const key = `${label || 'mark'} ${colors.bg} ${colors.fg}`;
  if (link.dataset.badge === key) return;

  const canvas = doc.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    link.setAttribute('href', link.dataset.plain);
    delete link.dataset.badge;
    return;
  }
  draw(ctx, label, colors);
  link.setAttribute('href', canvas.toDataURL('image/png'));
  link.dataset.badge = key;
}

/** Draw the badge again in the theme now applied (`applyTheme` calls it); nothing happens when nothing changed. */
export function redrawBadge(doc: Document = document): void {
  setBadge(shown, doc);
}
