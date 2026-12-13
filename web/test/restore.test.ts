/**
 * Carry 1: a restore that answers `reauth: true` goes to Login: no
 * re-bootstrap with the old cookie, no board, no snackbar. `reauth: false`
 * re-bootstraps in place.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '../src/lib/state.svelte.ts';
import { session } from '../src/lib/session.svelte.ts';
import { RESTORED_SIGN_IN, restoreAndReload } from '../src/settings/restore.ts';
import { boardsBootstrap } from './fixtures/boards.ts';

afterEach(() => {
  session.begin();
  vi.unstubAllGlobals();
});

describe('restore', () => {
  it('reauth: Login with its reason, and nothing else happens here', async () => {
    const app = new AppState(boardsBootstrap());
    const ok = await restoreAndReload(app, async () => ({ ok: true, safetyBackup: 'slipstream-20261213-120000.json', reauth: true }));
    expect(ok).toBe(true);
    expect(session.signedOut).toBe(true);
    expect(session.note).toBe(RESTORED_SIGN_IN);
    expect(app.needsBootstrap).toBe(false);
    expect(app.snack).toBeNull();
  });

  it('reauth set by the stream dropping first still reads as the restore', async () => {
    const app = new AppState(boardsBootstrap());
    await restoreAndReload(app, async () => {
      // The server ended this tab's stream before it answered; the probe found it signed out
      session.end();
      return { ok: true, safetyBackup: 's.json', reauth: true };
    });
    expect(session.note).toBe(RESTORED_SIGN_IN);
  });

  it('no reauth: re-bootstraps in place and says a safety backup was taken', async () => {
    const app = new AppState(boardsBootstrap());
    await restoreAndReload(app, async () => ({ ok: true, safetyBackup: 'slipstream-20261213-120000.json', reauth: false }));
    expect(session.signedOut).toBe(false);
    expect(app.needsBootstrap).toBe(true);
    expect(app.snack?.message).toBe('Restored. The data before it is in slipstream-20261213-120000.json');
  });

  it('a refused restore changes nothing and says why', async () => {
    const app = new AppState(boardsBootstrap());
    const { ApiError } = await import('../src/lib/api.ts');
    const ok = await restoreAndReload(app, async () => {
      throw new ApiError(400, 'invalid_backup', undefined, 'The uploaded backup is not valid JSON');
    });
    expect(ok).toBe(false);
    expect(app.needsBootstrap).toBe(false);
    expect(app.snack?.message).toBe('That isn’t a Slipstream backup, or it is damaged. Nothing was changed.');
  });
});
