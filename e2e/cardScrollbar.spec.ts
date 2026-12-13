/**
 * The card's scrollbar through the explode and the collapse, with scrollbars
 * shown as a desktop browser shows them (Playwright hides them by default)
 * and a window short enough that a full card scrolls at rest. A card that
 * scrolls keeps its scrollbar, so its tiles fly to the layout they settle in;
 * a card that fits shows none, even for the frames its flying tiles overflow it.
 */

import type { Page } from '@playwright/test';
import { test, expect, openBoard, strip, boardEl, settled } from './fixtures.ts';

test.use({ viewport: { width: 1440, height: 700 }, launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

interface Frame {
  /** Finite animations running in the overlay: the card is in flight. */
  running: number;
  /** The card's inner width, and the width its scrollbar takes. */
  width: number;
  scrollbar: number;
  /** How far the content overflows the card box. */
  overflow: number;
  /** Each tile's layout box (offsetLeft, offsetTop, offsetWidth), by its key. */
  tiles: Record<string, [number, number, number]>;
}

/** Record the card, every frame, until `stopFrames`. */
async function recordFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { cardFrames: Frame[]; recording: boolean };
    w.cardFrames = [];
    w.recording = true;
    const tick = () => {
      const card = document.querySelector<HTMLElement>('.xo:not(.is-pending) .xo-card');
      if (card) {
        const running = card
          .closest('.xo')!
          .getAnimations({ subtree: true })
          .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).length;
        const tiles: Frame['tiles'] = {};
        for (const t of Array.from(card.querySelectorAll<HTMLElement>('.tile[data-k]'))) tiles[t.dataset.k!] = [t.offsetLeft, t.offsetTop, t.offsetWidth];
        w.cardFrames.push({
          running,
          width: card.clientWidth,
          scrollbar: card.offsetWidth - card.clientWidth,
          overflow: card.scrollHeight - card.clientHeight,
          tiles,
        });
      }
      if (w.recording) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const stopFrames = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { cardFrames: Frame[]; recording: boolean };
    w.recording = false;
    return w.cardFrames;
  });

/** Open a strip's card and close it again: the frames in flight, the card at rest, and the collapse's frames. */
async function openAndClose(page: Page, title: string) {
  await recordFrames(page);
  await strip(page, title).locator('.t-hit').click();
  await expect(page.locator('.xo:not(.is-pending) .xo-card')).toBeVisible();
  await settled(page);
  const opening = await stopFrames(page);
  const rest = await page.locator('.xo-card').evaluate((card: HTMLElement) => ({
    overflow: card.scrollHeight - card.clientHeight,
    width: card.clientWidth,
    scrollbar: card.offsetWidth - card.clientWidth,
  }));
  await recordFrames(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.xo')).toHaveCount(0);
  const closing = await stopFrames(page);
  return { flight: opening.filter((f) => f.running > 0), settledFrame: opening.at(-1)!, rest, closing };
}

test('a card that scrolls at rest keeps its scrollbar and its layout through the explode and the collapse', async ({ page, api }) => {
  await api.loadDemo();
  await openBoard(page);
  const { flight, settledFrame, rest, closing } = await openAndClose(page, 'Renew infra certificates');

  // It scrolls at rest, with a scrollbar showing (else this test would prove nothing)
  expect(rest.overflow).toBeGreaterThan(1);
  expect(rest.scrollbar).toBeGreaterThan(0);

  // In flight: the width it settles at, and on the last frame every tile where it settles
  expect(flight.length).toBeGreaterThan(0);
  expect([...new Set(flight.map((f) => f.width))]).toEqual([rest.width]);
  expect(flight.at(-1)!.tiles).toEqual(settledFrame.tiles);
  // The collapse starts from that layout and keeps it
  expect(closing.length).toBeGreaterThan(0);
  expect([...new Set(closing.map((f) => f.width))]).toEqual([rest.width]);
  expect(closing[0].tiles).toEqual(settledFrame.tiles);
});

test.describe('in a window the card fits', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a card that fits shows no scrollbar while its tiles fly in from a strip below it', async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    // The open Holding stack pushes this strip low, so its tiles fly up into the card
    await boardEl(page, 'Operations').locator('.holding-btn').click();
    await settled(page);
    const { flight, rest, closing } = await openAndClose(page, 'Review the orders migration');

    expect(rest.overflow).toBeLessThanOrEqual(1);
    // The flying tiles do overflow it for a while (else this test would prove nothing), yet no scrollbar shows
    expect(flight.some((f) => f.overflow > 1)).toBe(true);
    expect([...new Set([...flight, ...closing].map((f) => f.scrollbar))]).toEqual([0]);
  });
});
