/**
 * A long checklist on the card (as the reference card does): more than five
 * items show the first five and a "+N more" row, whose name says what it
 * counts; pressing it lists the rest.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { BUILTIN_FIELDS, DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';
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

// The built-in field library, so the card knows its Checklist tile
const fields = BUILTIN_FIELDS.map((f) => ({ ...f, owner: 'test', createdAt: '', updatedAt: '', version: 1 }));

const board = {
  id: 'b1', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: 'OPS', position: 0,
  placement: 'main', sortMode: 'blend', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null,
  dueSoonWindowMs: null, notifyAtEta: null,
} as Board;

function task(items: number): Task {
  return {
    id: 'a', boardId: 'b1', title: 'Renew infra certificates', sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
    timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
    holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
    values: {}, repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
    checklist: Array.from({ length: items }, (_, i) => ({ id: `c${i}`, text: `Step ${i + 1}`, done: i < 2 })),
    owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1,
  };
}

async function settle() {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

async function openCard(items: number) {
  const state = new AppState({
    serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [], fields, tasks: [task(items)],
    alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  });
  const time = new TimeStore(0);
  render(StripAndCard, { props: { state, time } });
  await settle();
  return time;
}

const listed = () => Array.from(document.querySelectorAll('.xo .chk-list [data-item]')).length;

describe('a long checklist on the card', () => {
  it('lists five of nine items and a "+4 more" row named for what it counts', async () => {
    const time = await openCard(9);
    expect(listed()).toBe(5);
    const more = screen.getByRole('button', { name: 'Show 4 more checklist items' });
    expect(more.textContent?.trim()).toBe('+4 more');
    await fireEvent.click(more);
    await settle();
    expect(listed()).toBe(9);
    expect(screen.queryByRole('button', { name: /more checklist item/ })).toBeNull();
    time.stop();
  });

  it('caps six items too, with "+1 more" for the sixth', async () => {
    const time = await openCard(6);
    expect(listed()).toBe(5);
    expect(screen.getByRole('button', { name: 'Show 1 more checklist item' }).textContent?.trim()).toBe('+1 more');
    time.stop();
  });

  it('lists five items in full, with no row', async () => {
    const time = await openCard(5);
    expect(listed()).toBe(5);
    expect(screen.queryByRole('button', { name: /more checklist item/ })).toBeNull();
    time.stop();
  });
});
