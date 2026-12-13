import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import Standby from '../src/standby/Standby.svelte';
import { standby } from '../src/standby/standby.svelte.ts';
import { boardsBootstrap } from './fixtures/boards.ts';

beforeAll(() => {
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation);
  const inert = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = inert as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver = inert as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  standby.tuckAll();
  standby.resize(null);
  document.body.innerHTML = '';
});

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

describe('the standby row in the page grid', () => {
  it('starts at its height without easing there, and eases every change after', async () => {
    // A standby board was left open: the page loads with the split already open
    standby.set('fin', true);
    const time = new TimeStore(0);
    time.stop();
    const { container: grid } = render(Standby, { props: { state: new AppState(boardsBootstrap()), time, reduced: false } });
    await tick();

    expect(grid.style.getPropertyValue('--sb-row')).toBe(
      'max(var(--sb-tucked), min(var(--sb-open), calc((100vh - var(--top-h) - var(--banner-h)) - 240px)))'
    );
    // The grid laid out with the tucked row before this ran: the transition is held off for that first frame
    expect(grid.classList.contains('sb-resizing')).toBe(true);
    await frame();
    await frame();
    expect(grid.classList.contains('sb-resizing')).toBe(false);

    // Tucking it now eases
    standby.set('fin', false);
    await tick();
    expect(grid.style.getPropertyValue('--sb-row')).toBe('var(--sb-tucked)');
    expect(grid.classList.contains('sb-resizing')).toBe(false);
  });

  it('keeps the main boards at least 240 px tall, however far the split goes', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    standby.set('fin', true);
    const time = new TimeStore(0);
    time.stop();
    const { container: grid, getByRole } = render(Standby, { props: { state: new AppState(boardsBootstrap()), time, reduced: false } });
    await tick();
    const splitter = getByRole('separator', { name: 'Resize the standby boards' });

    // 900 px less the 64 px top bar is 836 px to share: the split goes up to (836 − 240) / 836 of it, 71 %
    splitter.focus();
    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    await tick();
    expect(standby.ratio).toBeCloseTo(596 / 836, 5);
    expect(splitter.getAttribute('aria-valuenow')).toBe('71');
    expect(splitter.getAttribute('aria-valuemax')).toBe('71');
    for (let i = 0; i < 3; i++) splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    await tick();
    expect(standby.ratio).toBeCloseTo(596 / 836, 5);

    // And when the window gets shorter than the split was set for, the row gives way rather than the main boards
    expect(grid.style.getPropertyValue('--sb-row')).toContain('- 240px');
  });
});
