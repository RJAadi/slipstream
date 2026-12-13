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

    expect(grid.style.getPropertyValue('--sb-row')).toBe('var(--sb-open)');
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
});
