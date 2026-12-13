/**
 * Restoring a backup (Settings → Backup & restore), once it is confirmed. It
 * replaces all data, after the server takes a safety backup. When the
 * restored secrets sign this tab out (`reauth`), the app goes to Login: no
 * bootstrap with the old cookie, no board, no snackbar; signing in loads the
 * restored data. Otherwise the app loads it in place.
 */

import type { RestoreResult } from '../lib/api.ts';
import type { AppState } from '../lib/state.svelte.ts';
import { session } from '../lib/session.svelte.ts';
import { errorWords } from '../card/edits.ts';

export const RESTORED_SIGN_IN = 'Backup restored. Sign in again.';

/** Run the restore `send`; whether it went through. A refusal is said in the snackbar. */
export async function restoreAndReload(app: AppState, send: () => Promise<RestoreResult>): Promise<boolean> {
  let result: RestoreResult;
  try {
    // The server may end this tab's stream before it answers: a sign-out meanwhile is the restore's
    result = await session.because(RESTORED_SIGN_IN, send);
  } catch (error) {
    if (!session.signedOut) app.toast(errorWords(error, 'Couldn’t restore that backup'));
    return false;
  }
  if (result.reauth) {
    session.end(RESTORED_SIGN_IN);
    return true;
  }
  app.needsBootstrap = true;
  app.toast(`Restored. The data before it is in ${result.safetyBackup}`, { ms: 8000 });
  return true;
}
