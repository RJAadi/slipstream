/**
 * Backup routes (Settings → Backup & restore).
 *
 * Names in URLs and in `{ name }` bodies must match BACKUP_NAME and resolve
 * inside $DATA_DIR/backups; anything else is 400 invalid_name. A restore
 * replaces all data, secrets and settings included, ends every event stream
 * that no longer passes the session check, then emits `reset` so every
 * remaining client re-bootstraps. A restore that writes secrets signs out
 * every session; `reauth: true` in its response means a passcode is set, so
 * the requester has to sign in again.
 */

import { createReadStream } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RouteDeps } from '../app.ts';
import * as settingsRepo from '../../repo/settings.ts';
import * as secretsRepo from '../../repo/secrets.ts';
import {
  BackupError,
  backupDirFor,
  deleteBackup,
  existingBackup,
  exportAll,
  listBackups,
  readBackup,
  restoreAll,
  writeBackup,
} from '../../backup/backup.ts';

/** An uploaded backup may be larger than the 1 MB the other routes accept. */
const RESTORE_BODY_LIMIT = 50 * 1024 * 1024;

const RestoreByName = z.object({ name: z.string() }).strict();

/**
 * An upload that isn't JSON is invalid_backup, as an unreadable file restored
 * by name is. Everything else goes on to the app's error handler.
 */
function unparsableAsInvalid(error: unknown): never {
  if ((error as { code?: unknown }).code === 'FST_ERR_CTP_INVALID_JSON_BODY') {
    throw new BackupError('invalid_backup', 'The uploaded backup is not valid JSON');
  }
  throw error;
}

export function register(app: FastifyInstance, deps: RouteDeps): void {
  const { db, bus, clock, config, eventStreams } = deps;
  const dir = backupDirFor(config.dataDir);

  app.get('/api/backups', async () => listBackups(dir));

  /** Back up now, following the "include secrets" setting. */
  app.post('/api/backups', async () => {
    const { includeSecrets } = settingsRepo.get(db).backup;
    const name = writeBackup(dir, exportAll(db, { includeSecrets, now: clock.now() }));
    return listBackups(dir).find((b) => b.name === name);
  });

  app.get<{ Params: { name: string } }>('/api/backups/:name', async (request, reply) => {
    const { name } = request.params;
    const path = existingBackup(dir, name);
    return reply
      .header('content-disposition', `attachment; filename="${name}"`)
      .header('cache-control', 'no-store')
      .type('application/json')
      .send(createReadStream(path));
  });

  app.delete<{ Params: { name: string } }>('/api/backups/:name', async (request) => {
    deleteBackup(dir, request.params.name);
    return { ok: true };
  });

  const restoreOptions = { bodyLimit: RESTORE_BODY_LIMIT, errorHandler: unparsableAsInvalid };
  /** The body is a backup file, or `{ name }` of one in the backups directory. */
  app.post('/api/backups/restore', restoreOptions, async (request) => {
    const byName = RestoreByName.safeParse(request.body);
    const input = byName.success ? readBackup(dir, byName.data.name) : request.body;

    const { safetyBackup, secretsWritten } = restoreAll(db, input, { dir, now: clock.now() });

    // Before `reset`, so a stream the restored secrets sign out receives nothing more.
    eventStreams.revalidate();
    bus.emit({ type: 'reset' });
    deps.scheduler?.poke();
    const reauth = secretsWritten && secretsRepo.get(db, 'passcode_hash') !== null;
    return { ok: true, safetyBackup, reauth };
  });
}
