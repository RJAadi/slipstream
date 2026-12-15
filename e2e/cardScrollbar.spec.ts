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

interface Span {
  top: number;
  bottom: number;
}

interface TileFrame extends Span {
  k: string;
  opacity: number;
}

/**
 * Close the open card and read the collapse at `times` ms: once it has begun,
 * every animation in the overlay is paused, then set to each time in turn. For
 * each tile, its opacity and its box less the top and bottom its clip-path cuts
 * off. Also returns, at rest, the opaque bands (the scrolled head, the footer)
 * and each tile's box.
 */
async function closeAndReadFrames(page: Page, times: number[]) {
  await page.evaluate((times) => {
    const w = window as unknown as { collapse: unknown };
    w.collapse = null;
    const card = document.querySelector<HTMLElement>('.xo-card')!;
    const overlay = card.closest('.xo')!;
    const span = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    };
    const bands = Array.from(card.querySelectorAll('[data-chrome]'))
      .filter((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)')
      .map(span);
    const atRest = Array.from(card.querySelectorAll<HTMLElement>('.tile[data-k]')).map((t) => ({ k: t.dataset.k!, ...span(t) }));
    const read = () =>
      Array.from(card.querySelectorAll<HTMLElement>('.tile[data-k]')).map((t) => {
        const cs = getComputedStyle(t);
        // inset(top [right [bottom [left]]] round …): the bottom defaults to the top
        const m = /^inset\(([^)]*?)(?: round|\))/.exec(cs.clipPath);
        const v = m ? m[1].trim().split(/\s+/).map((x) => parseFloat(x)) : [0];
        const { top, bottom } = span(t);
        return { k: t.dataset.k!, opacity: +cs.opacity, top: top + v[0], bottom: bottom - (v[2] ?? v[0]) };
      });
    // The collapse has begun once the shell morphs (a settled card has no animations of its own; other
    // transitions, such as the focus ring leaving, may start a frame earlier)
    const surface = overlay.querySelector('.xo-surface')!;
    const tick = () => {
      if (!surface.getAnimations().length) {
        requestAnimationFrame(tick);
        return;
      }
      const anims = overlay.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
      // Once the reversed moves have taken their rate, time t of the collapse is endTime − t for them and t
      // for the fade-outs, however many frames have gone by since
      void Promise.all(anims.map((a) => a.ready)).then(() => {
        for (const a of anims) a.pause();
        const at = (a: Animation, t: number) => (a.playbackRate < 0 ? Number(a.effect!.getComputedTiming().endTime) - t : t);
        const frames = times.map((t) => {
          for (const a of anims) a.currentTime = at(a, t);
          return read();
        });
        for (const a of anims) a.play();
        w.collapse = { bands, atRest, frames };
      });
    };
    requestAnimationFrame(tick);
  }, times);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => (window as unknown as { collapse: unknown }).collapse !== null);
  const collapse = await page.evaluate(
    () => (window as unknown as { collapse: { bands: Span[]; atRest: (Span & { k: string })[]; frames: TileFrame[][] } }).collapse
  );
  await expect(page.locator('.xo')).toHaveCount(0);
  return collapse;
}

for (const at of ['scrolled to the bottom', 'at the top'] as const) {
  test(`collapsing a card ${at}, no tile shows through the head or footer band as it fades`, async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    await strip(page, 'Renew infra certificates').locator('.t-hit').click();
    await expect(page.locator('.xo:not(.is-pending) .xo-card')).toBeVisible();
    await settled(page);
    if (at === 'scrolled to the bottom') await page.locator('.xo-card').evaluate((card) => (card.scrollTop = card.scrollHeight));
    await settled(page);
    const times = [0, 60, 105, 200];
    const { bands, atRest, frames } = await closeAndReadFrames(page, times);

    // Scrolled down, the head takes a fill; the footer always has one
    expect(bands).toHaveLength(at === 'at the top' ? 1 : 2);
    const under = (t: Span) => Math.max(0, ...bands.map((b) => Math.min(t.bottom, b.bottom) - Math.max(t.top, b.top)));
    // At rest some tile is partly under a band (else this proves nothing)
    const covered = atRest.filter((t) => under(t) > 1.5);
    expect(covered.some((t) => under(t) < t.bottom - t.top - 1.5)).toBe(true);

    for (const [i, time] of times.entries()) {
      for (const t of frames[i].filter((f) => covered.some((c) => c.k === f.k))) {
        const shows = t.opacity > 0 && t.bottom > t.top;
        // While the bands fade, what shows of a tile that was under one stays off them (but for a sub-pixel)
        if (time <= 105 && shows) expect(under(t), `${t.k} at ${time} ms`).toBeLessThanOrEqual(1.5);
      }
    }
    // The frames are the collapse's own: by 200 ms the travelling tiles are well on their way
    expect(frames.at(-1)!.some((t, i) => Math.abs(t.top - frames[0][i].top) > 20)).toBe(true);
    // A tile none of which showed at rest is hidden at once and stays hidden
    const hidden = frames[0].filter((t) => t.opacity === 0).map((t) => t.k);
    for (const k of hidden) expect(frames.at(-1)!.find((t) => t.k === k)!.opacity, `${k} at 200 ms`).toBe(0);
  });
}
