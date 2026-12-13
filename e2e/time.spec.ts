/**
 * Time (spec §11: hold and wake; land and repeat; attention pulses, and an
 * ETA passing), in real time with short offsets. The scheduler arms its timer
 * for the next due instant (a hold's end, an alarm, an ETA) and is poked by
 * every change, so "now + 3 s" fires at about 3 s; WAKE_MS is the bound the
 * specs allow for it.
 */

import type { Locator, Page } from '@playwright/test';
import { test, expect, openBoard, strip, boardEl, snackbar, iso, ZONE } from './fixtures.ts';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
/** The offset to wait for (3 s) and room for the scheduler, the event stream and the page's clock tick. */
const WAKE_MS = 10 * SEC;

/** The pulse a strip's ring runs: the animation on its pseudo-element ('none' when still). */
const pulseOf = (el: Locator) => el.evaluate((node) => getComputedStyle(node, '::after').animationName);

const timeOfDay = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, timeStyle: 'short', hourCycle: 'h23' }).format(ms);

/** The top bar's bell, named by how many notifications are waiting. */
const bellOf = (page: Page) => page.locator('.topbar').getByRole('button', { name: /^Notifications, \d+ waiting$/ });

test('a held task leaves the board for the holding stack and comes back when the hold ends; past its ETA it comes back overdue', async ({
  page,
  api,
}) => {
  const board = await api.board('Tasks');
  const plumber = await api.createTask(board.id, 'Call the plumber', { eta: iso(Date.now() + 2 * HOUR) });
  const parcel = await api.createTask(board.id, 'Post the parcel', { eta: iso(Date.now() - 10 * MIN) });
  await api.notified([parcel.id]);
  await openBoard(page);
  await expect(strip(page, 'Call the plumber')).toBeVisible();
  await expect(strip(page, 'Post the parcel')).toHaveAttribute('data-level', '3');

  const until = Date.now() + 3 * SEC;
  await api.hold(plumber.id, until);
  await api.hold(parcel.id, until);

  // Off the active list, into the holding stack, with no attention while it holds
  const stack = boardEl(page, 'Tasks').locator('.holding');
  await expect(strip(page, 'Call the plumber')).toHaveCount(0);
  await expect(strip(page, 'Post the parcel')).toHaveCount(0);
  await expect(stack.locator('.h-n')).toHaveText('2');
  await expect(stack.locator('.h-next b')).toHaveText(timeOfDay(until));
  expect(Date.now()).toBeLessThan(until);

  // Back when the hold ends, not before; the one past its ETA is Overdue and pulses again
  await expect(strip(page, 'Call the plumber')).toBeVisible({ timeout: WAKE_MS });
  // A coarse lower bound: the wait above polls up to 1 s apart, so this catches a wake more than about 1 s early
  expect(Date.now()).toBeGreaterThanOrEqual(until);
  await expect(strip(page, 'Post the parcel')).toHaveAttribute('data-level', '3');
  await expect(strip(page, 'Post the parcel')).toHaveAttribute('data-pulsing', '');
  await expect(stack).toHaveCount(0);

  // The server woke them: the holds are cleared
  await expect
    .poll(async () => [(await api.task(plumber.id)).holdUntil, (await api.task(parcel.id)).holdUntil], { timeout: WAKE_MS })
    .toEqual([null, null]);
});

test('landing a repeating task lands it and puts the next one on the board', async ({ page, api }) => {
  const board = await api.board('Tasks');
  const eta = Date.now() + 2 * HOUR;
  const rule = { freq: 'day', interval: 1, anchor: 'eta' } as const;
  const first = await api.createTask(board.id, 'Water the plants', { eta: iso(eta), repeat: rule });
  await openBoard(page);

  await strip(page, 'Water the plants').click();
  await page.locator('.xo').getByRole('button', { name: 'Land', exact: true }).click();
  await expect(page.locator('.xo')).toHaveCount(0);

  // The landed one in Landed, and the next one on the board
  await expect(boardEl(page, 'Tasks').locator('.landed-list .t-title')).toHaveText(['Water the plants']);
  const next = strip(page, 'Water the plants');
  await expect(next).toHaveCount(1);
  await expect(next).not.toHaveAttribute('data-id', first.id);

  await expect.poll(async () => (await api.tasks()).filter((t) => t.title === 'Water the plants').length).toBe(2);
  const both = (await api.tasks()).filter((t) => t.title === 'Water the plants');
  const landed = both.find((t) => t.id === first.id)!;
  const made = both.find((t) => t.id !== first.id)!;
  expect(landed.status).toBe('landed');
  expect(made).toMatchObject({ status: 'todo', landedAt: null, repeatParentId: first.id, repeat: rule });
  await expect(next).toHaveAttribute('data-id', made.id);
  // A day on, at the same time of day
  const gap = Date.parse(made.eta!) - eta;
  expect(gap).toBeGreaterThanOrEqual(23 * HOUR);
  expect(gap).toBeLessThanOrEqual(25 * HOUR);
  expect(timeOfDay(Date.parse(made.eta!))).toBe(timeOfDay(eta));
});

test('attention: due soon and overdue pulse, and an alarm going off turns a task to Alert until it is acknowledged', async ({
  page,
  api,
}) => {
  const board = await api.board('Tasks');
  await api.createTask(board.id, 'Call the dentist', { eta: iso(Date.now() + 10 * MIN) });
  const permit = await api.createTask(board.id, 'Renew the permit', { eta: iso(Date.now() - 5 * MIN) });
  const contract = await api.createTask(board.id, 'Review the contract', { eta: iso(Date.now() + 2 * HOUR) });
  await api.notified([permit.id]);
  await openBoard(page);

  // ETA in 10 min, inside the 15 min window: Due soon, a gentle pulse
  const dentist = strip(page, 'Call the dentist');
  await expect(dentist).toHaveAttribute('data-level', '1');
  await expect(dentist).toHaveAttribute('data-pulsing', '');
  expect(await pulseOf(dentist)).toMatch(/pulse-soft/);

  // ETA 5 min ago: Overdue, the strong pulse, and the ETA counts up
  const overdue = strip(page, 'Renew the permit');
  await expect(overdue).toHaveAttribute('data-level', '3');
  await expect(overdue).toHaveAttribute('data-pulsing', '');
  expect(await pulseOf(overdue)).toMatch(/pulse-strong/);
  await expect(overdue.locator('.eta-main')).toHaveText(/^\+[56]m$/);

  // Two hours off: nothing
  const review = strip(page, 'Review the contract');
  await expect(review).not.toHaveAttribute('data-level');

  // An alarm at now + 3 s: inside the 5 min lead window it is Due soon; when it goes off, Alert
  const fireAt = Date.now() + 3 * SEC;
  await api.alarmAt(contract.id, fireAt);
  await expect(review).toHaveAttribute('data-level', '1');
  await expect(review).toHaveAttribute('data-level', '2', { timeout: WAKE_MS });
  // A coarse lower bound: the wait above polls up to 1 s apart, so this catches an Alert more than about 1 s early
  expect(Date.now()).toBeGreaterThanOrEqual(fireAt);
  await expect(review).toHaveAttribute('data-pulsing', '');
  expect(await pulseOf(review)).toMatch(/pulse-fast/);
  await expect(review.locator('.bell')).toBeVisible();

  // Its notification: the snackbar with Acknowledge, and the bell rings with the count
  await expect(snackbar(page).locator('.snackbar-text')).toContainText('Review the contract');
  const bell = bellOf(page);
  await expect(bell).toHaveAccessibleName('Notifications, 2 waiting');
  await expect(bell.locator('.bell')).toHaveClass(/is-ringing/);

  // Acknowledging the alarm ends the Alert (level 2 is an alarm that went off and is not yet
  // acknowledged); two hours from its ETA, the task is calm again and the bell stops ringing
  await snackbar(page).locator('.snackbar-act').filter({ hasText: 'Acknowledge' }).click();
  await expect(review).not.toHaveAttribute('data-pulsing');
  await expect(review).not.toHaveAttribute('data-level');
  await expect(bell).toHaveAccessibleName('Notifications, 1 waiting');
  await expect(bell.locator('.bell')).not.toHaveClass(/is-ringing/);
  await expect.poll(async () => (await api.alarms()).find((a) => a.taskId === contract.id)?.acknowledgedAt ?? null).not.toBeNull();

  // Acknowledging the overdue task stops its pulse and leaves the static marker
  await overdue.click({ button: 'right' });
  await page.getByRole('menu', { name: 'Task actions' }).getByRole('menuitem', { name: /^Acknowledge/ }).click();
  await expect(overdue).not.toHaveAttribute('data-pulsing');
  await expect(overdue).toHaveAttribute('data-level', '3');
  expect(await pulseOf(overdue)).toBe('none');
  await expect(bell).toHaveAccessibleName('Notifications, 0 waiting');
  await expect.poll(async () => (await api.task(permit.id)).ackLevel).toBe(3);
});

test('an ETA passing turns Due soon to Overdue, and the overdue notification comes at the ETA', async ({ page, api }) => {
  const board = await api.board('Tasks');
  const eta = Date.now() + 3 * SEC;
  const gate = await api.createTask(board.id, 'Fix the gate', { eta: iso(eta) });
  await openBoard(page);

  // Seconds before its ETA: Due soon, the gentle pulse, and nothing waiting yet
  const gateStrip = strip(page, 'Fix the gate');
  await expect(gateStrip).toHaveAttribute('data-level', '1');
  expect(await pulseOf(gateStrip)).toMatch(/pulse-soft/);
  const bell = bellOf(page);
  await expect(bell).toHaveAccessibleName('Notifications, 0 waiting');

  // The ETA passes: Overdue and the strong pulse
  await expect(gateStrip).toHaveAttribute('data-level', '3', { timeout: WAKE_MS });
  // A coarse lower bound: the wait above polls up to 1 s apart, so this catches an Overdue more than about 1 s early
  expect(Date.now()).toBeGreaterThanOrEqual(eta);
  await expect(gateStrip).toHaveAttribute('data-pulsing', '');
  expect(await pulseOf(gateStrip)).toMatch(/pulse-strong/);

  // The server's notification for the ETA: the snackbar says so and the bell counts it
  await expect(snackbar(page).locator('.snackbar-text')).toHaveText(`Fix the gate is overdue (ETA ${timeOfDay(eta)})`, { timeout: WAKE_MS });
  await expect(bell).toHaveAccessibleName('Notifications, 1 waiting');
  const sent = (await api.notifications()).filter((n) => n.taskId === gate.id);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ level: 3, alarmId: null, acknowledgedAt: null });
  expect(Date.parse(sent[0].createdAt)).toBeGreaterThanOrEqual(eta);
});
