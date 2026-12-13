import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import DurationInput from '../src/ui/DurationInput.svelte';

afterEach(() => cleanup());

const MIN = 60_000;

describe('DurationInput', () => {
  it('shows hours and minutes in outlined fields named Hours and Minutes, and saves a typed part on Enter', async () => {
    const onchange = vi.fn();
    render(DurationInput, { props: { value: 75 * MIN, label: 'Due soon', onchange } });
    const hours = screen.getByLabelText('Hours') as HTMLInputElement;
    const minutes = screen.getByLabelText('Minutes') as HTMLInputElement;
    expect([hours.value, minutes.value]).toEqual(['1', '15']);
    expect(hours.closest('.tf')).not.toBeNull();

    await fireEvent.focus(minutes);
    await fireEvent.input(minutes, { target: { value: '30' } });
    await fireEvent.keyDown(minutes, { key: 'Enter' });
    expect(onchange).toHaveBeenLastCalledWith(90 * MIN);
  });

  it('presets read as the card writes durations', () => {
    render(DurationInput, { props: { value: null, presets: [15 * MIN, 90 * MIN, 24 * 60 * MIN], onchange: vi.fn() } });
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['15 min', '1 h 30 min', '1 d']);
  });

  it('the filled variant keeps its h and min suffixes', () => {
    render(DurationInput, { props: { value: 30 * MIN, variant: 'filled', onchange: vi.fn() } });
    expect((screen.getByLabelText('Minutes') as HTMLInputElement).closest('.dur-field')?.textContent).toContain('min');
  });
});
