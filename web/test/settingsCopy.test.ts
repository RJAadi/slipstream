/**
 * Settings copy that states what the server does: where ntfy notifications go,
 * and the About links.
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
      about: {
        get: vi.fn(async () => ({
          version: '0.1.0',
          dataDir: '/data',
          dbSizeBytes: 4096,
          counts: { boards: 2, tasks: { onBoards: 3, archive: 0, trash: 0 }, backups: 0 },
        })),
      },
      settings: { patch: vi.fn() },
    },
  };
});

import { AppState } from '../src/lib/state.svelte.ts';
import About from '../src/settings/sections/About.svelte';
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

describe('Settings → Notifications → Chime', () => {
  it('says the chime plays for every notification, not only alarms', async () => {
    render(Notifications, { props: { state: new AppState(boardsBootstrap()) } });
    expect(screen.getByText('For every notification, alarms and at-ETA alike, one open tab plays a short chime.')).toBeTruthy();
    expect(screen.queryByText(/When an alarm goes off, one open tab plays/)).toBeNull();
  });
});

describe('Settings → About', () => {
  it('links the project repository', async () => {
    render(About, { props: { state: new AppState(boardsBootstrap()) } });
    const link = (await screen.findByRole('link', { name: 'Project repository' })) as HTMLAnchorElement;
    expect(link.href).toBe('https://github.com/RJAadi/slipstream');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
  });
});
