/**
 * A bootstrap that fails with anything but a 401 (a 500 from an unreadable
 * row, a server that can't be reached) shows an error with Retry instead of
 * "Loading..." for good.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      auth: { status: vi.fn(async () => ({ required: false, authenticated: true })) },
      bootstrap: { get: vi.fn() },
    },
  };
});

import { api, ApiError } from '../src/lib/api.ts';
import App from '../src/app/App.svelte';

const bootstrapGet = api.bootstrap.get as unknown as ReturnType<typeof vi.fn>;

async function settle() {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

describe('a failed first load', () => {
  it('says the board couldn’t load, with Retry, which loads again', async () => {
    bootstrapGet.mockRejectedValue(new ApiError(500, 'internal_error'));
    render(App);
    await settle();

    expect(screen.getByRole('alert').textContent).toContain('Couldn’t load Slipstream');
    expect(screen.queryByText('Loading...')).toBeNull();
    expect(bootstrapGet).toHaveBeenCalledTimes(1);

    let answer!: (reason: unknown) => void;
    bootstrapGet.mockImplementationOnce(() => new Promise((_resolve, reject) => (answer = reject)));
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(bootstrapGet).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Loading...')).toBeTruthy();

    answer(new TypeError('Failed to fetch'));
    await settle();
    expect(screen.getByRole('alert').textContent).toContain('The server can’t be reached');
  });

  it('names the server’s answer when there is one', async () => {
    bootstrapGet.mockRejectedValue(new ApiError(500, 'internal_error'));
    render(App);
    await settle();
    expect(screen.getByRole('alert').textContent).toContain('The server answered 500 (internal_error)');
  });
});
