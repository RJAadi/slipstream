/**
 * Bootstrap the Slipstream web app
 */

import './app.css';
import { mount } from 'svelte';
import { DEFAULT_SETTINGS } from '@slipstream/shared';
import { applyTheme } from './theme/apply.ts';
import App from './app/App.svelte';

// Apply default theme before mounting to avoid FOUC
applyTheme(DEFAULT_SETTINGS.theme, DEFAULT_SETTINGS.display);

const app = mount(App, {
  target: document.getElementById('app')!,
});

export default app;
