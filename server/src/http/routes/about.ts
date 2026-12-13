/**
 * About route (Settings → About): the version, where the data lives, how big
 * the database is, and how many boards, tasks and backups there are.
 */

import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.ts';
import type { About } from '../../../../shared/src/types.ts';
import { backupDirFor, listBackups } from '../../backup/backup.ts';

const count = (row: unknown) => (row as { n: number }).n;

export function register(app: FastifyInstance, deps: AppDeps): void {
  const { db, config } = deps;

  app.get('/api/about', async (): Promise<About> => {
    const pages = (db.prepare('PRAGMA page_count').get() as { page_count: number }).page_count;
    const pageSize = (db.prepare('PRAGMA page_size').get() as { page_size: number }).page_size;
    const tasks = db
      .prepare(
        `SELECT
           SUM(archived_at IS NULL AND trashed_at IS NULL) AS onBoards,
           SUM(archived_at IS NOT NULL AND trashed_at IS NULL) AS archive,
           SUM(trashed_at IS NOT NULL) AS trash
         FROM task`
      )
      .get() as { onBoards: number | null; archive: number | null; trash: number | null };

    return {
      version: config.version,
      dataDir: resolve(config.dataDir),
      dbSizeBytes: pages * pageSize,
      counts: {
        boards: count(db.prepare('SELECT COUNT(*) AS n FROM board').get()),
        tasks: { onBoards: tasks.onBoards ?? 0, archive: tasks.archive ?? 0, trash: tasks.trash ?? 0 },
        backups: listBackups(backupDirFor(config.dataDir)).length,
      },
    };
  });
}
