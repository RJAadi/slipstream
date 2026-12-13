import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import KeyedCard from './fixtures/KeyedCard.svelte';

// jsdom has no Web Animations, ResizeObserver or matchMedia
beforeAll(() => {
  const animation = () =>
    ({
      finished: Promise.resolve(),
      cancel() {},
      finish() {},
      reverse() {},
      play() {},
      pause() {},
      playState: 'finished',
      currentTime: 0,
      effect: { getComputedTiming: () => ({ progress: 1 }), getTiming: () => ({}) },
    }) as unknown as Animation;
  Element.prototype.animate = vi.fn(animation);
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
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

afterEach(() => {
  document.body.innerHTML = '';
});

function task(id: string, title: string): Task {
  return {
    id, boardId: 'b1', title, sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta', timerDurationMs: null,
    dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false, holdUntil: null,
    manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null, values: {},
    checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
    owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1,
  };
}

describe('swapping one open task card for another', () => {
  it('removes only the old card: nothing else in <body> goes, and no stray nodes stay behind', async () => {
    const board = {
      id: 'b1', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
      placement: 'main', sortMode: 'blend', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null,
      dueSoonWindowMs: null, notifyAtEta: null,
    } as Board;
    const state = new AppState({
      serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [], fields: [],
      tasks: [task('a', 'First task'), task('b', 'Second task')], alarms: [], templates: [], channels: [],
      settings: structuredClone(DEFAULT_SETTINGS), notifications: [], auth: { required: false, exposedWithoutPasscode: false },
    });
    const time = new TimeStore(0);

    const { container, rerender } = render(KeyedCard, { props: { state, time, id: 'a' } });
    await tick();
    expect(document.querySelectorAll('.xo')).toHaveLength(1);
    // Something else lands in <body> after the card: a toast, a menu, another app's node
    const later = document.body.appendChild(document.createElement('aside'));
    const hostNodes = container.childNodes.length;

    await rerender({ state, time, id: 'b' });
    await tick();

    expect(later.isConnected).toBe(true);
    expect(container.querySelector('.after')).not.toBeNull();
    expect(container.childNodes.length).toBe(hostNodes);
    const cards = document.querySelectorAll('.xo');
    expect(cards).toHaveLength(1);
    expect(cards[0].getAttribute('aria-label')).toBe('Second task');
    time.stop?.();
  });
});
