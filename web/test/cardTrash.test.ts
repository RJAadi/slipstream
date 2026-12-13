/**
 * Finding 4: with Settings → Behaviour → confirm before trash on, the card's
 * Trash asks over the open card. Cancel keeps the card open with focus on
 * Trash; Move to trash closes the card and trashes the task, asking once.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { tasks: { trash: vi.fn(), restore: vi.fn(), get: vi.fn() } } };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import { confirms } from '../src/ui/confirm.svelte.ts';
import ConfirmHost from '../src/ui/ConfirmHost.svelte';
import StripAndCard from './fixtures/StripAndCard.svelte';

const tasksApi = api.tasks as unknown as Record<string, ReturnType<typeof vi.fn>>;

// jsdom has no Web Animations, ResizeObserver, matchMedia or CSS.escape
beforeAll(() => {
  globalThis.CSS ??= { escape: (s: string) => s.replace(/["\\]/g, '\\$&') } as typeof CSS;
  Element.prototype.animate = vi.fn(
    () =>
      ({
        finished: Promise.resolve(),
        cancel() {},
        finish() {},
        reverse() {},
        playState: 'finished',
        currentTime: 0,
        effect: { getComputedTiming: () => ({ progress: 1 }), getTiming: () => ({}) },
      }) as unknown as Animation
  );
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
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
  confirms.current?.answer(false);
  document.body.innerHTML = '';
});

const board = {
  id: 'b1', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
  placement: 'main', sortMode: 'blend', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null,
  dueSoonWindowMs: null, notifyAtEta: null,
} as Board;

const task: Task = {
  id: 'a', boardId: 'b1', title: 'Call the dentist', sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
  timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
  holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
  values: {}, checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
  owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1,
};

async function settle() {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

async function setup(confirmTrash: boolean) {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.behaviour.confirmTrash = confirmTrash;
  const state = new AppState({
    serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [], fields: [],
    tasks: [structuredClone(task)], alarms: [], templates: [], channels: [], settings, notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  });
  tasksApi.trash.mockImplementation(async () => ({ ...state.tasksById.get('a')!, trashedAt: new Date().toISOString(), version: 2 }));
  const time = new TimeStore(0);
  render(StripAndCard, { props: { state, time } });
  render(ConfirmHost);
  await settle();
  return { state, time };
}

const cardOpen = () => !!document.querySelector('.xo');

async function pressTrash() {
  const trash = screen.getByRole('button', { name: 'Trash' });
  trash.focus();
  await fireEvent.click(trash);
  await settle();
  return trash;
}

describe('the card’s Trash, with confirm before trash on', () => {
  it('asks over the open card; Cancel keeps the card open with focus on Trash', async () => {
    const { time } = await setup(true);
    const trash = await pressTrash();
    expect(screen.getByRole('alertdialog', { name: 'Move to trash?' })).toBeTruthy();
    expect(cardOpen()).toBe(true);

    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(cardOpen()).toBe(true);
    expect(document.activeElement).toBe(trash);
    expect(tasksApi.trash).not.toHaveBeenCalled();

    // Escape on the question is Cancel too, and leaves the card open
    await pressTrash();
    await fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await settle();
    expect(cardOpen()).toBe(true);
    expect(document.activeElement).toBe(trash);
    time.stop();
  });

  it('Move to trash closes the card and trashes the task, asking only once', async () => {
    const { state, time } = await setup(true);
    await pressTrash();
    await fireEvent.click(screen.getByRole('button', { name: 'Move to trash' }));
    await settle();
    expect(confirms.current).toBeNull();
    expect(cardOpen()).toBe(false);
    expect(tasksApi.trash).toHaveBeenCalledTimes(1);
    expect(state.tasksById.get('a')!.trashedAt).not.toBeNull();
    expect(state.snack?.action?.label).toBe('Undo');
    time.stop();
  });
});

describe('the card’s Trash, with confirm before trash off', () => {
  it('closes the card and trashes the task without asking', async () => {
    const { time } = await setup(false);
    await pressTrash();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(cardOpen()).toBe(false);
    expect(tasksApi.trash).toHaveBeenCalledTimes(1);
    time.stop();
  });
});
