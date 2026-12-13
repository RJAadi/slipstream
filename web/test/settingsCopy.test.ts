/**
 * Settings copy that states what the server does: where ntfy notifications go.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { NtfyChannel } from '../src/lib/api.ts';

const NTFY: NtfyChannel = {
  id: 'ch1', owner: 'test', createdAt: '', updatedAt: '', version: 1, type: 'ntfy', enabled: false,
  config: { server: 'https://ntfy.sh', topic: 'strips-7f3a', token: null, hasToken: false, priorityMap: [2, 3, 4, 5] },
};

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      channels: { ntfy: { get: vi.fn(async () => NTFY), put: vi.fn(), test: vi.fn() } },
      settings: { patch: vi.fn() },
    },
  };
});

import { AppState } from '../src/lib/state.svelte.ts';
import Notifications from '../src/settings/sections/Notifications.svelte';
import { boardsBootstrap } from './fixtures/boards.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('Settings → Notifications → ntfy', () => {
  it('says that alarms and the at-ETA notifications go to the topic', async () => {
    render(Notifications, { props: { state: new AppState(boardsBootstrap()) } });
    expect(await screen.findByText('Alarms and at-ETA notifications go to strips-7f3a.')).toBeTruthy();
  });
});
