/**
 * Settings (spec §11: theme switch; backup download and restore) and the
 * passcode login. The backup and the login each run on a server of their own.
 */

import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect, openBoard, strip, snackbar, settled, iso } from './fixtures.ts';

const HOUR = 3_600_000;

/** The page's theme as the root element carries it, once any colour transition has finished. */
async function theme(page: Page) {
  await settled(page);
  return page.evaluate(() => {
    const root = document.documentElement;
    const css = getComputedStyle(root);
    return {
      livery: root.dataset.livery,
      mode: root.dataset.mode,
      primary: css.getPropertyValue('--md-sys-color-primary').trim(),
      surface: css.getPropertyValue('--md-sys-color-surface').trim(),
      page: getComputedStyle(document.body).backgroundColor,
    };
  });
}

test('the theme switches: a preset changes the colour roles, Dark changes the surfaces, and both are kept', async ({ page, api }) => {
  await api.patch('/api/settings', { theme: { mode: 'light' } });
  await openBoard(page);
  const before = await theme(page);
  expect(before).toMatchObject({ livery: 'communication', mode: 'light' });
  expect(before.primary).not.toBe('');

  await page.locator('.topbar').getByRole('button', { name: 'Themes' }).click();
  const sheet = page.locator('.st-sheet');
  await expect(sheet.getByRole('heading', { name: 'Appearance' })).toBeVisible();

  await sheet.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Teal', exact: true }).click();
  await expect.poll(() => theme(page)).toMatchObject({ livery: 'teal', mode: 'light' });
  const teal = await theme(page);
  expect(teal.primary).not.toBe(before.primary);
  expect(teal.surface).toBe(before.surface);

  await sheet.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: 'Dark', exact: true }).click();
  await expect.poll(() => theme(page)).toMatchObject({ livery: 'teal', mode: 'dark' });
  const dark = await theme(page);
  expect(dark.surface).not.toBe(teal.surface);
  expect(dark.page).not.toBe(teal.page);
  expect(dark.primary).not.toBe(teal.primary);

  await expect.poll(async () => (await api.settings()).theme).toMatchObject({ preset: 'teal', mode: 'dark' });
  await openBoard(page);
  expect(await theme(page)).toEqual(dark);
});

test('backup: back up now, download it, change the data, restore the downloaded file, and the data is back', async ({
  page,
  freshServer,
}, testInfo) => {
  const server = await freshServer();
  const { api } = server;
  const board = await api.board('Tasks');
  const lease = await api.createTask(board.id, 'Renew the lease', { eta: iso(Date.now() + 3 * HOUR) });

  await page.goto(`${server.url}/#/settings/backup`);
  const sheet = page.locator('.st-sheet');
  await expect(sheet.getByRole('heading', { name: 'Backup & restore' })).toBeVisible();
  await expect(sheet.getByText('No backups yet.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Back up now' }).click();
  await expect(snackbar(page).locator('.snackbar-text')).toContainText('Backed up to');
  // The button went disabled while it ran; the focus is back in the sheet, so a board key does nothing behind it
  const focusInSheet = () => page.evaluate(() => !!document.activeElement?.closest('.st-sheet'));
  await expect.poll(focusInSheet).toBe(true);
  await page.keyboard.press('j');
  expect(await focusInSheet()).toBe(true);
  const [entry] = await api.get<{ name: string }[]>('/api/backups');
  const row = sheet.locator('.bk-list > li', { hasText: entry.name });
  await expect(row).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent('download'), row.getByRole('link', { name: 'Download' }).click()]);
  expect(download.suggestedFilename()).toBe(entry.name);
  const file = testInfo.outputPath(entry.name);
  await download.saveAs(file);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  expect(saved.format).toBe('slipstream-backup');
  expect(saved.data.tasks.map((t: { title: string }) => t.title)).toEqual(['Renew the lease']);

  // Changed after the backup
  await api.patch(`/api/tasks/${lease.id}`, { title: 'Renamed after the backup', version: lease.version });
  await api.createTask(board.id, 'Made after the backup');

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    sheet.getByRole('button', { name: 'Choose a backup file…' }).click(),
  ]);
  await chooser.setFiles(file);
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Restore from this file?');
  await expect(confirm).toContainText('It replaces all data; a safety backup is taken first.');
  await confirm.getByRole('button', { name: 'Restore file', exact: true }).click();
  await expect(snackbar(page).locator('.snackbar-text')).toContainText('Restored. The data before it is in');
  await expect.poll(focusInSheet).toBe(true);

  await expect.poll(async () => (await api.tasks()).map((t) => t.title)).toEqual(['Renew the lease']);
  // The safety backup holds what the restore replaced
  expect((await api.get<{ name: string }[]>('/api/backups')).length).toBe(2);

  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(strip(page, 'Renew the lease')).toBeVisible();
  await expect(strip(page, 'Renamed after the backup')).toHaveCount(0);
  await expect(strip(page, 'Made after the backup')).toHaveCount(0);
});

test('with a passcode set, the app asks for it: a wrong one is refused, the right one opens the board', async ({ page, freshServer }) => {
  const passcode = 'harbour-lights-e2e';
  const server = await freshServer({ SLIPSTREAM_PASSCODE: passcode });

  // Nothing without a session
  expect((await fetch(`${server.url}/api/boards`)).status).toBe(401);

  await page.goto(server.url);
  const login = page.locator('.login');
  await expect(login).toBeVisible();
  await expect(page.locator('.board')).toHaveCount(0);
  const field = page.getByLabel('Passcode', { exact: true });
  await expect(field).toBeFocused();

  await field.fill('not-the-passcode');
  await field.press('Enter');
  await expect(login.getByText('That passcode isn’t right')).toBeVisible();
  await expect(page.locator('.board')).toHaveCount(0);

  await field.fill(passcode);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(login).toHaveCount(0);
  await expect(page.locator('.board').first()).toBeVisible();

  // The session holds over a reload
  await openBoard(page, server.url);
  await expect(login).toHaveCount(0);
});
