import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { Board } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { get: vi.fn(), list: vi.fn(async () => []) },
      boards: { get: vi.fn(), patch: vi.fn(), manualOrder: vi.fn(), reorder: vi.fn() },
    },
  };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import type { TimeStore } from '../src/lib/time.svelte.ts';
import Boards from '../src/settings/sections/Boards.svelte';
import { NOW, boardsBootstrap, manualOrderAnswer, task } from './fixtures/boards.ts';

const boardsApi = api.boards as unknown as Record<string, ReturnType<typeof vi.fn>>;

beforeAll(() => {
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation);
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

async function openBoards(edit: (b: ReturnType<typeof boardsBootstrap>) => void = () => {}) {
  const bootstrap = boardsBootstrap();
  edit(bootstrap);
  const state = new AppState(bootstrap);
  render(Boards, { props: { state, time: { now: NOW } as TimeStore, reduced: true } });
  const row = (name: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('.st-row')).find((r) => r.textContent?.includes(name))!;
  return { state, row };
}

const radio = (group: string, name: string) =>
  screen.getByRole('radiogroup', { name: group }).querySelector<HTMLButtonElement>(`[role="radio"]:nth-child(${['ETA', 'Priority', 'ETA + priority', 'Manual'].indexOf(name) + 1})`)!;

describe('Settings → Boards', () => {
  it('arrow keys across Sort send one PATCH, with where they stop', async () => {
    const { state, row } = await openBoards();
    boardsApi.patch.mockImplementation(async (id: string, p: Partial<Board>) => ({ ...state.boards.find((b) => b.id === id)!, ...p, version: 2 }));
    await fireEvent.click(row('Operations'));
    await tick();
    const eta = radio('Sort Operations', 'ETA');
    eta.focus();
    await fireEvent.keyDown(eta, { key: 'ArrowRight' });
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(boardsApi.patch).toHaveBeenCalledTimes(1);
    expect(boardsApi.patch).toHaveBeenCalledWith('ops', { sortMode: 'blend', version: 1 });
    expect(boardsApi.manualOrder).not.toHaveBeenCalled();
  });

  it('landing on Manual sends the order on screen once, after the board’s change already on its way', async () => {
    const { state, row } = await openBoards();
    const first = deferred<Board>();
    boardsApi.patch.mockReturnValueOnce(first.promise);
    boardsApi.manualOrder.mockImplementation(async (id: string, ids: string[]) => manualOrderAnswer(state, id, ids));
    await fireEvent.click(row('Operations'));
    await tick();
    // Priority by click (sent now), then the arrow to ETA + priority and on to Manual
    await fireEvent.click(radio('Sort Operations', 'Priority'));
    expect(boardsApi.patch).toHaveBeenCalledWith('ops', { sortMode: 'priority', version: 1 });
    radio('Sort Operations', 'Priority').focus();
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(boardsApi.patch).toHaveBeenCalledTimes(1);
    // The board's change is still on its way, so the manual order waits
    expect(boardsApi.manualOrder).not.toHaveBeenCalled();
    first.resolve({ ...state.boards.find((b) => b.id === 'ops')!, sortMode: 'priority', version: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(boardsApi.manualOrder).toHaveBeenCalledTimes(1);
    // All three have priority 1, so Priority shows them by ETA: a, b, c
    expect(boardsApi.manualOrder).toHaveBeenCalledWith('ops', ['a', 'b', 'c']);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.boards.find((b) => b.id === 'ops')!.sortMode).toBe('manual');
  });

  it('Standby is off for the only board on main, and says why', async () => {
    const { row } = await openBoards((b) => {
      b.boards = b.boards.map((x) => (x.id === 'home' ? { ...x, placement: 'standby' as const } : x));
    });
    await fireEvent.click(row('Operations'));
    await tick();
    const standby = screen.getByRole('radiogroup', { name: 'Operations shows on' }).querySelectorAll<HTMLButtonElement>('[role="radio"]')[1];
    expect(standby.disabled).toBe(true);
    expect(document.body.textContent).toContain('This is the only board on main. Show another board on main first.');
    await fireEvent.click(standby);
    await vi.advanceTimersByTimeAsync(1000);
    expect(boardsApi.patch).not.toHaveBeenCalled();
  });

  it('a board with another on main can go to standby', async () => {
    const { row } = await openBoards();
    await fireEvent.click(row('Operations'));
    await tick();
    const standby = screen.getByRole('radiogroup', { name: 'Operations shows on' }).querySelectorAll<HTMLButtonElement>('[role="radio"]')[1];
    expect(standby.disabled).toBe(false);
  });

  it('a row counts the tasks the board’s header counts (not holding or landed ones)', async () => {
    const { state, row } = await openBoards((b) => {
      b.tasks.push(
        task('held', { holdUntil: new Date(NOW + 3_600_000).toISOString() }),
        task('done', { status: 'landed', landedAt: new Date(NOW - 60_000).toISOString() })
      );
    });
    const header = state.boardView('ops', NOW).active.length;
    expect(header).toBe(3);
    expect(row('Operations').textContent).toContain('3 tasks');
  });
});
