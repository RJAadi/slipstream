/**
 * The screenshot set for design review (spec §11), on the demo data at
 * 1440×900: the board in light and dark, an exploded card, the quick-add bar,
 * a revealed standby board, the task menu, Settings, search and the login.
 * The files go to e2e/shots/out/ (git-ignored), each once the page has
 * stopped moving.
 */

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect, openBoard, strip, tucked, settled } from './fixtures.ts';

const outDir = (info: TestInfo) => join(info.project.testDir, 'shots', 'out');

async function shot(page: Page, info: TestInfo, name: string) {
  await settled(page);
  await mkdir(outDir(info), { recursive: true });
  const png = await page.screenshot({ path: join(outDir(info), `${name}.png`) });
  expect(png.byteLength, name).toBeGreaterThan(5_000);
}

test('the board, card, quick add, standby, menu, settings and search', async ({ page, api }, info) => {
  await api.patch('/api/settings', { theme: { mode: 'light' } });
  await api.loadDemo();
  await openBoard(page);
  await expect(strip(page, 'Standup notes')).toBeVisible();

  await test.step('board, light', () => shot(page, info, '01-board-light'));

  await test.step('board, dark', async () => {
    await api.patch('/api/settings', { theme: { mode: 'dark' } });
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
    await shot(page, info, '02-board-dark');
    await api.patch('/api/settings', { theme: { mode: 'light' } });
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
  });

  await test.step('an exploded card', async () => {
    await strip(page, 'Review the orders migration').click();
    await expect(page.getByRole('dialog', { name: 'Review the orders migration' })).toBeVisible();
    await shot(page, info, '03-card');
    await page.keyboard.press('Escape');
    await expect(page.locator('.xo')).toHaveCount(0);
  });

  await test.step('the quick-add bar', async () => {
    await page.locator('.fab').click();
    const line = page.getByRole('dialog', { name: 'New task' }).getByRole('textbox', { name: 'New task' });
    await line.fill('Book the venue @tomorrow 09:30 !! #home');
    await expect(page.locator('.qa-chip[data-kind="sector"]')).toBeVisible();
    await shot(page, info, '04-quick-add');
    await page.keyboard.press('Escape');
    await expect(page.locator('.qa')).toHaveCount(0);
  });

  await test.step('a revealed standby board', async () => {
    await tucked(page, 'Finance').click();
    await expect(page.locator('.sb-open section.board')).toHaveCount(1);
    await shot(page, info, '05-standby');
    await page.getByRole('button', { name: 'Tuck all standby boards away' }).click();
    await expect(page.locator('.sb-open')).toHaveCount(0);
  });

  await test.step('the task menu', async () => {
    await strip(page, 'Standup notes').click({ button: 'right', position: { x: 160, y: 30 } });
    await expect(page.getByRole('menu', { name: 'Task actions' })).toBeVisible();
    await shot(page, info, '06-menu');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  await test.step('settings', async () => {
    await page.locator('.topbar').getByRole('button', { name: 'Themes' }).click();
    await expect(page.locator('.st-sheet').getByRole('heading', { name: 'Appearance' })).toBeVisible();
    await shot(page, info, '07-settings');
    await page.keyboard.press('Escape');
    await expect(page.locator('.st-sheet')).toHaveCount(0);
  });

  await test.step('search', async () => {
    await page.getByPlaceholder('Search tasks').fill('renew');
    await expect(page.getByRole('dialog', { name: 'Search results' })).toBeVisible();
    await shot(page, info, '08-search');
    await page.keyboard.press('Escape');
  });
});

test('the login', async ({ page, freshServer }, info) => {
  const server = await freshServer({ SLIPSTREAM_PASSCODE: 'harbour-lights-e2e' });
  await page.goto(server.url);
  await expect(page.getByLabel('Passcode', { exact: true })).toBeFocused();
  await shot(page, info, '09-login');
});
