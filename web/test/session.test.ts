/**
 * Signed out (carries 1–2): a 401 anywhere, or the event stream dropping when
 * the server says this browser isn't signed in, goes to Login once; changes
 * still on their way are dropped and Login says so. And the settings save as
 * you go, one PATCH at a time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '@slipstream/shared';
import { AppState } from '../src/lib/state.svelte.ts';
import { session, SIGNED_OUT, UNSAVED_DROPPED } from '../src/lib/session.svelte.ts';
import { api } from '../src/lib/api.ts';
import { mergeSettings } from '../src/lib/settings.ts';
import { boardsBootstrap } from './fixtures/boards.ts';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => session.begin());
afterEach(() => {
  vi.unstubAllGlobals();
  session.unsaved = () => false;
  session.begin();
});

describe('signed out', () => {
  it('goes to Login once however many calls are refused, with the first reason', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, { error: 'unauthorized' })));
    const calls = [api.bootstrap.get(), api.tasks.land('a'), api.settings.patch({}), api.boards.reorder(['ops'])];
    await Promise.allSettled(calls);
    expect(session.signedOut).toBe(true);
    expect(session.note).toBe(SIGNED_OUT);
    session.end('Something else');
    expect(session.note).toBe(SIGNED_OUT);
  });

  it('says unsaved changes were dropped when a change was on its way', async () => {
    const app = new AppState(boardsBootstrap());
    session.unsaved = () => app.hasUnsaved();
    vi.stubGlobal('fetch', vi.fn(async () => json(401, { error: 'unauthorized' })));
    await app.patchSettings({ behaviour: { confirmTrash: false } }).catch(() => {});
    expect(session.signedOut).toBe(true);
    expect(session.note).toBe(UNSAVED_DROPPED);
    // The refused change came back off
    expect(app.settings.behaviour.confirmTrash).toBe(true);
    expect(app.hasUnsaved()).toBe(false);
  });

  it('puts a sign-out that comes during a restore down to it', async () => {
    const reply = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn(() => reply.promise));
    const restoring = session.because('Backup restored. Sign in again.', () => api.backups.restore({ name: 'slipstream-1.json' }));
    session.end();
    reply.resolve(json(200, { ok: true, safetyBackup: 's', reauth: true }));
    await restoring;
    expect(session.note).toBe('Backup restored. Sign in again.');
  });

  it('after the stream drops, asks the server: signed out → Login; signed in, no passcode or unreachable → nothing', async () => {
    const status = vi.fn();
    vi.stubGlobal('fetch', status);

    status.mockResolvedValueOnce(json(200, { required: true, authenticated: true }));
    await session.check();
    status.mockResolvedValueOnce(json(200, { required: false, authenticated: false }));
    await session.check();
    status.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await session.check();
    expect(session.signedOut).toBe(false);

    status.mockResolvedValueOnce(json(200, { required: true, authenticated: false }));
    await session.check();
    expect(session.signedOut).toBe(true);
    expect(status.mock.calls.every(([url]) => url === '/api/auth/status')).toBe(true);
  });

  it('a passcode change made here: the stream it drops is checked once the new session is in', async () => {
    const reply = deferred<Response>();
    const status = vi.fn(async () => json(200, { required: true, authenticated: true }));
    vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/api/auth/status' ? status() : reply.promise)));
    const changing = session.renewing(() => api.security.passcode({ next: 'new-one' }));
    // The server ended the stream before the answer (and its cookie) came back: no asking yet
    await session.check();
    expect(status).not.toHaveBeenCalled();
    reply.resolve(json(200, { ok: true }));
    await changing;
    await vi.waitFor(() => expect(status).toHaveBeenCalledTimes(1));
    expect(session.signedOut).toBe(false);
  });
});

describe('settings save as you go', () => {
  it('shows a change at once and sends one PATCH at a time, in order', async () => {
    const app = new AppState(boardsBootstrap());
    const replies: ReturnType<typeof deferred<Settings>>[] = [];
    const patch = vi.spyOn(api.settings, 'patch').mockImplementation(() => {
      const d = deferred<Settings>();
      replies.push(d);
      return d.promise;
    });

    const first = app.patchSettings({ display: { density: 'compact' } });
    const second = app.patchSettings({ display: { clock: { show: 'both' } } });
    expect(app.settings.display.density).toBe('compact');
    expect(app.settings.display.clock).toEqual({ hour12: false, show: 'both' });
    expect(patch).toHaveBeenCalledTimes(1);

    const server1 = mergeSettings(DEFAULT_SETTINGS, { display: { density: 'compact' } });
    replies[0].resolve(server1);
    await first;
    expect(patch).toHaveBeenCalledTimes(2);
    expect(patch.mock.calls.map(([c]) => c)).toEqual([{ display: { density: 'compact' } }, { display: { clock: { show: 'both' } } }]);
    // Still shown on top of the server's copy while the second is out
    expect(app.settings.display.clock.show).toBe('both');

    replies[1].resolve(mergeSettings(server1, { display: { clock: { show: 'both' } } }));
    await expect(second).resolves.toBe(true);
    expect(app.hasUnsaved()).toBe(false);
  });

  it('takes a refused change back off, and keeps the waiting ones over a copy pushed meanwhile', async () => {
    const app = new AppState(boardsBootstrap());
    const replies: ReturnType<typeof deferred<Settings>>[] = [];
    vi.spyOn(api.settings, 'patch').mockImplementation(() => {
      const d = deferred<Settings>();
      replies.push(d);
      return d.promise;
    });

    const refused = app.patchSettings({ attention: { volume: 0.2 } });
    const kept = app.patchSettings({ theme: { mode: 'dark' } });

    // Another tab changed the week start meanwhile
    const pushed = mergeSettings(DEFAULT_SETTINGS, { display: { weekStart: 0 } });
    app.apply({ type: 'settings', data: pushed });
    expect(app.settings.display.weekStart).toBe(0);
    expect(app.settings.attention.volume).toBe(0.2);
    expect(app.settings.theme.mode).toBe('dark');

    replies[0].reject(new Error('refused'));
    await expect(refused).rejects.toThrow('refused');
    expect(app.settings.attention.volume).toBe(DEFAULT_SETTINGS.attention.volume);
    expect(app.settings.theme.mode).toBe('dark');

    replies[1].resolve(mergeSettings(pushed, { theme: { mode: 'dark' } }));
    await kept;
    expect(app.settings.display.weekStart).toBe(0);
    expect(app.settings.theme.mode).toBe('dark');
  });
});
