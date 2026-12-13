/**
 * The Slipstream mark: a rounded square in the theme's primary with two
 * pill bars in on-primary, the second shorter and at 70 %. The top bar, the
 * login page and the tab badge all draw it from here, on a 36-unit grid.
 */

export interface MarkBar {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  opacity: number;
}

export const MARK = {
  size: 36,
  radius: 12,
  bars: [
    { x: 8, y: 10, w: 20, h: 6, r: 3, opacity: 1 },
    { x: 8, y: 20, w: 13, h: 6, r: 3, opacity: 0.7 },
  ] as readonly MarkBar[],
} as const;

/** The plain icon's colours (index.html's favicon), used before a theme is applied. */
export const MARK_FALLBACK = { bg: '#0f6cbd', fg: '#ffffff' } as const;

/** The mark's colours in the theme now applied: `--md-sys-color-primary` and `--md-sys-color-on-primary`. */
export function markColors(doc: Document = document): { bg: string; fg: string } {
  // applyTheme sets the roles on the root's own style; a stylesheet's value is the fallback
  const root = doc.documentElement;
  const style = doc.defaultView?.getComputedStyle(root);
  const read = (name: string) => root.style.getPropertyValue(name).trim() || style?.getPropertyValue(name).trim() || '';
  return {
    bg: read('--md-sys-color-primary') || MARK_FALLBACK.bg,
    fg: read('--md-sys-color-on-primary') || MARK_FALLBACK.fg,
  };
}
