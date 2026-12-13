/**
 * The new Settings sections: backup retention says what it keeps (carry 4),
 * and every danger action (restore, delete a backup, clean up now, delete
 * forever, remove the passcode, sign out everywhere) asks first, names the
 * action on its confirm button, and does nothing until it is confirmed.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { list: vi.fn(async () => []), destroy: vi.fn(async () => ({ ok: true })), restore: vi.fn() },
      backups: {
        list: vi.fn(async () => [{ name: 'slipstream-20261213-030000.json', size: 2048, createdAt: '2026-12-13T03:00:00.000Z' }]),
        create: vi.fn(),
        remove: vi.fn(async () => ({ ok: true })),
        downloadUrl: (name: string) => `/api/backups/${name}`,
        restore: vi.fn(async () => ({ ok: true, safetyBackup: 'safety.json', reauth: false })),
        restoreFile: vi.fn(),
      },
      cleanup: { run: vi.fn(async () => ({ archivedToTrash: 3, deleted: 1, notificationsDeleted: 12 })) },
      security: { passcode: vi.fn(async () => ({ ok: true })), signOutAll: vi.fn(async () => ({ ok: true })) },
      auth: { status: vi.fn(async () => ({ required: true, authenticated: true })) },
      settings: { patch: vi.fn() },
    },
  };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { session, SIGNED_OUT_ALL } from '../src/lib/session.svelte.ts';
import type { TimeStore } from '../src/lib/time.svelte.ts';
import { confirms } from '../src/ui/confirm.svelte.ts';
import Backup from '../src/settings/sections/Backup.svelte';
import Cleanup from '../src/settings/sections/Cleanup.svelte';
import Security from '../src/settings/sections/Security.svelte';
import ArchiveTrash from '../src/settings/sections/ArchiveTrash.svelte';
import { NOW, boardsBootstrap, task } from './fixtures/boards.ts';

const mocked = api as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeAll(() => {
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation);
});

afterEach(() => {
  confirms.current?.answer(false);
  vi.clearAllMocks();
  session.begin();
  document.body.innerHTML = '';
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });

/** The question up now, once it is (the section asks after a call or two). */
async function asked() {
  await waitFor(() => expect(confirms.current).not.toBeNull());
  return confirms.current!;
}

function signedIn() {
  const bootstrap = boardsBootstrap();
  bootstrap.auth = { required: true, exposedWithoutPasscode: false };
  return new AppState(bootstrap);
}

describe('Backup & restore', () => {
  it('says how many backups it keeps', async () => {
    const state = new AppState(boardsBootstrap());
    render(Backup, { props: { state } });
    expect(screen.getByText('Keeps the newest 14 backups; older ones are deleted')).toBeTruthy();
  });

  it('restores from the list only once confirmed, saying it replaces all data after a safety backup', async () => {
    const state = new AppState(boardsBootstrap());
    render(Backup, { props: { state } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    let q = await asked();
    expect(q.confirmLabel).toBe('Restore backup');
    expect(JSON.stringify(q.message)).toContain('It replaces all data; a safety backup is taken first.');
    q.answer(false);
    await tick();
    expect(mocked.backups.restore).not.toHaveBeenCalled();

    await fireEvent.click(button('Restore'));
    q = await asked();
    q.answer(true);
    await waitFor(() => expect(mocked.backups.restore).toHaveBeenCalledWith({ name: 'slipstream-20261213-030000.json' }));
    await waitFor(() => expect(state.needsBootstrap).toBe(true));
  });

  it('deletes a backup only once confirmed', async () => {
    const state = new AppState(boardsBootstrap());
    render(Backup, { props: { state } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const q = await asked();
    expect(q.confirmLabel).toBe('Delete backup');
    q.answer(false);
    await tick();
    expect(mocked.backups.remove).not.toHaveBeenCalled();
  });
});

describe('Cleanup rules', () => {
  it('Clean up now counts first (a dry run), says the counts, and cleans up only once confirmed', async () => {
    const state = new AppState(boardsBootstrap());
    render(Cleanup, { props: { state } });
    await fireEvent.click(button('Clean up now'));
    let q = await asked();
    expect(mocked.cleanup.run.mock.calls).toEqual([[true]]);
    expect(q.confirmLabel).toBe('Clean up now');
    expect(q.message).toBe(
      '3 tasks from the archive go to the trash. 1 task in the trash is deleted for good. 12 old notifications are cleared from the log.'
    );
    q.answer(false);
    await tick();
    expect(mocked.cleanup.run.mock.calls).toEqual([[true]]);

    await fireEvent.click(button('Clean up now'));
    q = await asked();
    q.answer(true);
    await waitFor(() => expect(mocked.cleanup.run.mock.calls).toEqual([[true], [true], [false]]));
  });
});

describe('Security', () => {
  it('signs out everywhere only once confirmed, then shows Login with why', async () => {
    const state = signedIn();
    render(Security, { props: { state } });
    await fireEvent.click(button('Sign out everywhere'));
    let q = await asked();
    expect(q.confirmLabel).toBe('Sign out everywhere');
    q.answer(false);
    await tick();
    expect(mocked.security.signOutAll).not.toHaveBeenCalled();
    expect(session.signedOut).toBe(false);

    await fireEvent.click(button('Sign out everywhere'));
    q = await asked();
    q.answer(true);
    await waitFor(() => expect(session.signedOut).toBe(true));
    expect(session.note).toBe(SIGNED_OUT_ALL);
  });

  it('removes the passcode only once confirmed', async () => {
    const state = signedIn();
    render(Security, { props: { state } });
    const current = screen.getByLabelText('Current passcode');
    await fireEvent.input(current, { target: { value: 'old-one' } });
    await fireEvent.click(button('Remove passcode'));
    const q = await asked();
    expect(q.confirmLabel).toBe('Remove passcode');
    q.answer(false);
    await tick();
    expect(mocked.security.passcode).not.toHaveBeenCalled();
  });
});

describe('Archive & Trash', () => {
  const trashed = (id: string, title: string): Task => task(id, { title, trashedAt: new Date(NOW - 60_000).toISOString() });

  it('offers Delete forever in the trash only, and deletes only once confirmed', async () => {
    mocked.tasks.list.mockImplementation(async ({ scope }: { scope: string }) =>
      scope === 'trash' ? [trashed('t1', 'Old invoice')] : [task('a1', { title: 'Filed report', archivedAt: new Date(NOW - 120_000).toISOString() })]
    );
    const state = new AppState(boardsBootstrap());
    render(ArchiveTrash, { props: { state, time: { now: NOW } as TimeStore } });
    await screen.findByText('Filed report');
    expect(screen.queryByRole('button', { name: /forever/ })).toBeNull();

    await fireEvent.click(screen.getByRole('radio', { name: /^Trash/ }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Delete Old invoice forever' }));
    let q = await asked();
    expect(q.confirmLabel).toBe('Delete forever');
    q.answer(false);
    await tick();
    expect(mocked.tasks.destroy).not.toHaveBeenCalled();

    await fireEvent.click(button('Delete Old invoice forever'));
    q = await asked();
    q.answer(true);
    await waitFor(() => expect(mocked.tasks.destroy).toHaveBeenCalledWith('t1'));
    await waitFor(() => expect(screen.queryByText('Old invoice')).toBeNull());
  });
});
