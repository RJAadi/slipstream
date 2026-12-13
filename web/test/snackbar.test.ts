import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import Snackbar from '../src/ui/Snackbar.svelte';

describe('the snackbar', () => {
  it('shows a message on its own, as a polite status', () => {
    render(Snackbar, { props: { snack: { id: 1, message: 'Updated elsewhere — refreshed', action: null }, ondismiss: vi.fn() } });
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Updated elsewhere — refreshed');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('runs its Undo once and goes away', async () => {
    const run = vi.fn();
    const ondismiss = vi.fn();
    render(Snackbar, { props: { snack: { id: 7, message: '“Call the dentist” landed', action: { label: 'Undo', run } }, ondismiss } });
    await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(ondismiss).toHaveBeenCalledWith(7);
  });

  it('keeps the live region in place while empty', () => {
    render(Snackbar, { props: { snack: null, ondismiss: vi.fn() } });
    expect(screen.getByRole('status').textContent?.trim()).toBe('');
  });
});
