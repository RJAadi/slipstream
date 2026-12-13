/**
 * The main board row: Load demo opens on the demo layout (its boards in
 * front, the empty first-run boards gone), and a board past the window's
 * columns is never silently off-screen.
 */

import { test, expect, openBoard, boardEl } from './fixtures.ts';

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
