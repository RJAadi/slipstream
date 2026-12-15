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

  it('a derived light disc stands out from its own container', () => {
    const approved = new Set(['teal', 'lavender', 'magenta', 'lightGreen', 'berry', 'lightTeal', 'brown', 'forest', 'cyan', 'grape', 'green', 'cornflower', 'gold', 'blue', 'purple']);
    for (const key of FLUENT_COLOR_KEYS.filter((k) => !approved.has(k))) {
      const light = sectorTones(key, 'light');
      expect(contrast(light.sc, light.scC), `${key} light disc on container`).toBeGreaterThanOrEqual(1.5);
    }
    // Yellow's disc steps down a shade
    expect(sectorTones('yellow', 'light').sc).toBe(SHARED_RAMPS.yellow.shade10);
  });

  it('every dark container is its own shade40, as the approved design has them, with shade30 as its chip', () => {
    for (const key of FLUENT_COLOR_KEYS) {
      const dark = sectorTones(key, 'dark');
      const r = SHARED_RAMPS[key];
      // Dark green takes the step above: its shade40 sits on the approved green's
      const [c, cc] = key === 'darkGreen' ? [r.shade30, r.shade20] : [r.shade40, r.shade30];
      expect(dark.scC, `${key} container`).toBe(c);
      if (key !== 'navy') expect(dark.scCc, `${key} chip`).toBe(cc);
    }
  });

  describe('sector colours stay apart', () => {
    // A just-noticeable difference in OKLab, as CSS Color 4 uses
    const JND = 0.02;
    const lab = (hex: string) => {
      const [L, C, H] = hexToOklch(hex);
      const h = (H * Math.PI) / 180;
      return [L, C * Math.cos(h), C * Math.sin(h)];
    };
    const dE = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
    const pairs = FLUENT_COLOR_KEYS.flatMap((a, i) => FLUENT_COLOR_KEYS.slice(i + 1).map((b) => [a, b] as const));

    it('in light, every container and chip is Fluent\'s own tint50 and tint60, so no two sit closer than Fluent has them', () => {
      for (const key of FLUENT_COLOR_KEYS) {
        expect(sectorTones(key, 'light')).toMatchObject({ scC: SHARED_RAMPS[key].tint50, scCc: SHARED_RAMPS[key].tint60 });
      }
    });

    it('in dark, every pair of containers and of chips is at least a JND apart, but for Fluent\'s own neighbours', () => {
      // Pairs Fluent itself has within a JND at these steps; their discs tell them apart. A new pair needs a reason here
      const neighbours: Record<'scC' | 'scCc', string[]> = {
        scC: ['darkOrange/pumpkin', 'darkTeal/steel', 'cornflower/lavender', 'berry/lilac', 'beige/platinum', 'anchor/charcoal'],
        scCc: ['beige/platinum', 'anchor/charcoal'],
      };
      for (const token of ['scC', 'scCc'] as const) {
        const close = pairs
          .filter(([a, b]) => dE(sectorTones(a, 'dark')[token], sectorTones(b, 'dark')[token]) < JND)
          .map(([a, b]) => `${a}/${b}`);
        expect(close, token).toEqual(neighbours[token]);
      }
    });

    it('keeps Fluent\'s darker colours a JND off their lighter neighbours', () => {
      for (const [a, b] of [['darkTeal', 'lightTeal'], ['plum', 'hotPink'], ['anchor', 'platinum'], ['navy', 'cornflower'], ['darkBlue', 'blue'], ['darkRed', 'red'], ['darkGreen', 'green']] as const) {
        expect(dE(sectorTones(a, 'dark').scC, sectorTones(b, 'dark').scC), `${a} / ${b}`).toBeGreaterThanOrEqual(JND);
      }
    });
  });

  it('dark navy is the deep one of the blues: its own shade40, darker than blue and cornflower, with a chip no brighter than blue\'s', () => {
    const navy = sectorTones('navy', 'dark');
    const blue = sectorTones('blue', 'dark');
    const cornflower = sectorTones('cornflower', 'dark');
    const L = (hex: string) => hexToOklch(hex)[0];
    expect(navy.scC).toBe(SHARED_RAMPS.navy.shade40);
    expect(L(navy.scC)).toBeLessThan(L(blue.scC) - 0.05);
    expect(L(navy.scC)).toBeLessThan(L(cornflower.scC) - 0.05);
    // Its chip is shade30 held at the approved blue chip's lightness and chroma (OKLCH, to the 8-bit rounding), in navy's hue
    const [cL, cC, cH] = hexToOklch(navy.scCc);
    const [bL, bC] = hexToOklch(blue.scCc);
    expect(cL).toBeLessThanOrEqual(bL + 0.002);
    expect(cC).toBeLessThanOrEqual(bC + 0.002);
    expect(Math.abs(cH - hexToOklch(SHARED_RAMPS.navy.shade30)[2])).toBeLessThan(3);
    // Ink reads at AA on both; cornflower and the disc are as they were
    expect(contrast(navy.scInk, navy.scC)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(navy.scInk, navy.scCc)).toBeGreaterThanOrEqual(4.5);
    expect(cornflower).toEqual({ sc: '#4f6bed', scOn: '#ffffff', scC: '#182047', scCc: '#2c3c85', scInk: '#c8d1fa' });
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
