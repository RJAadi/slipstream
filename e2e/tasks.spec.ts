/**
 * Tasks (spec §11: new task, explode and collapse): quick add with its
 * tokens, a strip exploding into its card and collapsing back, editing a
 * task's fields in the card, and a long title on a strip.
 */

import type { Locator, Page } from '@playwright/test';
import { test, expect, openBoard, strip, boardEl, tucked, settled, escapeRe, iso, ZONE } from './fixtures.ts';

const HOUR = 3_600_000;

/** A time as the wall clock in the test zone shows it: "dd/mm/yyyy, hh:mm". */
const wallClock = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(ms);

test('quick add makes a task from one line, its tokens read as ETA, priority, sector and board', async ({ page, api }) => {
  const errands = await api.createBoard('Errands', { code: 'ERR', sortMode: 'eta' });
  const home = (await api.sectors()).find((s) => s.name === 'Home')!;
  await openBoard(page);

  await page.locator('.fab').click();
  const bar = page.getByRole('dialog', { name: 'New task' });
  await expect(bar).toBeVisible();
  const line = bar.getByRole('textbox', { name: 'New task' });
  await expect(line).toBeFocused();
  const typedAt = Date.now();
  await line.fill('Book the venue @tomorrow 09:30 !! #home >errands');

  // Each token shows as a chip before the task is added
  const chip = (kind: string) => bar.locator(`.qa-chip[data-kind="${kind}"] .qa-chip-label`);
  await expect(chip('eta')).toContainText('09:30');
  await expect(chip('priority')).toHaveText('Urgent');
  await expect(chip('sector')).toHaveText('Home');
  await expect(chip('board')).toHaveText('Errands');

  await line.press('Enter');
  await expect(page.locator('.qa')).toHaveCount(0);

  // On its board, with the tokens taken out of the title
  const made = strip(page, 'Book the venue');
  await expect(boardEl(page, 'Errands').locator('.task[data-id]')).toHaveCount(1);
  await expect(made).toBeVisible();
  await expect(made.locator('.t-pri')).toHaveText(/Urgent/);

  const task = await api.taskNamed('Book the venue');
  expect(task).toMatchObject({ boardId: errands.id, sectorId: home.id, priority: 3, etaMode: 'eta' });
  const [day] = wallClock(typedAt + 24 * HOUR).split(', ');
  expect(wallClock(Date.parse(task.eta!))).toBe(`${day}, 09:30`);
});

test('a strip explodes into its card and collapses back on Esc and on the scrim', async ({ page, api }) => {
  const board = await api.board('Tasks');
  const task = await api.createTask(board.id, 'Renew the lease', { eta: iso(Date.now() + 3 * HOUR) });
  await openBoard(page);
  const card = page.getByRole('dialog', { name: 'Renew the lease' });

  await strip(page, 'Renew the lease').click();
  await expect(card).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/task/${task.id}$`));
  await expect(card.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Renew the lease');

  await page.keyboard.press('Escape');
  await expect(page.locator('.xo')).toHaveCount(0);
  await expect(page).not.toHaveURL(/#\/task\//);
  await expect(strip(page, 'Renew the lease')).toBeVisible();
  await expect(strip(page, 'Renew the lease').locator('.t-hit')).toBeFocused();

  await strip(page, 'Renew the lease').click();
  await expect(card).toBeVisible();
  await page.locator('.xo-scrim').click({ position: { x: 24, y: 24 } });
  await expect(page.locator('.xo')).toHaveCount(0);
  await expect(page).not.toHaveURL(/#\/task\//);
});

test('the card edits the title, priority, notes and checklist', async ({ page, api }) => {
  const board = await api.board('Tasks');
  const task = await api.createTask(board.id, 'Renew the lease', { eta: iso(Date.now() + 3 * HOUR) });
  await openBoard(page);
  await strip(page, 'Renew the lease').click();
  const card = page.locator('.xo');
  await expect(card).toBeVisible();

  const title = card.getByRole('textbox', { name: 'Title', exact: true });
  await title.fill('Renew the flat lease');
  await title.press('Enter');

  await card.getByRole('radio', { name: 'High', exact: true }).click();
  await expect(card.getByRole('radio', { name: 'High', exact: true })).toHaveAttribute('aria-checked', 'true');

  await card.getByRole('button', { name: 'No notes. Markdown is supported.' }).click();
  const notes = card.getByLabel('Notes (markdown)');
  await notes.fill('Call **the agent** first');
  await notes.press('Control+Enter');
  await expect(card.locator('.x-remarks strong')).toHaveText('the agent');

  await card.getByRole('button', { name: 'Add item' }).click();
  const item = card.getByLabel('New checklist item');
  await item.fill('Find the contract');
  await item.press('Enter');
  await expect(card.getByRole('button', { name: 'Find the contract' })).toBeVisible();

  await card.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.xo')).toHaveCount(0);

  const edited = strip(page, 'Renew the flat lease');
  await expect(edited).toBeVisible();
  await expect(edited.locator('.t-pri')).toHaveText(/High/);
  await expect
    .poll(async () => {
      const t = await api.task(task.id);
      return { title: t.title, priority: t.priority, notes: t.notes, checklist: t.checklist.map((c) => [c.text, c.done]) };
    })
    .toEqual({ title: 'Renew the flat lease', priority: 2, notes: 'Call **the agent** first', checklist: [['Find the contract', false]] });
});

test('a long title stays on one line and ends in an ellipsis; its strip keeps the size of the others', async ({ page, api }) => {
  // Three main boards: three columns, as wide as a board usually is
  const board = await api.board('Tasks');
  await api.createBoard('Home');
  await api.createBoard('Learning');
  const long =
    'Write up the migration of every service from the old cluster to the new one, with the numbers for each team and what is left to do';
  await api.createTask(board.id, long, { eta: iso(Date.now() + 2 * HOUR) });
  await api.createTask(board.id, 'Short one', { eta: iso(Date.now() + 3 * HOUR) });
  await openBoard(page);

  const longStrip = strip(page, long);
  const title = longStrip.locator('.t-title');
  await expect(title).toBeVisible();
  const text = await title.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { textOverflow: cs.textOverflow, whiteSpace: cs.whiteSpace, clipped: el.scrollWidth > el.clientWidth };
  });
  expect(text).toEqual({ textOverflow: 'ellipsis', whiteSpace: 'nowrap', clipped: true });

  // The same height as a short title's strip, inside its board, with the ETA still on it
  const long$ = (await longStrip.boundingBox())!;
  const short$ = (await strip(page, 'Short one').boundingBox())!;
  const board$ = (await boardEl(page, 'Tasks').boundingBox())!;
  const eta$ = (await longStrip.locator('.tk-eta').boundingBox())!;
  expect(long$.height).toBe(short$.height);
  expect(long$.width).toBe(short$.width);
  expect(long$.x + long$.width).toBeLessThanOrEqual(board$.x + board$.width);
  expect(eta$.x + eta$.width).toBeLessThanOrEqual(long$.x + long$.width);
});

/**
 * Count the frames in which the card box could scroll: it overflows and isn't
 * clipped, so a scrollbar shows (Playwright hides scrollbars; a desktop
 * browser doesn't). Runs until `stopWatch`.
 */
async function watchScroll(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { scrollFrames: number; watching: boolean };
    w.scrollFrames = 0;
    w.watching = true;
    const tick = () => {
      const c = document.querySelector<HTMLElement>('.xo-card');
      if (c && getComputedStyle(c).overflowY !== 'hidden' && c.scrollHeight - c.clientHeight > 1) w.scrollFrames++;
      if (w.watching) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const stopWatch = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { scrollFrames: number; watching: boolean };
    w.watching = false;
    return w.scrollFrames;
  });

/**
 * Open the card of every strip in `lists` and return the titles opened. No
 * card scrolls once open, nor while it explodes and collapses (tiles flying
 * in from a strip low on the screen would otherwise overflow the card box).
 */
async function cardsFit(page: Page, lists: Locator): Promise<string[]> {
  const titles = await lists.locator('.task[data-id] .t-title').allTextContents();
  for (const title of titles) {
    const hit = lists.locator('.task[data-id]').filter({ has: page.locator('.t-title', { hasText: new RegExp(`^${escapeRe(title)}$`) }) });
    await watchScroll(page);
    await hit.locator('.t-hit').click();
    const card = page.locator('.xo:not(.is-pending) .xo-card');
    await expect(card).toBeVisible();
    await settled(page);
    const fit = await card.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect.soft(fit, `${title} scrolls`).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.xo')).toHaveCount(0);
    expect.soft(await stopWatch(page), `${title} shows a scrollbar while it opens or closes`).toBe(0);
  }
  return titles;
}

/** A board's lists: active, held (the Holding stack opened) and landed. */
async function boardLists(page: Page, board: Locator): Promise<Locator> {
  const holding = board.locator('.holding-btn');
  if ((await holding.count()) && (await holding.getAttribute('aria-expanded')) !== 'true') await holding.click();
  return board.locator('.task-list[data-list="active"], .holding-list, .landed-list');
}

test('every demo card fits at 1440×900, with Status in the State tile behind a picker', async ({ page, api }) => {
  // All 30 demo cards, each opened and closed in full
  test.slow();
  await api.loadDemo();
  await openBoard(page);

  // No card scrolls: on the main boards (active, held and landed), and on each standby board revealed
  const opened: string[] = [];
  for (const board of await page.locator('.boards section.board').all()) opened.push(...(await cardsFit(page, await boardLists(page, board))));
  const standby = await page.locator('.sb-tucked .bh-name').allTextContents();
  expect(standby.length).toBeGreaterThan(0);
  for (const name of standby) {
    await tucked(page, name).click();
    opened.push(...(await cardsFit(page, await boardLists(page, boardEl(page, name)))));
    await page.getByRole('button', { name: 'Tuck all standby boards away' }).click();
    await expect(tucked(page, name)).toBeVisible();
  }
  const onBoards = (await api.tasks('board')).map((t) => t.title);
  expect(opened.toSorted()).toEqual(onBoards.toSorted());

  // The 11-option Status is one chip in the State tile; its picker lists every option
  await strip(page, 'Renew infra certificates').locator('.t-hit').click();
  // The State tile carries the Status key (its strip chip travels into it); no other tile shows Status
  const state = page.locator('.xo .tile.t-sel');
  const status = state.getByRole('button', { name: 'Status: Waiting. Change' });
  await expect(status).toBeVisible();
  await expect(state).toHaveAttribute('data-k', /^field:/);
  await expect(page.locator('.xo .tile.t-cust').filter({ hasText: 'Status' })).toHaveCount(0);
  await status.click();
  const picker = page.getByRole('dialog', { name: 'Status' });
  await expect(picker.getByRole('radio')).toHaveCount(11);
  await picker.getByRole('radio', { name: 'Booked' }).click();
  await expect(picker).toHaveCount(0);
  await expect(state.getByRole('button', { name: 'Status: Booked. Change' })).toBeFocused();
  await expect.poll(async () => {
    const task = await api.taskNamed('Renew infra certificates');
    const fields = await api.get<{ id: string; label: string; config: { options?: { id: string; label: string }[] } }[]>('/api/fields');
    const field = fields.find((f) => f.label === 'Status')!;
    return field.config.options?.find((o) => o.id === task.values[field.id])?.label;
  }).toBe('Booked');
});
