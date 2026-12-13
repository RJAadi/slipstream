import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createTestDb } from './helpers.ts';
import { seed } from '../src/seed.ts';
import { buildApp } from '../src/http/app.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { loadConfig } from '../src/config.ts';
import { APP_VERSION } from '../src/version.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import { hashPasscode } from '../src/security/passcode.ts';
import { backupDirFor, exportAll, writeBackup } from '../src/backup/backup.ts';

describe('GET /api/about', () => {
  let db: DatabaseSync;
  let app: FastifyInstance;
  let dataDir: string;
  const clock = fakeClock(Date.UTC(2026, 11, 14, 12, 0));

  beforeEach(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'slipstream-about-'));
    db = createTestDb();
    await seed(db, clock);
    app = buildApp({ db, bus: new EventBus(), clock, config: loadConfig({ DATA_DIR: dataDir }) });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('gives the version, the data directory, the database size and the counts', async () => {
    const board = boardsRepo.list(db)[0];
    const at = new Date(clock.now()).toISOString();
    const add = (patch: object) => tasksRepo.insert(db, { boardId: board.id, title: 'A task', ...patch }, at);
    add({});
    add({});
    add({ archivedAt: at });
    add({ archivedAt: at, trashedAt: at });
    add({ trashedAt: at });
    add({ trashedAt: at });
    writeBackup(backupDirFor(dataDir), exportAll(db, { includeSecrets: false, now: clock.now() }));

    const res = await app.inject({ method: 'GET', url: '/api/about' });
    expect(res.statusCode).toBe(200);
    const pages = (db.prepare('PRAGMA page_count').get() as { page_count: number }).page_count;
    const pageSize = (db.prepare('PRAGMA page_size').get() as { page_size: number }).page_size;
    expect(res.json()).toEqual({
      version: APP_VERSION,
      dataDir,
      dbSizeBytes: pages * pageSize,
      counts: {
        boards: boardsRepo.list(db).length,
        tasks: { onBoards: 2, archive: 1, trash: 3 },
        backups: 1,
      },
    });
    expect(res.json().dbSizeBytes).toBeGreaterThan(0);
  });

  it('counts no backups before the first, and answers 401 without a session once a passcode is set', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/about' })).json().counts.backups).toBe(0);

    secretsRepo.put(db, 'passcode_hash', await hashPasscode('correct'));
    const res = await app.inject({ method: 'GET', url: '/api/about' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
  });
});
