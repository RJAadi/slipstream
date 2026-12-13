/**
 * Findings 19 and 20: a setting held at a value that isn't one of the
 * offered steps (set through the API, or restored from a backup) shows as
 * an option of its own, in numeric order, and is the one checked.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { AppState } from '../src/lib/state.svelte.ts';
import Appearance from '../src/settings/sections/Appearance.svelte';
import Behaviour from '../src/settings/sections/Behaviour.svelte';
import { withCurrent } from '../src/settings/withCurrent.ts';
import { boardsBootstrap } from './fixtures/boards.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

function radios(group: string) {
  const g = screen.getByRole('radiogroup', { name: group });
  return within(g)
    .getAllByRole('radio')
    .map((r) => `${r.textContent!.trim()}${r.getAttribute('aria-checked') === 'true' ? ' *' : ''}`);
}

describe('withCurrent', () => {
  it('adds a value that isn’t on the list, in numeric order', () => {
    expect(withCurrent([300, 500, 800, 1200], 650)).toEqual([300, 500, 650, 800, 1200]);
    expect(withCurrent([300, 500, 800, 1200], 2000)).toEqual([300, 500, 800, 1200, 2000]);
    expect(withCurrent([0.9, 1, 1.1, 1.25], 1e-7)).toEqual([1e-7, 0.9, 1, 1.1, 1.25]);
  });

  it('leaves the list as it is when the value is on it', () => {
    const list = [300, 500, 800, 1200];
    expect(withCurrent(list, 800)).toBe(list);
  });
});

describe('a setting held off the offered steps', () => {
  it('Behaviour → Long-press shows 0.65 s, in order, and checked', async () => {
    const boot = boardsBootstrap();
    boot.settings.behaviour.longPressMs = 650;
    render(Behaviour, { props: { state: new AppState(boot) } });
    await tick();
    expect(radios('Long-press')).toEqual(['0.3 s', '0.5 s', '0.65 s *', '0.8 s', '1.2 s']);
  });

  it('Appearance → Text size shows 115%, in order, and checked', async () => {
    const boot = boardsBootstrap();
    boot.settings.display.textScale = 1.15;
    render(Appearance, { props: { state: new AppState(boot) } });
    await tick();
    expect(radios('Text size')).toEqual(['90%', '100%', '110%', '115% *', '125%']);
  });
});
