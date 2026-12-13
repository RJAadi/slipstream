import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { tasks: { land: vi.fn(), get: vi.fn() } } };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import StripAndCard from './fixtures/StripAndCard.svelte';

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
  document.body.innerHTML = '';
});

const board = {
  id: 'b1', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
  placement: 'main', sortMode: 'blend', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null,
  dueSoonWindowMs: null, notifyAtEta: null,
} as Board;

function task(over: Partial<Task> = {}): Task {
  return {
    id: 'a', boardId: 'b1', title: 'Call the dentist', sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
    timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
    holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
    values: {}, checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
    owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1, ...over,
  };
}

async function settle() {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

function setup() {
  const state = new AppState({
    serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [], fields: [], tasks: [task()],
    alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  });
  const time = new TimeStore(0);
  render(StripAndCard, { props: { state, time } });
  return { state, time };
}

describe('focus when a task card closes', () => {
  it('returns to the strip the card came from', async () => {
    const { time } = setup();
    await settle();
    // The card took focus once open (the strip was hidden meanwhile)
    expect(document.querySelector('.xo')?.contains(document.activeElement)).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect(document.querySelector('.xo')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('.task[data-id="a"] .t-hit'));
    time.stop();
  });

  it('follows the strip when the card’s action moves it (Land puts it in the landed list)', async () => {
    (api.tasks.land as ReturnType<typeof vi.fn>).mockImplementation(async () => ({
      task: task({ status: 'landed', landedAt: new Date().toISOString(), version: 2 }),
      next: null,
    }));
    const { state, time } = setup();
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Land' }));
    await settle();
    expect(document.querySelector('.xo')).toBeNull();
    expect(state.tasksById.get('a')!.status).toBe('landed');
    expect(document.activeElement).toBe(document.querySelector('.landed .t-hit'));
    // The landing offers Undo
    expect(state.snack?.action?.label).toBe('Undo');
    time.stop();
  });
});
