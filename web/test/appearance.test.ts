import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { contrast } from '../src/theme/ramp.ts';
import { AA, customTheme, keyFromText } from '../src/theme/custom.ts';
import { BRAND_RAMPS } from '../src/theme/fluent.ts';
import { followAppearance, themePreview } from '../src/theme/live.svelte.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { mergeSettings, type SettingsChange } from '../src/lib/settings.ts';
import { boardsBootstrap } from './fixtures/boards.ts';

it('custom key failing AA disables save', () => {
  // Gold: white text on it is far below 4.5:1
  const gold = customTheme('#c19c00');
  expect(contrast(gold.ramp[80], '#ffffff')).toBeLessThan(AA);
  expect(gold.checks.some((c) => !c.pass)).toBe(true);
  expect(gold.saveable).toBe(false);

  // Communication's own key passes every pair, so it can be saved
  const blue = customTheme('#0f6cbd');
  expect(blue.checks.every((c) => c.pass)).toBe(true);
  expect(blue.saveable).toBe(true);
});

describe('custom theme checks', () => {
  it('check each text pair in light and dark with the contrast ratio', () => {
    const { checks } = customTheme('#0f6cbd');
    expect(checks.map((c) => `${c.mode} ${c.label}`)).toEqual([
      'light Text on primary',
      'light Primary text',
      'light Container text',
      'dark Text on primary',
      'dark Primary text',
      'dark Container text',
    ]);
    for (const c of checks) {
      expect(c.ratio).toBeCloseTo(contrast(c.fg, c.bg), 5);
      expect(c.pass).toBe(c.ratio >= AA);
    }
  });

  it('reads a hex key as #rrggbb, with or without #, and refuses anything else', () => {
    expect(keyFromText('#0F6CBD')).toBe('#0f6cbd');
    expect(keyFromText(' 0f6cbd ')).toBe('#0f6cbd');
    expect(keyFromText('#abc')).toBe('#aabbcc');
    expect(keyFromText('blue')).toBeNull();
    expect(keyFromText('#12345')).toBeNull();
  });
});

describe('the page follows the appearance settings (carry 6)', () => {
  const root = document.documentElement;
  const primary = () => root.style.getPropertyValue('--md-sys-color-primary');

  beforeEach(() => {
    // jsdom has no matchMedia: the OS is in light mode
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    themePreview.theme = null;
  });

  it('a settings event from another tab re-applies the theme, mode, contrast and text scale at once', () => {
    const app = new AppState(boardsBootstrap());
    const stop = followAppearance(app);
    flushSync();
    expect([root.dataset.livery, root.dataset.mode, root.dataset.contrast]).toEqual(['communication', 'light', 'normal']);
    expect(primary()).toBe(BRAND_RAMPS.communication[80]);

    const next = (change: SettingsChange) => app.apply({ type: 'settings', data: mergeSettings(app.settings, change) });

    next({ theme: { preset: 'berry', mode: 'dark' } });
    flushSync();
    expect([root.dataset.livery, root.dataset.mode]).toEqual(['berry', 'dark']);
    expect(primary()).toBe(BRAND_RAMPS.berry[100]);

    next({ theme: { preset: 'custom', customKey: '#0f6cbd', mode: 'light' } });
    flushSync();
    expect(root.dataset.livery).toBe('custom');
    expect(primary()).toBe('#0f6cbd');

    next({ theme: { highContrast: true } });
    flushSync();
    expect(root.dataset.contrast).toBe('high');

    // Text scale sizes the text, not the page (a zoomed page would put the card and menus off their marks)
    next({ display: { textScale: 1.25 } });
    flushSync();
    expect(root.style.getPropertyValue('--text-scale')).toBe('1.25');
    expect(root.style.zoom ?? '').toBe('');
    next({ display: { textScale: 1 } });
    flushSync();
    expect(root.style.getPropertyValue('--text-scale')).toBe('1');

    stop();
  });

  it('shows the Appearance preview over the saved theme, and the saved theme again once it goes', () => {
    const app = new AppState(boardsBootstrap());
    const stop = followAppearance(app);
    flushSync();
    themePreview.theme = { ...app.settings.theme, preset: 'custom', customKey: '#037679' };
    flushSync();
    expect(primary()).toBe('#037679');
    themePreview.theme = null;
    flushSync();
    expect(primary()).toBe(BRAND_RAMPS.communication[80]);
    stop();
  });
});
