/**
 * The Settings sheet's keys: Escape closes it, also when the focus fell out
 * of it onto the page (the button it was on went disabled while its action
 * ran, as Back up now and a restore do), and Tab then goes back into it.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import { router } from '../src/lib/router.svelte.ts';
import SettingsSheet from '../src/settings/SettingsSheet.svelte';
import { boardsBootstrap } from './fixtures/boards.ts';

beforeAll(() => {
  // jsdom has no Web Animations (the sheet's transitions) and lays nothing out
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {}, onfinish: null }) as unknown as Animation);
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get(this: HTMLElement) {
      return this.parentElement;
    },
  });
});

let time: TimeStore;

beforeEach(async () => {
  time = new TimeStore(0);
  router.navigate({ name: 'settings', section: 'behaviour' });
  await new Promise((r) => setTimeout(r, 0));
  render(SettingsSheet, { props: { state: new AppState(boardsBootstrap()), time, reduced: true, returnFocus: null } });
  await tick();
});

afterEach(() => {
  time.stop();
  router.navigate({ name: 'board' });
  document.body.innerHTML = '';
});

const sheet = () => screen.getByRole('dialog', { name: 'Settings' });
const hashChanged = () => new Promise((r) => setTimeout(r, 0));
const press = (target: EventTarget, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('the Settings sheet', () => {
  it('closes on Escape inside it', async () => {
    sheet().focus();
    press(sheet(), 'Escape');
    await hashChanged();
    expect(router.route.name).toBe('board');
  });

  it('closes on Escape when the focus fell out of it onto the page', async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    press(document.body, 'Escape');
    await hashChanged();
    expect(router.route.name).toBe('board');
  });

  it('takes Tab back inside when the focus fell out of it', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    press(document.body, 'Tab');
    expect(sheet().contains(document.activeElement)).toBe(true);
  });
});
