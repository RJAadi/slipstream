/**
 * The Settings sheet keeps the focus. Escape closes it. Focus that falls out
 * of it onto the page (the button it was on went disabled while its action
 * ran, as Back up now and a restore do, or went away) comes back to the
 * sheet, so the keys stay in it and none reaches the board behind.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import { router } from '../src/lib/router.svelte.ts';
import SettingsSheet from '../src/settings/SettingsSheet.svelte';
import ConfirmHost from '../src/ui/ConfirmHost.svelte';
import { confirms } from '../src/ui/confirm.svelte.ts';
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
/** The top bar's Settings button, which the focus goes back to on closing. */
let settingsButton: HTMLButtonElement;

beforeEach(async () => {
  time = new TimeStore(0);
  settingsButton = document.body.appendChild(document.createElement('button'));
  router.navigate({ name: 'settings', section: 'behaviour' });
  await new Promise((r) => setTimeout(r, 0));
  render(SettingsSheet, { props: { state: new AppState(boardsBootstrap()), time, reduced: true, returnFocus: settingsButton } });
  await tick();
});

afterEach(() => {
  confirms.current?.answer(false);
  time.stop();
  router.navigate({ name: 'board' });
  document.body.innerHTML = '';
});

const sheet = () => screen.getByRole('dialog', { name: 'Settings' });
const closeButton = () => screen.getByRole('button', { name: 'Close settings' });
const settle = () => new Promise((r) => setTimeout(r, 0));
const press = (target: EventTarget, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('the Settings sheet', () => {
  it('closes on Escape inside it, and the focus goes to the Settings button', async () => {
    closeButton().focus();
    press(closeButton(), 'Escape');
    await settle();
    expect(router.route.name).toBe('board');
    expect(document.activeElement).toBe(settingsButton);
  });

  it('takes back the focus that falls out of it onto the page, and Escape then closes it', async () => {
    closeButton().focus();
    // What the browser does when the focused button goes disabled or is removed: focusout, and the focus is on <body>
    closeButton().blur();
    expect(document.activeElement).toBe(document.body);
    await settle();
    expect(document.activeElement).toBe(sheet());

    press(document.activeElement!, 'Escape');
    await settle();
    expect(router.route.name).toBe('board');
  });

  it('leaves the focus alone when it moves on to another control in the sheet', async () => {
    const link = screen.getByRole('link', { name: /Appearance/ });
    closeButton().focus();
    link.focus();
    await settle();
    expect(document.activeElement).toBe(link);
  });

  it('leaves the focus alone when it falls out of a confirm dialog open above it', async () => {
    render(ConfirmHost);
    void confirms.ask({ title: 'Restore this backup?', message: 'It replaces everything.', confirmLabel: 'Restore' });
    await settle();
    const dialog = screen.getByRole('alertdialog', { name: 'Restore this backup?' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancel);
    // A press on the dialog's own surface (not a control) blurs the button: focus is on <body>, but the dialog is the top layer
    cancel.blur();
    await settle();
    expect(document.activeElement).not.toBe(sheet());
    expect(dialog.isConnected).toBe(true);
  });

  it('takes the keys back when the focus is on <body> with no focusout (the control was removed)', async () => {
    const onBoard = vi.fn();
    window.addEventListener('keydown', onBoard);
    try {
      const gone = sheet().appendChild(document.createElement('button'));
      gone.focus();
      gone.remove();
      await settle();
      expect(document.activeElement).toBe(document.body);

      // A board shortcut pressed now is the sheet's: the focus comes back to it, and the board behind never sees the key
      press(document.body, 'j');
      expect(document.activeElement).toBe(sheet());
      expect(onBoard).not.toHaveBeenCalled();

      // And Escape from there closes Settings
      const again = sheet().appendChild(document.createElement('button'));
      again.focus();
      again.remove();
      await settle();
      press(document.body, 'Escape');
      await settle();
      expect(router.route.name).toBe('board');
      expect(onBoard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', onBoard);
    }
  });

  it('moves the focus ring to the new section in the rail when the section changes from the rail', async () => {
    const behaviour = screen.getByRole('link', { name: /Behaviour/ });
    expect(document.activeElement).toBe(behaviour);
    router.navigate({ name: 'settings', section: 'appearance' });
    await settle();
    await tick();
    const appearance = screen.getByRole('link', { name: /Appearance/ });
    expect(appearance.getAttribute('aria-current')).toBe('page');
    expect(document.activeElement).toBe(appearance);
  });

  it('leaves the focus where it is when the section changes and the focus is not in the rail', async () => {
    closeButton().focus();
    router.navigate({ name: 'settings', section: 'appearance' });
    await settle();
    await tick();
    expect(document.activeElement).toBe(closeButton());
  });
});
