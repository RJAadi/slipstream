/**
 * The tab carries the count of unacknowledged notifications: in its title,
 * "(3) Slipstream", and as a badge in Overdue Red drawn over the favicon. At 0
 * both go back to plain.
 */

import { STATUS_COLORS } from '../theme/fluent.ts';

export const APP_NAME = 'Slipstream';

/** The badge disc: Overdue Red (`--over-bg`), white figures (`--over-fg`). */
const BADGE_BG = STATUS_COLORS.red.primary;
const BADGE_FG = '#ffffff';
/** The mark under it, as in index.html's icon: Communication blue with two white bars. */
const MARK_BG = '#0f6cbd';
const MARK_FG = '#ffffff';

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

/** The app mark (36-unit grid, scaled), then the count on a red disc at its top right. */
function draw(ctx: Ctx, label: string) {
  const u = SIZE / 36;
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = MARK_BG;
  rounded(ctx, 0, 0, 36 * u, 36 * u, 12 * u);
  ctx.fill();
  ctx.fillStyle = MARK_FG;
  rounded(ctx, 8 * u, 10 * u, 20 * u, 6 * u, 3 * u);
  ctx.fill();
  ctx.globalAlpha = 0.7;
  rounded(ctx, 8 * u, 20 * u, 13 * u, 6 * u, 3 * u);
  ctx.fill();
  ctx.globalAlpha = 1;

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

/**
 * Show `count` on the tab: the title, and the favicon badge. The plain icon's
 * address is kept on its link, so 0 puts back exactly what the page started
 * with. Where no canvas can be drawn on, only the title changes.
 */
export function setBadge(count: number, doc: Document = document): void {
  const title = badgeTitle(count);
  if (doc.title !== title) doc.title = title;

  const link = iconLink(doc);
  if (!link) return;
  if (link.dataset.plain === undefined) link.dataset.plain = link.getAttribute('href') ?? '';
  const label = count > 0 ? iconCount(count) : '';
  if ((link.dataset.badge ?? '') === label) return;

  if (!label) {
    link.setAttribute('href', link.dataset.plain);
    delete link.dataset.badge;
    return;
  }
  const canvas = doc.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  draw(ctx, label);
  link.setAttribute('href', canvas.toDataURL('image/png'));
  link.dataset.badge = label;
}
