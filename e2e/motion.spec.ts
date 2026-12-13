/**
 * Settings → Motion is one switch for the whole page, whatever the OS asks:
 * "full" animates under an OS reduce setting, "reduced" stills the page when
 * the OS asks for nothing, and "system" follows the OS, also as it changes.
 * Measured from what runs: the pulses, the bell, the snackbar, the strip's
 * lift, the card's explode, a popover and a Settings switch.
 */

import { test, expect, openBoard, strip, settled, type Api } from './fixtures.ts';
import type { Page } from '@playwright/test';

type Motion = 'system' | 'full' | 'reduced';

async function motionIs(api: Api, motion: Motion) {
  await api.patch('/api/settings', { display: { motion } });
}

/** What moves on the page, read from the running animations and the computed transitions. */
async function measure(page: Page) {
  const out: Record<string, string | number | boolean> = {};
  out.root = (await page.locator('html').getAttribute('data-motion')) ?? 'none';
  out.pulses = await page.evaluate(
    () => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity && (a.effect as KeyframeEffect).target?.closest?.('.task')).length > 0
  );
  // A fired alarm is waiting (the demo has one): the bell swings, or only takes the alert colour
  out.bell = await page.locator('.topbar .bell').evaluate((b) => (getComputedStyle(b).animationName === 'none' ? 'still' : 'swings'));
  // The snackbar stays in the page (a live region) between messages
  out.snackbar = await page.locator('.snackbar').evaluate((s) => getComputedStyle(s).transitionDuration);

  // The lift (its rule, read off the strip), then the explode of its card
  const title = 'Standup notes';
  out.lift = await strip(page, title).evaluate((t) => {
    t.classList.add('is-lifting');
    const duration = getComputedStyle(t).transitionDuration.split(', ')[0];
    t.classList.remove('is-lifting');
    return duration;
  });
  await strip(page, title).locator('.t-hit').click();
  await page.locator('.xo:not(.is-pending)').waitFor();
  out.explode = await page.evaluate(() => {
    const ends = document.getAnimations().map((a) => Number(a.effect?.getComputedTiming().endTime) || 0).filter((t) => Number.isFinite(t));
    return Math.round(Math.max(0, ...ends)) > 300 ? 'explode' : 'fade';
  });
  await settled(page);

  // A popover inside the card
  await page.locator('.xo').getByRole('button', { name: /Change ETA$/ }).click();
  out.popover = await page.locator('.pop').first().evaluate((p) => getComputedStyle(p).animationDuration);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.xo')).toHaveCount(0);

  // A switch in Settings
  await page.goto('/#/settings/behaviour');
  out.switch = await page.locator('.st-sheet .sw-handle').first().evaluate((h) => getComputedStyle(h).transitionDuration.split(', ')[0]);
  return out;
}

const FULL = { root: 'full', pulses: true, bell: 'swings', snackbar: '0.3s, 0.2s', lift: '0.3s', explode: 'explode', popover: '0.2s', switch: '0.2s' };
const STILL = { root: 'reduced', pulses: false, bell: 'still', snackbar: '0.001s', lift: '0.001s', explode: 'fade', popover: '0.001s', switch: '0s' };

test.describe('Settings → Motion', () => {
  test.beforeEach(async ({ api }) => {
    await api.loadDemo();
  });

  test('"Full" animates even when the OS asks for reduced motion', async ({ page, api }) => {
    await motionIs(api, 'full');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openBoard(page);
    expect(await measure(page)).toEqual(FULL);
  });

  test('"Reduced" stills the page even when the OS asks for nothing', async ({ page, api }) => {
    await motionIs(api, 'reduced');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openBoard(page);
    expect(await measure(page)).toEqual(STILL);
  });

  test('"System" follows the OS both ways, and as it changes', async ({ page, api }) => {
    await motionIs(api, 'system');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openBoard(page);
    expect(await measure(page)).toEqual(STILL);

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
    await openBoard(page);
    expect(await measure(page)).toEqual(FULL);
  });
});
