import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { badgeTitle, redrawBadge, setBadge } from '../src/notify/badge.ts';
import { MARK } from '../src/ui/brand.ts';

const PLAIN = 'data:image/svg+xml,plain-mark';
const BADGED = 'data:image/png;base64,badged';

/** A 2D context that records what is drawn, with the fill colour at each fill. */
function recordingContext() {
  const calls: { op: string; args: unknown[]; fillStyle: string }[] = [];
  const ctx: Record<string, unknown> = { fillStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1, globalCompositeOperation: '' };
  for (const op of ['beginPath', 'arc', 'rect', 'roundRect', 'fill', 'fillText', 'clearRect', 'save', 'restore']) {
    ctx[op] = (...args: unknown[]) => calls.push({ op, args, fillStyle: String(ctx.fillStyle) });
  }
  return { ctx, calls };
}

let drawn: ReturnType<typeof recordingContext>;

beforeEach(() => {
  document.head.innerHTML = `<link rel="icon" href="${PLAIN}">`;
  drawn = recordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => drawn.ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(BADGED);
});

afterEach(() => {
  setBadge(0);
  vi.restoreAllMocks();
  document.head.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const icon = () => document.head.querySelector<HTMLLinkElement>('link[rel~="icon"]')!.getAttribute('href');

describe('the tab badge', () => {
  it('title format', () => {
    expect(badgeTitle(0)).toBe('Slipstream');
    expect(badgeTitle(1)).toBe('(1) Slipstream');
    expect(badgeTitle(3)).toBe('(3) Slipstream');
    expect(badgeTitle(120)).toBe('(120) Slipstream');

    setBadge(3);
    expect(document.title).toBe('(3) Slipstream');
    setBadge(0);
    expect(document.title).toBe('Slipstream');
  });

  it('draws the count on the favicon in Overdue Red, and puts the plain favicon back at 0', () => {
    setBadge(3);
    expect(icon()).toBe(BADGED);
    const text = drawn.calls.find((c) => c.op === 'fillText');
    expect(text?.args[0]).toBe('3');
    // The badge disc is filled in Overdue Red (Fluent red.primary) before its count is written on it
    const fills = drawn.calls.filter((c) => c.op === 'fill').map((c) => c.fillStyle.toLowerCase());
    expect(fills).toContain('#d13438');
    expect(drawn.calls.indexOf(text!)).toBeGreaterThan(drawn.calls.findIndex((c) => c.op === 'fill' && c.fillStyle.toLowerCase() === '#d13438'));

    setBadge(0);
    expect(icon()).toBe(PLAIN);
  });

  it('keeps a long count short on the icon, and redraws only when the count changes', () => {
    setBadge(12);
    expect(drawn.calls.find((c) => c.op === 'fillText')?.args[0]).toBe('9+');
    const before = drawn.calls.length;
    setBadge(12);
    expect(drawn.calls.length).toBe(before);
    setBadge(4);
    expect(drawn.calls.filter((c) => c.op === 'fillText').map((c) => c.args[0])).toEqual(['9+', '4']);
    expect(document.title).toBe('(4) Slipstream');
  });

  it('only changes the title where a canvas can’t be drawn on', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    setBadge(2);
    expect(document.title).toBe('(2) Slipstream');
    expect(icon()).toBe(PLAIN);
  });

  it('draws the mark the top bar shows, from the same geometry, in the theme\'s primary and on-primary', () => {
    document.documentElement.style.setProperty('--md-sys-color-primary', '#037679');
    document.documentElement.style.setProperty('--md-sys-color-on-primary', '#fffffe');
    setBadge(2);
    const u = 64 / MARK.size;
    const rects = drawn.calls.filter((c) => c.op === 'roundRect').map((c) => c.args);
    expect(rects[0]).toEqual([0, 0, MARK.size * u, MARK.size * u, MARK.radius * u]);
    expect(rects.slice(1, 3)).toEqual(MARK.bars.map((b) => [b.x * u, b.y * u, b.w * u, b.h * u, b.r * u]));
    const fills = drawn.calls.filter((c) => c.op === 'fill').map((c) => c.fillStyle.toLowerCase());
    expect(fills.slice(0, 3)).toEqual(['#037679', '#fffffe', '#fffffe']);
  });

  it('redraws the badge when the theme changes', () => {
    document.documentElement.style.setProperty('--md-sys-color-primary', '#037679');
    setBadge(2);
    const before = drawn.calls.length;
    redrawBadge();
    expect(drawn.calls.length).toBe(before);
    document.documentElement.style.setProperty('--md-sys-color-primary', '#b6480e');
    redrawBadge();
    expect(drawn.calls.slice(before).find((c) => c.op === 'fill')?.fillStyle.toLowerCase()).toBe('#b6480e');
  });
});
