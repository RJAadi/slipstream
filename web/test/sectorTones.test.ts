import { describe, it, expect } from 'vitest';
import { FLUENT_COLOR_KEYS } from '@slipstream/shared';
import { sectorTones, sectorToneCss } from '../src/theme/sectors.ts';
import { colourName, SHARED_RAMPS } from '../src/theme/fluent.ts';
import { contrast, hexToOklch } from '../src/theme/ramp.ts';
import { sectorLook } from '../src/board/sector.ts';

const HEX = /^#[0-9a-f]{6}$/;

describe('sector tonal sets', () => {
  it('all 49 Fluent shared colours produce a full set, in light and in dark', () => {
    expect(FLUENT_COLOR_KEYS).toHaveLength(49);
    for (const key of FLUENT_COLOR_KEYS) {
      for (const mode of ['light', 'dark'] as const) {
        const set = sectorTones(key, mode);
        for (const value of Object.values(set)) expect(value, `${key} ${mode}`).toMatch(HEX);
      }
    }
  });

  it('the fifteen approved sets come out as the design has them', () => {
    // From the approved design: disc, icon on disc, container, chip, ink — light, then dark
    expect(sectorTones('teal', 'light')).toEqual({ sc: '#038387', scOn: '#ffffff', scC: '#c7ebec', scCc: '#f0fafa', scInk: '#02494c' });
    expect(sectorTones('teal', 'dark')).toEqual({ sc: '#038387', scOn: '#ffffff', scC: '#012728', scCc: '#02494c', scInk: '#9bd9db' });
    expect(sectorTones('lightTeal', 'light')).toMatchObject({ sc: '#00b7c3', scOn: '#001d1f' });
    expect(sectorTones('gold', 'light')).toMatchObject({ sc: '#c19c00', scOn: '#1f1900', scInk: '#6c5700' });
    // Brown, forest, grape, green and purple discs are lifted in dark so they read against grey
    expect(sectorTones('brown', 'dark')).toEqual({ sc: '#a97652', scOn: '#ffffff', scC: '#2b1a0e', scCc: '#50301a', scInk: '#ddc3b0' });
    expect(sectorTones('forest', 'dark').sc).toBe('#599116');
    expect(sectorTones('grape', 'dark').sc).toBe('#a33fb1');
    expect(sectorTones('green', 'dark').sc).toBe('#218c21');
    expect(sectorTones('purple', 'dark')).toEqual({ sc: '#7c52ab', scOn: '#ffffff', scC: '#1c0e2b', scCc: '#341a51', scInk: '#c6b1de' });
    expect(sectorTones('magenta', 'dark').sc).toBe('#bf0077');
  });

  it('a colour the design had no set for follows the same mapping from its own ramp', () => {
    const r = SHARED_RAMPS.pumpkin;
    expect(sectorTones('pumpkin', 'light')).toEqual({ sc: r.primary, scOn: '#ffffff', scC: r.tint50, scCc: r.tint60, scInk: r.shade30 });
    expect(sectorTones('pumpkin', 'dark')).toEqual({ sc: r.primary, scOn: '#ffffff', scC: r.shade40, scCc: r.shade30, scInk: r.tint40 });
    // White fails on a light disc, so its icon takes the ramp's darkest step
    expect(sectorTones('yellow', 'light').scOn).toBe(SHARED_RAMPS.yellow.shade50);
    // A very dark disc is lifted in dark mode until it reads against the board
    expect(sectorTones('navy', 'dark').sc).toBe(SHARED_RAMPS.navy.tint30);
  });

  it('a derived light disc stands out from its own container; a derived dark container keeps a trace of its hue', () => {
    const approved = new Set(['teal', 'lavender', 'magenta', 'lightGreen', 'berry', 'lightTeal', 'brown', 'forest', 'cyan', 'grape', 'green', 'cornflower', 'gold', 'blue', 'purple']);
    // Relative luminance from the contrast with black: (L + 0.05) / 0.05
    const luminance = (hex: string) => contrast(hex, '#000000') * 0.05 - 0.05;
    for (const key of FLUENT_COLOR_KEYS.filter((k) => !approved.has(k))) {
      const light = sectorTones(key, 'light');
      expect(contrast(light.sc, light.scC), `${key} light disc on container`).toBeGreaterThanOrEqual(1.5);
      expect(luminance(sectorTones(key, 'dark').scC), `${key} dark container`).toBeGreaterThanOrEqual(0.012);
    }
    // Yellow's disc steps down a shade; dark red's container and chip step up one
    expect(sectorTones('yellow', 'light').sc).toBe(SHARED_RAMPS.yellow.shade10);
    expect(sectorTones('darkRed', 'dark')).toMatchObject({ scC: SHARED_RAMPS.darkRed.shade30, scCc: SHARED_RAMPS.darkRed.shade20 });
  });

  it('the lifted navy container reads no brighter than the approved blue: its own hue at blue\'s lightness and chroma', () => {
    const navy = sectorTones('navy', 'dark');
    const blue = sectorTones('blue', 'dark');
    const hue = hexToOklch(SHARED_RAMPS.navy.shade30)[2];
    // Container, then the chip on it, each held at the approved blue's (OKLCH, to the 8-bit rounding)
    for (const [mine, theirs] of [[navy.scC, blue.scC], [navy.scCc, blue.scCc]]) {
      const [L, C, H] = hexToOklch(mine);
      const [bL, bC] = hexToOklch(theirs);
      expect(L, mine).toBeLessThanOrEqual(bL + 0.002);
      expect(C, mine).toBeLessThanOrEqual(bC + 0.002);
      expect(Math.abs(H - hue), `${mine} keeps navy's hue`).toBeLessThan(3);
    }
    // No chroma jump from the container to its chip beyond the approved blue's own step
    const step = (t: typeof navy) => hexToOklch(t.scCc)[1] - hexToOklch(t.scC)[1];
    expect(step(navy)).toBeLessThanOrEqual(step(blue) + 0.004);
    // The disc is navy's own lift, unchanged
    expect(navy.sc).toBe(SHARED_RAMPS.navy.tint30);
  });

  it('text on every container and chip meets AA, and the disc icon 3:1, in both modes', () => {
    for (const key of FLUENT_COLOR_KEYS) {
      for (const mode of ['light', 'dark'] as const) {
        const { sc, scOn, scC, scCc, scInk } = sectorTones(key, mode);
        const text = mode === 'light' ? '#242424' : '#ffffff';
        expect(contrast(scInk, scC), `${key} ${mode} ink on container`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(scInk, scCc), `${key} ${mode} ink on chip`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(text, scC), `${key} ${mode} title on container`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(scOn, sc), `${key} ${mode} icon on disc`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('the stylesheet has a light and a dark rule for every colour, and the neutral fallback', () => {
    const css = sectorToneCss();
    for (const key of FLUENT_COLOR_KEYS) {
      expect(css).toContain(`[data-sc='${key}'] {`);
      expect(css).toContain(`:root[data-mode='dark'] [data-sc='${key}'] {`);
    }
    expect(css).toContain(`[data-sc='neutral'] {`);
    expect(css).toContain(`--sc-ink: ${SHARED_RAMPS.pumpkin.shade30};`);
  });

  it('every sector colour shows as itself on a strip, not the grey fallback', () => {
    for (const color of FLUENT_COLOR_KEYS) {
      const look = sectorLook({ id: 's', owner: 'local', createdAt: '', updatedAt: '', version: 1, name: 'S', color, icon: null, position: 0 });
      expect(look.colorSet).toBe(color);
    }
  });

  it('names each colour in words', () => {
    expect(colourName('hotPink')).toBe('Hot pink');
    expect(colourName('darkRed')).toBe('Dark red');
    expect(colourName('teal')).toBe('Teal');
    expect(new Set(FLUENT_COLOR_KEYS.map(colourName)).size).toBe(49);
  });
});
