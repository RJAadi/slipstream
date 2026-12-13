import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { get: vi.fn() },
      boards: { get: vi.fn(), patch: vi.fn(), manualOrder: vi.fn() },
    },
  };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import Board from '../src/board/Board.svelte';
import { NOW, boardsBootstrap, manualOrderAnswer } from './fixtures/boards.ts';

const boardsApi = api.boards as unknown as Record<string, ReturnType<typeof vi.fn>>;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeAll(() => {
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation);
  const inert = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = inert as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver = inert as unknown as typeof IntersectionObserver;
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

function renderOps() {
  const state = new AppState(boardsBootstrap());
  const ops = () => state.boards.find((b) => b.id === 'ops')!;
  const clock = { tz: 'UTC', hour12: false };
  const view = render(Board, { props: { board: ops(), state, now: NOW, clock, reduced: true } });
  const shown = () => Array.from(view.container.querySelectorAll<HTMLElement>('[data-list="active"] .task[data-id]')).map((el) => el.dataset.id);
  return { state, ops, view, shown };
}

async function pickSort(label: string) {
  await fireEvent.click(screen.getByRole('button', { name: /^Sort:/ }));
  await tick();
  const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')).find((el) => el.textContent?.trim() === label);
  expect(item, label).toBeTruthy();
  await fireEvent.click(item!);
  await flush();
  await flush();
}

describe('board sort menu', () => {
  it('switching to Manual keeps the order on screen', async () => {
    const { state, ops, view, shown } = renderOps();
    boardsApi.manualOrder.mockImplementation(async (id: string, order: string[]) => manualOrderAnswer(state, id, order));
    // By ETA: a, b, c; the ranks alone would say c, b, a
    expect(shown()).toEqual(['a', 'b', 'c']);

    await pickSort('Manual');

    expect(boardsApi.manualOrder).toHaveBeenCalledTimes(1);
    expect(boardsApi.manualOrder).toHaveBeenCalledWith('ops', ['a', 'b', 'c']);
    expect(boardsApi.patch).not.toHaveBeenCalled();
    expect(ops().sortMode).toBe('manual');
    await view.rerender({ board: ops() });
    expect(shown()).toEqual(['a', 'b', 'c']);
    expect(state.snack?.message).toBe('Operations now sorts by manual order');
  });

  it('other sorts still go through the board patch', async () => {
    const { ops } = renderOps();
    boardsApi.patch.mockImplementation(async (_id: string, patch: object) => ({ ...ops(), ...patch, version: 2 }));

    await pickSort('Priority');

    expect(boardsApi.patch).toHaveBeenCalledWith('ops', { sortMode: 'priority', version: 1 });
    expect(boardsApi.manualOrder).not.toHaveBeenCalled();
  });
});
