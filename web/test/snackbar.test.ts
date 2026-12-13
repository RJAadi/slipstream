import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS } from '@slipstream/shared';
import Snackbar from '../src/ui/Snackbar.svelte';
import SnackbarHost from './fixtures/SnackbarHost.svelte';
import { AppState, SNACK_MS } from '../src/lib/state.svelte.ts';

function appState() {
  return new AppState({
    serverTime: new Date().toISOString(), serverTimeZone: 'UTC', version: '0.1.0', boards: [], sectors: [], fields: [], tasks: [], alarms: [],
    templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  });
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the snackbar', () => {
  it('shows a message on its own, as a polite status', () => {
    render(Snackbar, { props: { snack: { id: 1, message: 'Updated elsewhere — refreshed', parts: ['Updated elsewhere — refreshed'], action: null }, ondismiss: vi.fn() } });
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Updated elsewhere — refreshed');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('puts the task’s title in bold, without quotes', () => {
    const state = appState();
    state.toast([{ strong: 'Call the dentist' }, ' landed'], { action: { label: 'Undo', run: vi.fn() } });
    render(SnackbarHost, { props: { state } });
    const status = screen.getByRole('status');
    expect(status.querySelector('b')?.textContent).toBe('Call the dentist');
    expect(status.querySelector('.snackbar-text')?.textContent).toBe('Call the dentist landed');
    expect(state.snackbarMessage).toBe('Call the dentist landed');
  });

  it('runs its Undo once and goes away', async () => {
    const run = vi.fn();
    const ondismiss = vi.fn();
    render(Snackbar, { props: { snack: { id: 7, message: 'Call the dentist landed', parts: [{ strong: 'Call the dentist' }, ' landed'], action: { label: 'Undo', run } }, ondismiss } });
    await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(ondismiss).toHaveBeenCalledWith(7);
  });

  it('keeps the live region in place while empty', () => {
    render(Snackbar, { props: { snack: null, ondismiss: vi.fn() } });
    expect(screen.getByRole('status').textContent?.trim()).toBe('');
  });
});

describe('the snackbar’s time', () => {
  it('isn’t dismissed while Undo has focus, and then runs out the time it had left', async () => {
    vi.useFakeTimers();
    const state = appState();
    state.toast([{ strong: 'Call the dentist' }, ' landed'], { action: { label: 'Undo', run: vi.fn() } });
    render(SnackbarHost, { props: { state } });
    vi.advanceTimersByTime(1000);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    await tick();
    vi.advanceTimersByTime(SNACK_MS * 3);
    expect(state.snack).not.toBeNull();

    undo.blur();
    await tick();
    vi.advanceTimersByTime(SNACK_MS - 1000 - 100);
    expect(state.snack).not.toBeNull();
    vi.advanceTimersByTime(200);
    expect(state.snack).toBeNull();
  });

  it('isn’t dismissed while the pointer is over it', async () => {
    vi.useFakeTimers();
    const state = appState();
    state.toast('Couldn’t save that change');
    render(SnackbarHost, { props: { state } });
    const bar = screen.getByRole('status');
    await fireEvent.pointerEnter(bar);
    vi.advanceTimersByTime(SNACK_MS * 3);
    expect(state.snack).not.toBeNull();
    await fireEvent.pointerLeave(bar);
    vi.advanceTimersByTime(SNACK_MS + 10);
    expect(state.snack).toBeNull();
  });

  it('a held snackbar replaced by a newer one keeps the newer one up too, until let go', () => {
    vi.useFakeTimers();
    const state = appState();
    state.toast('First');
    state.holdSnack(true);
    state.toast('Second');
    vi.advanceTimersByTime(SNACK_MS * 2);
    expect(state.snackbarMessage).toBe('Second');
    state.holdSnack(false);
    vi.advanceTimersByTime(SNACK_MS + 10);
    expect(state.snack).toBeNull();
  });
});
