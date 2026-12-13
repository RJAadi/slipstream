/**
 * The card's head (its sector button, the board and times, More and Close)
 * stays in view as a long card scrolls, as the footer does at the other end,
 * with a rule under it once there is card scrolled away above.
 */

import type { Page } from '@playwright/test';
import { test, expect, openBoard, strip, settled } from './fixtures.ts';

// Short enough that this card scrolls at rest
test.use({ viewport: { width: 1440, height: 700 } });

/** Where the head's controls are, and whether each is the control drawn at its own centre (nothing covers it). */
async function head(page: Page) {
  return page.locator('.xo-card').evaluate((card) => {
    const at = (el: Element) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { x: Math.round(r.x), y: Math.round(r.y), shown: !!top && (top === el || el.contains(top)) };
    };
    const shadow = getComputedStyle(card.querySelector('.x-head')!).boxShadow;
    return {
      sector: at(card.querySelector('.x-av')!),
      more: at(card.querySelector('[aria-label="More task actions"]')!),
      close: at(card.querySelector('[aria-label="Close"]')!),
      rule: shadow !== 'none',
    };
  });
}

test('the card head, with Close, stays in view as a long card scrolls, with a rule under it', async ({ page, api }) => {
  await api.loadDemo();
  await openBoard(page);
  await strip(page, 'Renew infra certificates').locator('.t-hit').click();
  await expect(page.locator('.xo:not(.is-pending) .xo-card')).toBeVisible();
  await settled(page);

  const card = page.locator('.xo-card');
  expect(await card.evaluate((c) => c.scrollHeight - c.clientHeight)).toBeGreaterThan(40);
  const rest = await head(page);
  expect(rest).toMatchObject({ sector: { shown: true }, more: { shown: true }, close: { shown: true }, rule: false });

  // Scrolled to the end: every control of the head where it was, uncovered, and the rule under it
  await card.evaluate((c) => (c.scrollTop = c.scrollHeight));
  await expect.poll(() => head(page)).toEqual({ ...rest, rule: true });

  // Close still closes it from there
  await page.locator('.xo').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.xo')).toHaveCount(0);
});
