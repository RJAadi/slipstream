/**
 * Drag and drop (spec §11: drag between main boards, into a revealed standby
 * board and onto a tucked header; manual reorder), on the demo boards:
 * Operations, Home (by ETA) and Learning on main; Finance, Travel, Ideas
 * (manual) and Health on standby.
 */

import type { Page } from '@playwright/test';
import { test, expect, openBoard, strip, boardEl, tucked, titlesOn, snackbar, settled, escapeRe, type Api } from './fixtures.ts';

/** How long the pointer rests on a tucked header before its board springs open (dnd/drag.ts). */
const SPRING_OPEN_MS = 600;

/** Press on a strip and move, in steps, to (x, y); the button stays down until `drop`. */
async function dragTo(page: Page, title: string, x: number, y: number) {
  const from = (await strip(page, title).boundingBox())!;
  const sx = from.x + 160;
  const sy = from.y + from.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  const steps = 16;
  for (let i = 1; i <= steps; i++) await page.mouse.move(sx + ((x - sx) * i) / steps, sy + ((y - sy) * i) / steps);
  // The drag is under way: the strip lifted and the gap followed the pointer
  await expect(page.locator('.drag-layer .drag-ghost')).toHaveCount(1);
}

async function drop(page: Page) {
  await page.mouse.up();
  await expect(page.locator('.drag-layer')).toHaveCount(0);
}

/** A point on the lower half of a strip: a drop there goes after it. */
async function below(page: Page, title: string) {
  const b = (await strip(page, title).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height * 0.75 };
}

/** A point on the upper half of a strip: a drop there goes before it. */
async function above(page: Page, title: string) {
  const b = (await strip(page, title).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height * 0.25 };
}

/** A task's strip in one board's active list. */
const stripOn = (page: Page, board: string, title: string) =>
  boardEl(page, board)
    .locator('.task-list[data-list="active"] .task[data-id]')
    .filter({ has: page.locator('.t-title', { hasText: new RegExp(`^${escapeRe(title)}$`) }) });

/** The gap opened where the pointer is: its y lies inside the placeholder, once the strips have glided to their places. */
async function expectGapUnder(page: Page, board: string, y: number) {
  const gap = boardEl(page, board).locator('.task-list[data-list="active"] > li.task-ph');
  await expect
    .poll(async () => {
      const b = (await gap.boundingBox())!;
      return y < b.y ? 'the pointer is above the gap' : y > b.y + b.height ? 'the pointer is below the gap' : 'in the gap';
    })
    .toBe('in the gap');
}

/** Where the gap is on a board, among the strips that stay (the lifted one left out). */
const gapIndex = (page: Page, board: string) =>
  boardEl(page, board)
    .locator('.task-list[data-list="active"] > li:not(.is-drag-src)')
    .evaluateAll((lis) => lis.findIndex((li) => li.classList.contains('task-ph')));

/** A board's open tasks in the server's manual-rank order (what a manual board shows). */
async function byRank(api: Api, board: string) {
  const { id } = await api.board(board);
  return (await api.tasks('board'))
    .filter((t) => t.boardId === id && !t.landedAt && !(t.holdUntil && Date.parse(t.holdUntil) > Date.now()))
    .sort((a, b) => (a.manualRank < b.manualRank ? -1 : a.manualRank > b.manualRank ? 1 : 0))
    .map((t) => t.title);
}

test.beforeEach(async ({ api }) => {
  await api.loadDemo();
});

test('a task drags from one main board to another', async ({ page, api }) => {
  await openBoard(page);
  const p = await below(page, 'Pick up the parcel');
  await dragTo(page, 'Standup notes', p.x, p.y);
  await expect(boardEl(page, 'Home')).toHaveClass(/is-drop-target/);
  await drop(page);

  // In Home's list now, and out of Operations'
  await expect(stripOn(page, 'Home', 'Standup notes')).toHaveCount(1);
  await expect(stripOn(page, 'Operations', 'Standup notes')).toHaveCount(0);
  await expect(snackbar(page).locator('.snackbar-text')).toHaveText('Moved Standup notes to Home');
  await expect(snackbar(page).locator('.snackbar-act')).toHaveText('Undo');
  const home = await api.board('Home');
  await expect.poll(async () => (await api.taskNamed('Standup notes')).boardId).toBe(home.id);
});

test('a task drags into a revealed standby board, which keeps the drop place (manual)', async ({ page, api }) => {
  await openBoard(page);
  await tucked(page, 'Ideas').click();
  const ideas = boardEl(page, 'Ideas');
  await expect(page.locator('.sb-open').locator('section.board')).toHaveCount(1);
  await expect(ideas.locator('.task-list[data-list="active"] .t-title').first()).toBeVisible();
  // The split has grown to its height (the strips are where they stay)
  await settled(page);
  const before = await titlesOn(page, 'Ideas');

  // Into the middle of the list: the task lands where the gap opened
  const p = await below(page, before[1]);
  await dragTo(page, 'Read RFC 9110', p.x, p.y);
  await expect(ideas).toHaveClass(/is-drop-target/);
  await expectGapUnder(page, 'Ideas', p.y);
  const at = await gapIndex(page, 'Ideas');
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(before.length);
  await drop(page);

  const want = [...before.slice(0, at), 'Read RFC 9110', ...before.slice(at)];
  await expect(ideas.locator('.task-list[data-list="active"] > li .t-title')).toHaveText(want);
  expect(await titlesOn(page, 'Learning')).not.toContain('Read RFC 9110');
  await expect.poll(() => byRank(api, 'Ideas')).toEqual(want);
});

test('a drop on a tucked standby header moves the task into that board and its count goes up by one', async ({ page, api }) => {
  await openBoard(page);
  const header = tucked(page, 'Health');
  const count = Number(await header.locator('.bh-count').textContent());
  const h = (await header.boundingBox())!;

  // Resting on the header for SPRING_OPEN_MS would open the board, and the drop would go into it instead.
  // So the drag comes up to just above the header, enters it with one move and lifts straight away:
  // only the drop-ring check and the lift fall within the spring-open time, and the test says if they didn't.
  await dragTo(page, 'Learn Svelte 5 runes', h.x + h.width / 2, h.y - 16);
  await expect(header).not.toHaveClass(/is-drop/);
  const entered = Date.now();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await expect(header).toHaveClass(/is-drop/);
  await page.mouse.up();
  expect(Date.now() - entered, 'the lift came before the board could spring open').toBeLessThan(SPRING_OPEN_MS);
  await expect(page.locator('.drag-layer')).toHaveCount(0);

  await expect(header.locator('.bh-count')).toHaveText(String(count + 1));
  expect(await titlesOn(page, 'Learning')).not.toContain('Learn Svelte 5 runes');
  await expect(snackbar(page).locator('.snackbar-text')).toHaveText('Moved Learn Svelte 5 runes to Health');
  const health = await api.board('Health');
  await expect.poll(async () => (await api.taskNamed('Learn Svelte 5 runes')).boardId).toBe(health.id);
  // Still tucked: the drop didn't open it
  await expect(page.locator('.sb-open')).toHaveCount(0);
});

test('on a manual board a drag reorders the tasks, and the order holds after a reload', async ({ page, api }) => {
  const home = await api.board('Home');
  await api.patch(`/api/boards/${home.id}`, { sortMode: 'manual', version: home.version });
  await openBoard(page);
  const before = await titlesOn(page, 'Home');
  expect(before.length).toBeGreaterThanOrEqual(4);
  const last = before.at(-1)!;

  // Up to the top of the second strip: the gap opens there, between the first two
  const p = await above(page, before[1]);
  await dragTo(page, last, p.x, p.y);
  await expectGapUnder(page, 'Home', p.y);
  const at = await gapIndex(page, 'Home');
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(before.length - 1);
  await drop(page);

  const rest = before.slice(0, -1);
  const want = [...rest.slice(0, at), last, ...rest.slice(at)];
  await expect(boardEl(page, 'Home').locator('.task-list[data-list="active"] > li .t-title')).toHaveText(want);
  await expect.poll(() => byRank(api, 'Home')).toEqual(want);
  // A reorder within a board says nothing about a move
  await expect(snackbar(page)).toHaveCount(0);

  await openBoard(page);
  await expect(boardEl(page, 'Home').locator('.task-list[data-list="active"] > li .t-title')).toHaveText(want);
});

test('on a sorted board a drop snaps back to the sorted place, and "Switch to manual" keeps the drop', async ({ page, api }) => {
  await openBoard(page);
  const before = await titlesOn(page, 'Home');
  expect(before.indexOf('Boiler service')).toBeGreaterThan(0);
  const boiler = await api.taskNamed('Boiler service');

  const p = await above(page, before[0]);
  await dragTo(page, 'Boiler service', p.x, p.y);
  // The gap opens at the top while dragging
  await expect(boardEl(page, 'Home').locator('.task-list[data-list="active"] > li').first()).toHaveClass(/task-ph/);
  await drop(page);

  // Back where the sort puts it, and nothing sent
  await expect(boardEl(page, 'Home').locator('.task-list[data-list="active"] > li .t-title')).toHaveText(before);
  await expect(snackbar(page).locator('.snackbar-text')).toHaveText('This board sorts by ETA');
  const act = snackbar(page).locator('.snackbar-act');
  await expect(act).toHaveText('Switch to manual');
  expect((await api.board('Home')).sortMode).toBe('eta');
  const kept = await api.task(boiler.id);
  expect({ boardId: kept.boardId, manualRank: kept.manualRank, version: kept.version }).toEqual({
    boardId: boiler.boardId,
    manualRank: boiler.manualRank,
    version: boiler.version,
  });

  await act.click();
  const want = ['Boiler service', ...before.filter((t) => t !== 'Boiler service')];
  await expect(boardEl(page, 'Home').locator('.task-list[data-list="active"] > li .t-title')).toHaveText(want);
  await expect(snackbar(page).locator('.snackbar-text')).toHaveText('Home now sorts by manual order');
  await expect(boardEl(page, 'Home').locator('.board-head .chip')).toHaveText(/Manual/);
  await expect.poll(async () => (await api.board('Home')).sortMode).toBe('manual');
  await expect.poll(() => byRank(api, 'Home')).toEqual(want);
});
