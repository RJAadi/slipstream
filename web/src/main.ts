/**
 * Bootstrap the Slipstream web app
 */

import './app.css';
import { mount } from 'svelte';
import App from './app/App.svelte';

const app = mount(App, {
  target: document.getElementById('app')!,
});

export default app;
