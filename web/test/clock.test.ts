/**
 * The header clock (carry 7) follows Settings → Appearance → Clock: 12 or 24
 * hours, and local, UTC or both (local, a divider, then UTC, as the
 * reference header shows them). Local is the display zone, else the browser's.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { DEFAULT_SETTINGS, type Settings } from '@slipstream/shared';
import Clock from '../src/app/Clock.svelte';
import { clockParts, nextClockShow } from '../src/app/clock.ts';
import { mergeSettings, type SettingsChange } from '../src/lib/settings.ts';
import type { AppState } from '../src/lib/state.svelte.ts';
import type { TimeStore } from '../src/lib/time.svelte.ts';

const NOW = Date.parse('2026-12-13T14:30:05Z');
const settings = (change: SettingsChange): Settings =>
  mergeSettings(mergeSettings(DEFAULT_SETTINGS, { display: { timeZone: 'Europe/Amsterdam' } }), change);

afterEach(() => (document.body.innerHTML = ''));

describe('header clock', () => {
  it('shows local (with seconds), UTC, or both, in 24 h', () => {
    expect(clockParts(NOW, settings({ display: { clock: { show: 'local' } } }))).toEqual([{ zone: 'local', time: '15:30:05', label: 'local' }]);
    expect(clockParts(NOW, settings({ display: { clock: { show: 'utc' } } }))).toEqual([{ zone: 'utc', time: '14:30', label: 'UTC' }]);
    expect(clockParts(NOW, settings({ display: { clock: { show: 'both' } } }))).toEqual([
      { zone: 'local', time: '15:30:05', label: 'local' },
      { zone: 'utc', time: '14:30', label: 'UTC' },
    ]);
  });

  it('in 12 h', () => {
    expect(clockParts(NOW, settings({ display: { clock: { show: 'both', hour12: true } } })).map((p) => p.time)).toEqual(['3:30:05 PM', '2:30 PM']);
  });

  it('local is the browser’s zone when Settings leaves it to the system', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const expected = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(NOW);
    expect(clockParts(NOW, settings({ display: { timeZone: null } }))[0].time).toBe(expected);
  });

  it('renders the parts with a divider between them', () => {
    const state = { settings: settings({ display: { clock: { show: 'both' } } }) } as AppState;
    const { container } = render(Clock, { props: { state, time: { now: NOW } as TimeStore } });
    const clock = container.querySelector('.clock')!;
    expect(clock.textContent?.replace(/\s+/g, ' ').trim()).toBe('15:30:05 local 14:30 UTC');
    expect(clock.querySelectorAll('.clk-div')).toHaveLength(1);
  });

  it('defaults to local and UTC, as the reference header does', () => {
    expect(DEFAULT_SETTINGS.display.clock.show).toBe('both');
    expect(clockParts(NOW, settings({})).map((p) => p.zone)).toEqual(['local', 'utc']);
  });

  it('a click cycles both → local → UTC → both', () => {
    expect(nextClockShow('both')).toBe('local');
    expect(nextClockShow('local')).toBe('utc');
    expect(nextClockShow('utc')).toBe('both');
  });

  it('is a button that saves the next choice to the setting Appearance shows', async () => {
    const patchSettings = vi.fn(async () => true);
    const state = { settings: settings({ display: { clock: { show: 'both' } } }), patchSettings, toast: vi.fn() } as unknown as AppState;
    const { container } = render(Clock, { props: { state, time: { now: NOW } as TimeStore } });
    const clock = container.querySelector('button.clock')!;
    expect(clock).not.toBeNull();
    expect(clock.getAttribute('aria-label')).toBe('Clock: 15:30:05 local, 14:30 UTC. Click to change what it shows');
    await fireEvent.click(clock);
    expect(patchSettings).toHaveBeenCalledWith({ display: { clock: { show: 'local' } } });
  });
});
