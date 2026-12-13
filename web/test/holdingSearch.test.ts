/**
 * Finding 34: a search hit held in a closed Holding stack is said on its
 * header (the search ring and "· 1 match"), so it isn't lost from the board.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { Task } from '@slipstream/shared';
import HoldingStack from '../src/board/HoldingStack.svelte';
import type { StripContext } from '../src/board/context.ts';
import { search } from '../src/search/search.svelte.ts';
import { task, NOW, at } from './fixtures/boards.ts';

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  search.query = '';
  document.body.innerHTML = '';
});

const ctx: StripContext = {
  sectorsById: new Map(),
  fieldsById: new Map(),
  faceFields: [],
  now: NOW,
  clock: { tz: 'UTC', hour12: false },
  reduced: true,
};

const held: Task[] = [
  task('domain', { title: 'Renew example.net domain', holdUntil: at(30) }),
  task('lease', { title: 'Sign the lease', holdUntil: at(90) }),
  task('renewal', { title: 'Renew the parking permit', holdUntil: at(120) }),
];

async function mount(query: string, tasks = held) {
  search.query = query;
  render(HoldingStack, { props: { tasks, boardId: 'ops', ctx } });
  await tick();
  return screen.getByRole('button', { name: /^Holding/ });
}

describe('the Holding header during a search', () => {
  it('rings and counts the held tasks that match, while the stack is closed', async () => {
    const header = await mount('example');
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(header.classList.contains('search-hit')).toBe(true);
    expect(header.querySelector('.h-match')?.textContent).toBe('· 1 match');
  });

  it('says matches for more than one', async () => {
    const header = await mount('renew');
    expect(header.querySelector('.h-match')?.textContent).toBe('· 2 matches');
  });

  it('has neither when no held task matches, or nothing is searched', async () => {
    for (const q of ['dentist', '']) {
      const header = await mount(q);
      expect(header.classList.contains('search-hit'), q).toBe(false);
      expect(header.querySelector('.h-match'), q).toBeNull();
      document.body.innerHTML = '';
    }
  });
});
