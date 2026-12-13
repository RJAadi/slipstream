/**
 * The Repeat tile's "next one" is worked out in the zone the server will use
 * when the task lands: the Settings time zone, else the server's (TZ), and
 * shown in the display zone. With Time zone on System, an Amsterdam browser
 * and a server in UTC, "At a set time 09:00" makes the next one at 09:00 UTC,
 * which the browser shows as 10:00 (11:00 in summer).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { BUILTIN_FIELDS, DEFAULT_SETTINGS, nextOccurrence, type Board, type RepeatRule, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { tasks: { patch: vi.fn(), addAlarm: vi.fn(), get: vi.fn() }, alarms: { delete: vi.fn() } } };
});

import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import StripAndCard from './fixtures/StripAndCard.svelte';
import { task as makeTask } from './fixtures/boards.ts';

const browserZone = process.env.TZ;

// jsdom has no Web Animations, ResizeObserver or matchMedia
beforeAll(() => {
  process.env.TZ = 'Europe/Amsterdam';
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

afterAll(() => {
  if (browserZone === undefined) delete process.env.TZ;
  else process.env.TZ = browserZone;
});

afterEach(() => {
  document.body.innerHTML = '';
});

const board = {
  id: 'ops', owner: 'test', createdAt: '', updatedAt: '', version: 1, name: 'Operations', code: null, position: 0,
  placement: 'main', sortMode: 'manual', faceFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
  notifyAtEta: null, cardFields: ['builtin:repeat'],
} as Board;

const RULE: RepeatRule = { freq: 'day', interval: 1, anchor: 'landed', time: '09:00' };

const hhmm = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(Date.parse(iso));

async function openCard(timeZone: string | null) {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.display.timeZone = timeZone;
  const state = new AppState({
    serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [board], sectors: [],
    fields: BUILTIN_FIELDS.map((f) => ({ ...f, owner: 'test', createdAt: '', updatedAt: '', version: 1 })),
    tasks: [makeTask('a', { title: 'Water the plants', repeat: RULE }) as Task], alarms: [], templates: [], channels: [],
    settings, notifications: [], auth: { required: false, exposedWithoutPasscode: false },
  });
  const time = new TimeStore(0);
  render(StripAndCard, { props: { state, time } });
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  const tile = within(document.querySelector<HTMLElement>('.xo')!).getByRole('region', { name: 'Repeat' });
  return { tile, time };
}

describe('the Repeat tile’s next occurrence', () => {
  it('with Time zone on System, is worked out in the server’s zone and shown in the browser’s', async () => {
    const { tile, time } = await openCard(null);
    const next = nextOccurrence(RULE, { prevEta: null, landedAt: Date.now(), tz: 'UTC' });

    expect(tile.textContent).toContain(`Next`);
    expect(tile.textContent).toContain(hhmm(next, 'Europe/Amsterdam'));
    expect(tile.textContent).not.toContain('09:00');
    time.stop();
  });

  it('with a Settings time zone, is worked out and shown in that zone', async () => {
    const { tile, time } = await openCard('America/New_York');
    expect(tile.textContent).toContain('09:00');
    time.stop();
  });
});
