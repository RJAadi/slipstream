/**
 * Carry 9: the board menu doesn't offer "Move to standby" for the only board
 * on main; it says why in the words Settings uses (LAST_MAIN).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import BoardHeader from '../src/board/BoardHeader.svelte';
import { LAST_MAIN } from '../src/settings/mainBoard.ts';
import { board } from './fixtures/boards.ts';

beforeAll(() => {
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation);
});
afterEach(() => (document.body.innerHTML = ''));

async function openMenu(onlyMain: boolean) {
  const onplacement = vi.fn();
  render(BoardHeader, {
    props: {
      board: board('ops', 'Operations'),
      summary: { count: 0, overdueMs: null, next: null },
      now: 0,
      clock: { tz: 'UTC', hour12: false },
      reduced: true,
      onlyMain,
      onsort: vi.fn(),
      onplacement,
    },
  });
  await fireEvent.click(screen.getByRole('button', { name: 'Operations board options' }));
  await tick();
  return { onplacement, item: screen.getByRole('menuitem', { name: 'Move to standby' }) };
}

describe('board menu', () => {
  it('for the only main board: Move to standby is disabled, with the reason, and does nothing', async () => {
    const { onplacement, item } = await openMenu(true);
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(document.body.textContent).toContain(LAST_MAIN);
    await fireEvent.click(item);
    expect(onplacement).not.toHaveBeenCalled();
  });

  it('with another board on main: Move to standby moves it', async () => {
    const { onplacement, item } = await openMenu(false);
    expect(item.getAttribute('aria-disabled')).toBeNull();
    expect(document.body.textContent).not.toContain(LAST_MAIN);
    await fireEvent.click(item);
    expect(onplacement).toHaveBeenCalledWith('standby');
  });
});
