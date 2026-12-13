/**
 * Sector tonal sets: each Fluent 2 shared colour as the five tokens a strip and
 * a card paint a sector with (the design's Secondary colours).
 *
 * - `--sc` the disc: the colour's primary (a derived one within 1.5:1 of its
 *   container, yellow, takes shade10). In dark mode a disc too dark to read
 *   against the board moves up its tints (brown, forest, grape, green and
 *   purple as the approved design lifted them; any other colour to the first of
 *   primary … tint30 that reaches 3:1 on the dark board).
 * - `--sc-on` the icon on the disc: white, or the ramp's shade50 where white is
 *   under 3:1 (light teal, gold, yellow …).
 * - `--sc-c` the task container: tint50, dark shade40 (for a derived colour
 *   whose shade40 is near black, the first of shade30 and shade20 that isn't,
 *   so the container keeps its hue; navy's lift, an electric blue, is then
 *   held at the approved blue's lightness and chroma).
 * - `--sc-cc` the chip on the container: tint60, dark the step above the
 *   container.
 * - `--sc-ink` secondary text: shade30, dark tint40 — one step further out
 *   where that is under AA on the container or the chip.
 *
 * The sets are built from the ramps in fluent.ts and installed as one
 * stylesheet of `[data-sc='<key>']` rules, so every one of the 49 colours
 * renders as itself.
 */

import { FLUENT_COLOR_KEYS, type FluentColorKey } from '@slipstream/shared';
import { SHARED_RAMPS, type SharedStep } from './fluent.ts';
import { contrast, hexToOklch, oklchToHex } from './ramp.ts';

export interface SectorTones {
  sc: string;
  scOn: string;
  scC: string;
  scCc: string;
  scInk: string;
}

const WHITE = '#ffffff';
/** The dark board a disc sits on, before its trace of the theme primary. */
const DARK_BOARD = '#1c1c1c';
const AA = 4.5;
const GRAPHIC = 3;

/** The fifteen sets the approved design defines, with the dark discs it lifted by eye. */
const APPROVED_DARK_DISC: Partial<Record<FluentColorKey, SharedStep>> = {
  teal: 'primary',
  lavender: 'primary',
  magenta: 'primary',
  lightGreen: 'primary',
  berry: 'primary',
  lightTeal: 'primary',
  brown: 'tint20',
  forest: 'tint10',
  cyan: 'primary',
  grape: 'tint20',
  green: 'tint10',
  cornflower: 'primary',
  gold: 'primary',
  blue: 'primary',
  purple: 'tint20',
};

const LIFTS: SharedStep[] = ['primary', 'tint10', 'tint20', 'tint30'];

function darkDisc(key: FluentColorKey): string {
  const ramp = SHARED_RAMPS[key];
  const step = APPROVED_DARK_DISC[key] ?? LIFTS.find((s) => contrast(ramp[s], DARK_BOARD) >= GRAPHIC) ?? 'tint30';
  return ramp[step];
}

/** The first colour that reaches AA on every background, else the last one tried. */
function readable(candidates: string[], backgrounds: string[]): string {
  return candidates.find((c) => backgrounds.every((bg) => contrast(c, bg) >= AA)) ?? candidates[candidates.length - 1];
}

/** A light disc this close to its own container loses its edge (yellow): it steps down a shade. */
const DISC_EDGE = 1.5;
/** A dark container under this luminance reads as black: the hue is left to the disc alone. */
const DARK_FLOOR = 0.012;
/** Dark container and chip steps, darkest first. */
const DARK_CONTAINERS: [SharedStep, SharedStep][] = [
  ['shade40', 'shade30'],
  ['shade30', 'shade20'],
  ['shade20', 'shade10'],
];
/** Relative luminance, from the contrast with black ((L + 0.05) / 0.05). */
const luminance = (hex: string) => contrast(hex, '#000000') * 0.05 - 0.05;

/**
 * A lifted dark container that reads brighter than its approved neighbour:
 * navy's shade30 has twice the approved blue's chroma at the same lightness.
 * Its container and chip are held at that neighbour's OKLCH lightness and
 * chroma, in their own hue, so navy sits with the blues rather than glowing.
 */
const DARK_CAP: Partial<Record<FluentColorKey, FluentColorKey>> = { navy: 'blue' };

/** `hex` no lighter and no more colourful (OKLCH) than `ceiling`, in its own hue. */
function capTo(hex: string, ceiling: string): string {
  const [L, C, H] = hexToOklch(hex);
  const [cL, cC] = hexToOklch(ceiling);
  return L <= cL && C <= cC ? hex : oklchToHex(Math.min(L, cL), Math.min(C, cC), H);
}

/** A shared colour's tonal set in light or dark mode. */
export function sectorTones(key: FluentColorKey, mode: 'light' | 'dark'): SectorTones {
  const r = SHARED_RAMPS[key];
  const approved = key in APPROVED_DARK_DISC;
  if (mode === 'light') {
    const sc = !approved && contrast(r.primary, r.tint50) < DISC_EDGE ? r.shade10 : r.primary;
    const scOn = contrast(WHITE, sc) >= GRAPHIC ? WHITE : r.shade50;
    return { sc, scOn, scC: r.tint50, scCc: r.tint60, scInk: readable([r.shade30, r.shade40, r.shade50], [r.tint50, r.tint60]) };
  }
  const sc = darkDisc(key);
  const scOn = contrast(WHITE, sc) >= GRAPHIC ? WHITE : r.shade50;
  // The approved sets keep the design's shade40 container; a derived one that near-black goes up until it isn't
  const pair = approved
    ? DARK_CONTAINERS[0]
    : (DARK_CONTAINERS.find(([c]) => luminance(r[c]) >= DARK_FLOOR) ?? DARK_CONTAINERS[DARK_CONTAINERS.length - 1]);
  let [scC, scCc] = pair.map((step) => r[step]);
  const cap = DARK_CAP[key];
  if (cap) {
    const ceiling = sectorTones(cap, 'dark');
    scC = capTo(scC, ceiling.scC);
    scCc = capTo(scCc, ceiling.scCc);
  }
  return { sc, scOn, scC, scCc, scInk: readable([r.tint40, r.tint50, r.tint60], [scC, scCc]) };
}

function rule(selector: string, t: SectorTones): string {
  return `${selector} {\n  --sc: ${t.sc};\n  --sc-on: ${t.scOn};\n  --sc-c: ${t.scC};\n  --sc-cc: ${t.scCc};\n  --sc-ink: ${t.scInk};\n}\n`;
}

/**
 * The stylesheet: a light and a dark rule per colour, and `neutral`, the
 * Fluent greys a colour key this build doesn't know falls back to.
 */
export function sectorToneCss(): string {
  let css = '';
  for (const key of FLUENT_COLOR_KEYS) css += rule(`[data-sc='${key}']`, sectorTones(key, 'light'));
  for (const key of FLUENT_COLOR_KEYS) css += rule(`:root[data-mode='dark'] [data-sc='${key}']`, sectorTones(key, 'dark'));
  css +=
    `[data-sc='neutral'] {\n  --sc: #616161;\n  --sc-on: ${WHITE};\n  --sc-c: var(--md-sys-color-surface-container);\n` +
    `  --sc-cc: var(--md-sys-color-surface-lowest);\n  --sc-ink: var(--md-sys-color-on-surface-variant);\n}\n` +
    `:root[data-mode='dark'] [data-sc='neutral'] {\n  --sc: #8a8a8a;\n}\n`;
  return css;
}

/** Put the sector stylesheet in the document's head (once). */
export function installSectorTones(doc: Document = document): void {
  if (doc.getElementById('sector-tones')) return;
  const style = doc.createElement('style');
  style.id = 'sector-tones';
  style.textContent = sectorToneCss();
  doc.head.appendChild(style);
}
