/**
 * Apply the theme and the text scale to the document root. Density and
 * motion are read where they apply (`data-density`, `data-motion`).
 */

import type { Settings } from '@slipstream/shared';
import { redrawBadge } from '../notify/badge.ts';
import { NEUTRALS, STATUS_COLORS } from './fluent.ts';
import { getPreset } from './presets.ts';
import { rolesFor } from './roles.ts';

/** What was applied last, for the OS switching light and dark under `auto`. */
let last: { theme: Settings['theme']; display: Settings['display'] } | null = null;
let osScheme: MediaQueryList | null = null;

/** Under `auto`, follow the OS: one listener, which applies whatever was applied last. */
function followOsScheme(): void {
  if (osScheme) return;
  osScheme = window.matchMedia('(prefers-color-scheme: dark)');
  osScheme.addEventListener('change', () => {
    if (last?.theme.mode === 'auto') applyTheme(last.theme, last.display);
  });
}

/**
 * Apply theme based on settings
 */
export function applyTheme(theme: Settings['theme'], display: Settings['display']): void {
  const root = document.documentElement;
  last = { theme, display };

  // Text scale: every font size and line height is a multiple of --text-scale (the layout around them stays put)
  root.style.setProperty('--text-scale', String(display.textScale || 1));

  // Get the preset ramp
  const preset = getPreset(theme.preset, theme.customKey ?? undefined);

  // Determine effective mode
  let mode: 'light' | 'dark' = theme.mode === 'auto'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    : theme.mode;

  // Generate M3 roles
  const roles = rolesFor(preset.ramp, NEUTRALS, mode, theme.highContrast);

  // Apply M3 role variables
  for (const [key, value] of Object.entries(roles)) {
    root.style.setProperty(key, value);
  }

  // Apply livery, mode and contrast data attributes for CSS selectors
  root.dataset.livery = theme.preset;
  root.dataset.mode = mode;
  root.dataset.contrast = theme.highContrast ? 'high' : 'normal';

  // Page background uses ramp[160] in light, color-mix in dark
  if (mode === 'light') {
    root.style.setProperty('--page', preset.ramp[160]);
  } else {
    // Dark page: color-mix(primary 5%, #121212)
    root.style.setProperty('--page', `color-mix(in srgb, ${preset.ramp[100]} 5%, #121212)`);
  }

  // Board/card/menu backgrounds
  if (mode === 'light') {
    root.style.setProperty('--board-bg', '#ffffff');
    root.style.setProperty('--card-bg', '#ffffff');
    root.style.setProperty('--menu-bg', '#ffffff');
    root.style.setProperty('--sb-rail-bg', 'rgba(255, 255, 255, 0.7)');
  } else {
    root.style.setProperty('--board-bg', `color-mix(in srgb, ${preset.ramp[100]} 7%, #1c1c1c)`);
    root.style.setProperty('--card-bg', `color-mix(in srgb, ${preset.ramp[100]} 8%, #262626)`);
    root.style.setProperty('--menu-bg', `color-mix(in srgb, ${preset.ramp[100]} 8%, #262626)`);
    root.style.setProperty('--sb-rail-bg', `color-mix(in srgb, ${preset.ramp[100]} 6%, rgba(255, 255, 255, 0.05))`);
  }

  // Status colors (time-state family)
  const { darkOrange, marigold, red, green } = STATUS_COLORS;
  if (mode === 'light') {
    root.style.setProperty('--due-bg', darkOrange.tint50);
    root.style.setProperty('--due-fg', darkOrange.shade30);
    root.style.setProperty('--due-ring', darkOrange.primary);
    root.style.setProperty('--rem-bg', marigold.primary);
    root.style.setProperty('--rem-fg', marigold.shade50);
    root.style.setProperty('--rem-icon', darkOrange.shade20);
    root.style.setProperty('--over-bg', red.primary);
    root.style.setProperty('--over-fg', '#ffffff');
    root.style.setProperty('--over-ring', red.primary);
    root.style.setProperty('--over-text', red.shade20);
    root.style.setProperty('--ok-bg', green.tint50);
    root.style.setProperty('--ok-fg', green.shade30);
  } else {
    root.style.setProperty('--due-bg', darkOrange.shade30);
    root.style.setProperty('--due-fg', darkOrange.tint50);
    root.style.setProperty('--due-ring', darkOrange.tint20);
    root.style.setProperty('--rem-bg', marigold.tint10);
    root.style.setProperty('--rem-fg', marigold.shade50);
    root.style.setProperty('--rem-icon', darkOrange.tint30);
    root.style.setProperty('--over-bg', red.primary);
    root.style.setProperty('--over-fg', '#ffffff');
    root.style.setProperty('--over-ring', red.tint20);
    root.style.setProperty('--over-text', red.tint30);
    root.style.setProperty('--ok-bg', green.shade30);
    root.style.setProperty('--ok-fg', green.tint40);
  }

  // Elevation shadows (doubled alpha in dark mode)
  const shadowAlpha = mode === 'light' ? [0.12, 0.14] : [0.24, 0.28];
  root.style.setProperty('--elev-1', `0 0 2px rgba(0,0,0,${shadowAlpha[0]}), 0 1px 2px rgba(0,0,0,${shadowAlpha[1]})`);
  root.style.setProperty('--elev-2', `0 0 2px rgba(0,0,0,${shadowAlpha[0]}), 0 2px 4px rgba(0,0,0,${shadowAlpha[1]})`);
  root.style.setProperty('--elev-3', `0 0 2px rgba(0,0,0,${shadowAlpha[0]}), 0 4px 8px rgba(0,0,0,${shadowAlpha[1]})`);
  root.style.setProperty('--elev-4', `0 0 2px rgba(0,0,0,${shadowAlpha[0]}), 0 8px 16px rgba(0,0,0,${shadowAlpha[1]})`);
  root.style.setProperty('--elev-5', `0 0 8px rgba(0,0,0,${shadowAlpha[0]}), 0 14px 28px rgba(0,0,0,${shadowAlpha[1]})`);
  // The same ramp as filters, for morphing shells (they follow the animated clip-path): Level 4 and the card's
  root.style.setProperty('--drop-4', `drop-shadow(0 0 2px rgba(0,0,0,${shadowAlpha[0]})) drop-shadow(0 8px 16px rgba(0,0,0,${shadowAlpha[1]}))`);
  root.style.setProperty('--drop-28', `drop-shadow(0 0 8px rgba(0,0,0,${shadowAlpha[0]})) drop-shadow(0 14px 28px rgba(0,0,0,${shadowAlpha[1]}))`);

  // The tab badge draws the mark in primary: it follows the theme
  redrawBadge();

  if (theme.mode === 'auto') followOsScheme();
}
