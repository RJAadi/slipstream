/**
 * The task context menu (spec §11: right-click menu, long-press via touch
 * emulation): it opens at the pointer on a right-click, each action does
 * what it says, and on a touchscreen a press held for the long-press time
 * opens it.
 */

import type { Locator, Page } from '@playwright/test';
import { test, expect, openBoard, strip, boardEl, escapeRe, iso } from './fixtures.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;

const taskMenu = (page: Page) => page.getByRole('menu', { name: 'Task actions' });

/** A menu's item by its label (the key hint beside it left out). */
const item = (menu: Locator, label: string) =>
  menu.locator('[role^="menuitem"]').filter({ has: menu.page().locator('.mi-t', { hasText: new RegExp(`^${escapeRe(label)}$`) }) });

/** Right-click a strip and choose `path` through the menu and its submenus. */
async function choose(page: Page, title: string, ...path: string[]) {
  await strip(page, title).click({ button: 'right' });
  let menu = taskMenu(page);
  for (const [i, label] of path.entries()) {
    await item(menu, label).click();
    if (i < path.length - 1) menu = page.getByRole('menu', { name: label });
  }
  await expect(page.getByRole('menu')).toHaveCount(0);
}

test.describe('right-click', () => {
  test.beforeEach(async ({ page, api }) => {
    const tasks = await api.board('Tasks');
    await api.createBoard('Errands', { code: 'ERR', sortMode: 'manual' });
    await api.createTask(tasks.id, 'Renew the lease', { eta: iso(Date.now() + 3 * HOUR) });
    await api.createTask(tasks.id, 'Pay the rent', { eta: iso(Date.now() + 5 * HOUR) });
    await openBoard(page);
  });

  // Acknowledge joins the list only while the task has something waiting: time.spec covers it
  test('opens the menu at the pointer with the task’s actions, and Esc closes it', async ({ page }) => {
    const box = (await strip(page, 'Renew the lease').boundingBox())!;
    const at = { x: box.x + 160, y: box.y + box.height / 2 };
    await page.mouse.click(at.x, at.y, { button: 'right' });

    const menu = taskMenu(page);
    await expect(menu).toBeVisible();
    await expect(menu.locator('.mh').first()).toContainText('Renew the lease');
    await expect(menu.locator('.mh-sub').first()).toHaveText('Tasks · Normal priority');
    await expect(menu.locator('[role^="menuitem"] .mi-t')).toHaveText([
      'Land',
      'In progress',
      'Hold',
      'Move to…',
      'Priority',
      'Pin',
      'Duplicate',
      'Save as template',
      'Move to trash',
    ]);
    const m = (await menu.boundingBox())!;
    expect(Math.abs(m.x - at.x)).toBeLessThanOrEqual(24);
    expect(Math.abs(m.y - at.y)).toBeLessThanOrEqual(24);

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator('.xo')).toHaveCount(0);
  });

  test('Pin, Priority and In progress', async ({ page, api }) => {
    const lease = await api.taskNamed('Renew the lease');

    await choose(page, 'Renew the lease', 'Pin');
    await expect(strip(page, 'Renew the lease').locator('.t-pin')).toBeVisible();

    await choose(page, 'Renew the lease', 'Priority', 'Urgent');
    await expect(strip(page, 'Renew the lease').locator('.t-pri')).toHaveText(/Urgent/);

    await choose(page, 'Renew the lease', 'In progress');
    await expect.poll(async () => {
      const t = await api.task(lease.id);
      return { pinned: t.pinned, priority: t.priority, status: t.status };
    }).toEqual({ pinned: true, priority: 3, status: 'in_progress' });

    // The menu follows the task: it now offers the way back
    await strip(page, 'Renew the lease').click({ button: 'right' });
    await expect(item(taskMenu(page), 'Back to To do')).toBeVisible();
    await expect(item(taskMenu(page), 'Unpin')).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('Duplicate, Save as template, Move to… and Hold', async ({ page, api }) => {
    const lease = await api.taskNamed('Renew the lease');
    const errands = await api.board('Errands');

    await choose(page, 'Renew the lease', 'Duplicate');
    await expect(strip(page, 'Renew the lease (copy)')).toBeVisible();

    await choose(page, 'Renew the lease', 'Save as template');
    await expect.poll(async () => (await api.get<{ name: string }[]>('/api/templates')).map((t) => t.name)).toContain('Renew the lease');

    await choose(page, 'Renew the lease', 'Move to…', 'Errands');
    await expect(boardEl(page, 'Errands').locator('.task-list[data-list="active"] .t-title')).toHaveText(['Renew the lease']);
    await expect.poll(async () => (await api.task(lease.id)).boardId).toBe(errands.id);

    const heldAt = Date.now();
    await choose(page, 'Renew the lease', 'Hold', '15 min');
    await expect(strip(page, 'Renew the lease')).toHaveCount(0);
    await expect(boardEl(page, 'Errands').locator('.holding-btn .h-n')).toHaveText('1');
    await expect.poll(async () => Date.parse((await api.task(lease.id)).holdUntil ?? '') - heldAt).toBeGreaterThan(14 * MIN);
    expect(Date.parse((await api.task(lease.id)).holdUntil!) - heldAt).toBeLessThan(16 * MIN);
  });

  test('Land, and Move to trash after its confirmation', async ({ page, api }) => {
    const rent = await api.taskNamed('Pay the rent');
    const lease = await api.taskNamed('Renew the lease');

    await choose(page, 'Pay the rent', 'Land');
    const landed = boardEl(page, 'Tasks').locator('.landed-list .t-title');
    await expect(landed).toHaveText(['Pay the rent']);
    await expect.poll(async () => (await api.task(rent.id)).status).toBe('landed');

    await strip(page, 'Renew the lease').click({ button: 'right' });
    await item(taskMenu(page), 'Move to trash').click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Renew the lease goes to the trash.');
    await confirm.getByRole('button', { name: 'Move to trash', exact: true }).click();
    await expect(strip(page, 'Renew the lease')).toHaveCount(0);
    await expect.poll(async () => (await api.task(lease.id)).trashedAt).not.toBeNull();
  });
});

test.describe('long-press on a touchscreen', () => {
  test.use({ hasTouch: true });

  /** A real touch, through the browser's input pipeline (pointer events of pointerType "touch"). */
  async function finger(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    return {
      down: (x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
      up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    };
  }

  /** Two frames on: anything the last input set off (the click after a lift) has happened. */
  const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  test('a press held for the long-press time opens the menu; a shorter one is a tap', async ({ page, api }) => {
    // A long-press time other than the 500 ms default. Each press is looked at 850 ms in, past the
    // default and short of the setting (350 ms either side), so a menu at the default time is seen.
    const longPressMs = 1200;
    const between = 850;
    await api.patch('/api/settings', { behaviour: { longPressMs } });
    const tasks = await api.board('Tasks');
    const lease = await api.createTask(tasks.id, 'Renew the lease', { eta: iso(Date.now() + 3 * HOUR) });
    await openBoard(page);
    const box = (await strip(page, 'Renew the lease').boundingBox())!;
    const x = box.x + 160;
    const y = box.y + box.height / 2;
    const touch = await finger(page);
    // Taken before the touch is sent, so it overstates how long the page has had the press: a check
    // that it is short of the setting holds for the page too, and one that it has passed it as well
    let pressed = 0;
    const press = async () => {
      pressed = Date.now();
      await touch.down(x, y);
      await page.waitForTimeout(between - (Date.now() - pressed));
    };

    // Lifted between the default and the setting: no menu came, and the lift is a tap, which opens the card
    await press();
    await expect(taskMenu(page)).toHaveCount(0);
    await touch.up();
    expect(Date.now() - pressed).toBeLessThan(longPressMs);
    await expect(page.locator('.xo')).toBeVisible();
    await expect(taskMenu(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.xo')).toHaveCount(0);

    // Held: still no menu between the default and the setting; it opens once the setting's time has passed
    await press();
    await expect(taskMenu(page)).toHaveCount(0);
    expect(Date.now() - pressed).toBeLessThan(longPressMs);
    await expect(taskMenu(page)).toBeVisible();
    expect(Date.now() - pressed).toBeGreaterThanOrEqual(longPressMs);
    await touch.up();
    // The lift opens no card under the menu
    await frames(page);
    await expect(taskMenu(page)).toBeVisible();
    await expect(page.locator('.xo')).toHaveCount(0);

    await item(taskMenu(page), 'Pin').tap();
    await expect(taskMenu(page)).toHaveCount(0);
    await expect.poll(async () => (await api.task(lease.id)).pinned).toBe(true);
  });
});
