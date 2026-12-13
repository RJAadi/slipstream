/**
 * The main board row: Load demo opens on the demo layout (its boards in
 * front, the empty first-run boards gone), and a board past the window's
 * columns is never silently off-screen.
 */

import { test, expect, openBoard, boardEl, escapeRe } from './fixtures.ts';

test('Load demo puts the demo boards in front and drops the empty first-run boards', async ({ page, api }) => {
  await api.loadDemo();
  await openBoard(page);
  await expect(page.locator('.boards section.board .bh-name')).toHaveText(['Operations', 'Home', 'Learning']);
  await expect(page.locator('.sb-tucked .bh-name')).toHaveText(['Finance', 'Travel', 'Ideas', 'Health']);
});

test('a fourth main board gets an edge cue that brings it into view', async ({ page, api }) => {
  await api.loadDemo();
  await api.post('/api/boards', { name: 'Side projects', placement: 'main', position: 99, sortMode: 'eta', faceFields: [], cardFields: [] });
  await openBoard(page);

  const next = page.getByRole('button', { name: 'Show Side projects' });
  await expect(next).toBeVisible();
  await expect(page.locator('.boards-area')).toHaveAttribute('data-off', 'after');
  await expect(page.getByRole('button', { name: /^Show Operations/ })).toHaveCount(0);

  await next.click();
  await expect(boardEl(page, 'Side projects')).toBeInViewport({ ratio: 0.9 });
  await expect(page.getByRole('button', { name: 'Show Operations' })).toBeVisible();
  await expect(next).toHaveCount(0);
  await expect(page.locator('.boards-area')).toHaveAttribute('data-off', 'before');
});

test('with two boards out of view, each cue counts the others on its own side', async ({ page, api }) => {
  await api.loadDemo();
  for (const [i, name] of ['Side projects', 'Garden'].entries()) {
    await api.post('/api/boards', { name, placement: 'main', position: 99 + i, sortMode: 'eta', faceFields: [], cardFields: [] });
  }
  await openBoard(page);
  await expect(page.getByRole('button', { name: 'Show Side projects (1 more after it)' })).toBeVisible();

  // Scrolled to the end, Operations and Home are out of view to the left: Home is the nearer
  await page.locator('.boards').evaluate((row) => row.scrollTo({ left: row.scrollWidth, behavior: 'instant' }));
  await expect(page.getByRole('button', { name: 'Show Home (1 more before it)' })).toBeVisible();
});

test('icon buttons fade their state layer in 100 ms, as the reference\'s do', async ({ page, api }) => {
  await api.loadDemo();
  await openBoard(page);
  const buttons = page.locator('.icon-btn');
  expect(await buttons.count()).toBeGreaterThan(3);
  const fades = await buttons.evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el, '::before').transitionDuration))]);
  expect(fades).toEqual(['0.1s']);
});

test('strip chips that don\'t fit give way to a +N chip, never clipped mid-word', async ({ page, api }) => {
  await api.loadDemo();
  const fields = await api.get<{ id: string; key: string; label: string; builtin: boolean }[]>('/api/fields');
  const id = (match: (f: (typeof fields)[number]) => boolean) => fields.find(match)!.id;
  const ops = await api.board('Operations');
  await api.patch(`/api/boards/${ops.id}`, {
    version: ops.version,
    faceFields: [id((f) => f.builtin && f.key === 'checklist'), id((f) => f.label === 'Status'), id((f) => f.label === 'Tags')],
  });
  await openBoard(page);

  const renew = boardEl(page, 'Operations').locator('.task[data-id]').filter({ hasText: 'Renew infra certificates' });
  const more = renew.locator('.fc-more');
  await expect(more).toBeVisible();
  await expect(more.locator('.n')).toHaveText(/^\+\d$/);
  // A screen reader hears what the +N stands for, in the strip's description, as the tooltip names it
  const n = Number((await more.locator('.n').textContent())!.slice(1));
  const names = (await more.getAttribute('title'))!;
  expect(names.split(', ')).toHaveLength(n);
  await expect(renew.locator('.t-hit')).toHaveAccessibleDescription(new RegExp(`\\+${n} more: ${escapeRe(names)}$`));
  const clipped = await boardEl(page, 'Operations').evaluate((board) =>
    Array.from(board.querySelectorAll<HTMLElement>('.task[data-id] .t-fields')).flatMap((row) => {
      const right = row.getBoundingClientRect().right;
      return Array.from(row.children)
        .filter((chip) => (chip as HTMLElement).offsetParent && chip.getBoundingClientRect().right > right + 0.5)
        .map((chip) => chip.textContent);
    })
  );
  expect(clipped).toEqual([]);
});
