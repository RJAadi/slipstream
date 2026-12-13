/**
 * Bootstrap the Slipstream web app
 */

import './app.css';
import { mount } from 'svelte';
import { DEFAULT_SETTINGS } from '@slipstream/shared';
import iconSprite from './assets/icons/material-symbols.svg?raw';
import { applyTheme } from './theme/apply.ts';
import { applyMotion } from './motion/motion.svelte.ts';
import { installSectorTones } from './theme/sectors.ts';
import App from './app/App.svelte';

// The icon sprite is bundled and inlined before the first render, so every
// <use href="#i-…"> resolves immediately and nothing is fetched at runtime.
document.body.insertAdjacentHTML('afterbegin', iconSprite);

// The sector colours' tonal sets, and the default theme, before mounting to avoid FOUC
installSectorTones();
applyTheme(DEFAULT_SETTINGS.theme, DEFAULT_SETTINGS.display);
applyMotion(DEFAULT_SETTINGS.display.motion);

const app = mount(App, {
  target: document.getElementById('app')!,
});

export default app;
