/**
 * The board switcher: when the main boards don't all fit side by side (a
 * portrait monitor gets two columns), a row of chips above them names each
 * one with its task count, marks the ones in view and the ones that need
 * attention, and brings a board into view on a click, `[` / `]` or Shift+1–9.
 */

import type { Page } from '@playwright/test';
import { test, expect, openBoard, strip, tucked, iso, escapeRe, type Api } from './fixtures.ts';

const nav = (page: Page) => page.locator('nav.bsw');
const chip = (page: Page, name: string) =>
  nav(page).locator('.bsw-chip').filter({ has: page.locator('.bsw-label', { hasText: new RegExp(`^${escapeRe(name)}$`) }) });
const labels = (page: Page) => nav(page).locator('.bsw-chip .bsw-label');
const scrollLeft = (page: Page) => page.locator('.boards').evaluate((row) => row.scrollLeft);

/** The main board's rect lies inside the row's (once a smooth scroll has settled). */
async function fullyInRow(page: Page, name: string): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate((n) => {
        const row = document.querySelector('.boards')!;
        const board = Array.from(row.querySelectorAll(':scope > section.board')).find((b) => b.querySelector('.bh-name')?.textContent?.trim() === n);
        if (!board) return false;
        const r = row.getBoundingClientRect();
        const b = board.getBoundingClientRect();
        return b.left >= r.left - 1 && b.right <= r.right + 1;
      }, name)
    )
    .toBe(true);
}

/** The name of the board the focused element is in. */
const focusedBoard = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest('section.board')?.querySelector('.bh-name')?.textContent?.trim() ?? null);

async function rename(api: Api, name: string, to: string): Promise<void> {
  const board = await api.board(name);
  await api.patch(`/api/boards/${board.id}`, { version: board.version, name: to });
}

for (const viewport of [
  { width: 1080, height: 1920 },
  { width: 900, height: 1440 },
]) {
  test.describe(`at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test('lists the main boards in order, and no standby board', async ({ page, api }) => {
      await api.loadDemo();
      await openBoard(page);
      await expect(labels(page)).toHaveText(['Operations', 'Home', 'Learning']);
      await expect(nav(page)).toHaveAttribute('data-mode', 'names');
      await expect(nav(page)).toHaveAttribute('aria-label', 'Boards');
    });

    test('the last chip brings its board fully into view', async ({ page, api }) => {
      await api.loadDemo();
      await openBoard(page);
      await expect(chip(page, 'Learning')).not.toHaveAttribute('data-seen');
      await chip(page, 'Learning').click();
      await fullyInRow(page, 'Learning');
      await expect(chip(page, 'Learning')).toHaveAttribute('data-seen', '');
      await expect(chip(page, 'Operations')).not.toHaveAttribute('data-seen');
      await expect(chip(page, 'Learning')).toHaveAttribute('aria-label', /^Learning, \d+ tasks?, in view/);
    });

    test('the in-view highlight follows a manual scroll', async ({ page, api }) => {
      await api.loadDemo();
      await openBoard(page);
      await chip(page, 'Learning').click();
      await fullyInRow(page, 'Learning');
      await page.locator('.boards').evaluate((row) => row.scrollTo({ left: 0, behavior: 'instant' }));
      await expect(chip(page, 'Operations')).toHaveAttribute('data-seen', '');
      await expect(chip(page, 'Home')).toHaveAttribute('data-seen', '');
      await expect(chip(page, 'Learning')).not.toHaveAttribute('data-seen');
    });

    test('Shift+digit and [ ] move between boards, but not with a card open or while typing', async ({ page, api }) => {
      await api.loadDemo();
      await openBoard(page);
      await page.keyboard.press('Shift+Digit3');
      await fullyInRow(page, 'Learning');
      await page.keyboard.press('Shift+Digit1');
      await fullyInRow(page, 'Operations');
      await page.keyboard.press('BracketRight');
      await fullyInRow(page, 'Learning');
      await page.keyboard.press('BracketLeft');
      await fullyInRow(page, 'Operations');

      await strip(page, 'Standup notes').locator('.t-hit').click();
      await expect(page.locator('.xo:not(.is-pending) .xo-card')).toBeVisible();
      await page.keyboard.press('Shift+Digit3');
      await page.waitForTimeout(400);
      expect(await scrollLeft(page)).toBe(0);
      await page.keyboard.press('Escape');
      await expect(page.locator('.xo')).toHaveCount(0);

      await page.getByPlaceholder('Search tasks').click();
      await page.keyboard.press('Shift+Digit3');
      await page.waitForTimeout(400);
      expect(await scrollLeft(page)).toBe(0);
    });

    test('a key jump takes the focus along when the focused board scrolls away', async ({ page, api }) => {
      await api.loadDemo();
      await openBoard(page);
      await strip(page, 'Standup notes').locator('.t-hit').focus();
      await page.keyboard.press('Shift+Digit3');
      await fullyInRow(page, 'Learning');
      expect(await focusedBoard(page)).toBe('Learning');
    });

    test('j from a chip goes on to its board', async ({ page, api }) => {
      await api.loadDemo();
      await openBoard(page);
      await chip(page, 'Learning').click();
      await fullyInRow(page, 'Learning');
      await page.keyboard.press('j');
      expect(await focusedBoard(page)).toBe('Learning');
      await page.waitForTimeout(400);
      await fullyInRow(page, 'Learning');
    });

    test('a chip shows an overdue task on a board out of view', async ({ page, api }) => {
      await api.loadDemo();
      const learning = await api.board('Learning');
      await api.createTask(learning.id, 'Overdue check', { eta: iso(Date.now() - 10 * 60_000) });
      await openBoard(page);
      await expect(chip(page, 'Learning')).toHaveAttribute('data-level', '3');
      await expect(chip(page, 'Learning')).toHaveAttribute('aria-label', /out of view, something is overdue$/);
    });
  });
}

test.describe('at 1080×1920, more cases', () => {
  test.use({ viewport: { width: 1080, height: 1920 } });

  test('the row stays through a scroll between boards', async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    await page.evaluate(() => {
      const w = window as unknown as { __gone: number; __run: boolean };
      w.__gone = 0;
      w.__run = true;
      const tick = () => {
        if (!document.querySelector('nav.bsw')) w.__gone++;
        if (w.__run) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await chip(page, 'Learning').click();
    await fullyInRow(page, 'Learning');
    await chip(page, 'Operations').click();
    await fullyInRow(page, 'Operations');
    const gone = await page.evaluate(() => {
      const w = window as unknown as { __gone: number; __run: boolean };
      w.__run = false;
      return w.__gone;
    });
    expect(gone).toBe(0);
  });

  test('two quick steps move two boards', async ({ page, api }) => {
    await api.loadDemo();
    await api.post('/api/boards', { name: 'Side projects', placement: 'main', position: 99, sortMode: 'eta', faceFields: [], cardFields: [] });
    await openBoard(page);
    await page.keyboard.press('BracketRight');
    await page.keyboard.press('BracketRight');
    await fullyInRow(page, 'Side projects');
  });

  test('live board changes: the row goes when the boards fit and comes back when they don\'t', async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    await expect(nav(page)).toBeVisible();
    let learning = await api.board('Learning');
    await api.patch(`/api/boards/${learning.id}`, { version: learning.version, placement: 'standby' });
    await expect(nav(page)).toHaveCount(0);
    learning = await api.board('Learning');
    await api.patch(`/api/boards/${learning.id}`, { version: learning.version, placement: 'main' });
    await expect(labels(page)).toHaveText(['Operations', 'Home', 'Learning']);
  });

  test('codes when the names don\'t fit, and a board without one is cut short', async ({ page, api }) => {
    await api.loadDemo();
    await rename(api, 'Operations', 'Operations: incidents, changes and on-call');
    await rename(api, 'Home', 'Home: errands, bills and the garden shed');
    await rename(api, 'Learning', 'Learning: courses, books and conference talks');
    const long = 'Side projects and other things to try out';
    await api.post('/api/boards', { name: long, code: null, placement: 'main', position: 99, sortMode: 'eta', faceFields: [], cardFields: [] });
    await openBoard(page);
    await expect(nav(page)).toHaveAttribute('data-mode', 'codes');
    await expect(labels(page)).toHaveText(['OPS', 'HOM', 'LRN', long]);
    const last = nav(page).locator('.bsw-chip').last();
    expect(await last.locator('.bsw-label').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(last).toHaveAttribute('aria-label', new RegExp(`^${escapeRe(long)}, `));
    // The code a chip shows is in its name, so voice control can say it
    await expect(nav(page).locator('.bsw-chip').first()).toHaveAttribute('aria-label', /^Operations: incidents, changes and on-call \(OPS\), \d+ tasks?, /);
  });

  test('j after a click that leaves focus where it was (Safari and Firefox on a Mac) still goes on to the chip\'s board', async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    // A click event with no focus change, as those browsers give a button
    await chip(page, 'Learning').dispatchEvent('click');
    await fullyInRow(page, 'Learning');
    await page.keyboard.press('j');
    expect(await focusedBoard(page)).toBe('Learning');
  });

  test('chips don\'t react under a dragged task', async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    await page.evaluate(() => document.body.classList.add('is-dragging'));
    await chip(page, 'Learning').hover();
    expect(await chip(page, 'Learning').evaluate((el) => getComputedStyle(el).getPropertyValue('--sl').trim())).toBe('0%');
  });

  test('with a standby board open, the switcher still lists the main boards and jumps', async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    await tucked(page, 'Finance').click();
    await expect(page.locator('section.board').filter({ has: page.locator('.bh-name', { hasText: /^Finance$/ }) })).toBeVisible();
    await expect(labels(page)).toHaveText(['Operations', 'Home', 'Learning']);
    await chip(page, 'Learning').click();
    await fullyInRow(page, 'Learning');
  });
});

test.describe('on a wide screen', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('there is no switcher while every board fits, and it comes in when the window narrows', async ({ page, api }) => {
    await api.loadDemo();
    await openBoard(page);
    await expect(page.locator('.boards > section.board')).toHaveCount(3);
    await expect(nav(page)).toHaveCount(0);
    await page.setViewportSize({ width: 1080, height: 1920 });
    await expect(nav(page)).toBeVisible();
  });
});
