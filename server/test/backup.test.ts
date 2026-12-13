import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createTestDb } from './helpers.ts';
import { seed, loadDemo } from '../src/seed.ts';
import { SCHEMA_VERSION, type DatabaseSync } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { loadConfig } from '../src/config.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { createScheduler } from '../src/scheduler/scheduler.ts';
import { createDispatcher } from '../src/notify/dispatcher.ts';
import { issueSession } from '../src/security/session.ts';
import { validateSession } from '../src/http/routes/auth.ts';
import { exportAll, listBackups, pruneBackups, restoreAll, writeBackup } from '../src/backup/backup.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as templatesRepo from '../src/repo/templates.ts';
import * as fieldsRepo from '../src/repo/fields.ts';
import * as channelsRepo from '../src/repo/channels.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import { BackupFile } from '../../shared/src/schemas.ts';
import type { ServerEvent, Settings } from '../../shared/src/types.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 14, 9, 0, 0); // a Monday, 09:00 UTC
const iso = (ms: number) => new Date(ms).toISOString();
const JSON_HEADERS = { 'content-type': 'application/json' };
// Shaped like stored scrypt hashes; restore checks the format, not the passcode.
const HASH_A = 'scrypt$16384$8$1$c2FsdC1vbmU=$aGFzaC1vbmU=';
const HASH_B = 'scrypt$16384$8$1$c2FsdC10d28=$aGFzaC10d28=';

describe('backup and restore', () => {
  let dataDir: string;
  let dir: string;
  let db: DatabaseSync;
  let clock: ReturnType<typeof fakeClock>;
  let bus: EventBus;
  let events: ServerEvent[];
  let app: FastifyInstance;

  beforeEach(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'slipstream-backup-'));
    dir = join(dataDir, 'backups');
    db = createTestDb();
    clock = fakeClock(T0);
    await seed(db, clock);
    await loadDemo(db, clock, 'UTC');
    addHistory();

    bus = new EventBus();
    events = [];
    bus.subscribe((e) => events.push(e));
    app = buildApp({ db, bus, clock, config: loadConfig({ DATA_DIR: dataDir }) });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  const mainBoard = () => boardsRepo.list(db).find((b) => b.placement === 'main')!;

  /**
   * Rows the demo lacks: an archived and a trashed task, a url field with a link,
   * a template, an ntfy channel with a token.
   */
  function addHistory() {
    const boardId = mainBoard().id;
    const now = iso(T0);
    const ticket = fieldsRepo.insert(db, { key: 'ticket', label: 'Ticket', type: 'url', position: 90 }, now);
    tasksRepo.insert(
      db,
      {
        boardId,
        title: 'Filed report',
        status: 'landed',
        landedAt: iso(T0 - 3 * DAY),
        archivedAt: iso(T0 - 2 * DAY),
        values: { [ticket.id]: 'https://tickets.example.com/CHG-9' },
      },
      now
    );
    tasksRepo.insert(db, { boardId, title: 'Old idea', trashedAt: iso(T0 - DAY) }, now);
    templatesRepo.insert(
      db,
      {
        name: 'Weekly review',
        boardId,
        titlePattern: 'Review',
        defaults: {
          priority: 2,
          alarms: [{ kind: 'before_eta', offsetMs: 10 * MIN }],
          values: { [ticket.id]: 'mailto:ops@example.com' },
        },
      },
      now
    );
    channelsRepo.insert(
      db,
      {
        enabled: true,
        config: { server: 'https://ntfy.example.com', topic: 'strips', token: 'tk_one', priorityMap: [2, 3, 4, 5] },
      },
      now
    );
    secretsRepo.put(db, 'session_epoch', '3');
  }

  /** Every row of every table, secrets included. */
  const snapshot = () => exportAll(db, { includeSecrets: true, now: T0 }).data;

  function updateSettings(change: (s: Settings) => Settings) {
    settingsRepo.put(db, change(settingsRepo.get(db)));
  }

  function setToken(token: string) {
    const channel = channelsRepo.list(db)[0];
    channelsRepo.update(db, channel.id, { config: { ...channel.config, token } }, channel.version, iso(T0));
  }

  it('› export → restore round-trip is identical', () => {
    const file = exportAll(db, { includeSecrets: true, now: T0 });
    expect(file).toMatchObject({
      format: 'slipstream-backup',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: iso(T0),
      appVersion: '0.1.0',
    });
    const { data } = file;
    for (const rows of [
      data.boards,
      data.sectors,
      data.fields,
      data.tasks,
      data.alarms,
      data.notifications,
      data.templates,
      data.channels,
    ]) {
      expect(rows.length).toBeGreaterThan(0);
    }
    expect(data.tasks.some((t) => t.archivedAt) && data.tasks.some((t) => t.trashedAt)).toBe(true);
    expect(data.notifications.some((n) => n.dedupeKey)).toBe(true);
    expect(data.channels[0].config.token).toBe('tk_one');
    expect(data.secrets).toMatchObject({ server_secret: expect.any(String), session_epoch: '3' });

    // Change every kind of data after the backup was taken.
    const later = boardsRepo.insert(db, { name: 'Later', position: 9 }, iso(T0 + HOUR));
    tasksRepo.insert(db, { boardId: later.id, title: 'Added later' }, iso(T0 + HOUR));
    db.exec('DELETE FROM notification');
    db.exec('DELETE FROM template');
    setToken('tk_two');
    updateSettings((s) => ({ ...s, theme: { ...s.theme, preset: 'berry' } }));
    secretsRepo.put(db, 'session_epoch', '4');

    // Restore the file as it comes back from disk.
    restoreAll(db, JSON.parse(JSON.stringify(file)), { dir, now: T0 + 2 * HOUR });

    // Identical, except that writing secrets moves the epoch past both: max(4 now, 3 in the file) + 1.
    expect(snapshot()).toEqual({ ...data, secrets: { ...data.secrets, session_epoch: '5' } });
  });

  it.each([
    ['higher', 9],
    ['lower', 1],
  ])('› a restore that writes secrets moves session_epoch past both timelines (backup epoch %s)', (_which, backupEpoch) => {
    const secret = secretsRepo.get(db, 'server_secret')!;
    const file = structuredClone(exportAll(db, { includeSecrets: true, now: T0 }));
    file.data.secrets = { ...file.data.secrets, session_epoch: String(backupEpoch) };
    const now = T0 + HOUR;
    // A cookie of this timeline (epoch 3) and one of the backup's.
    const cookies = [issueSession(secret, 3, now), issueSession(secret, backupEpoch, now)];

    const result = restoreAll(db, file, { dir, now });

    expect(secretsRepo.get(db, 'session_epoch')).toBe(String(Math.max(3, backupEpoch) + 1));
    for (const cookie of cookies) expect(validateSession(db, cookie, now, 30)).toBe(false);
    expect(result.secretsWritten).toBe(true);
  });

  it('› a restore that writes only the passcode hash still moves the epoch', () => {
    const file = structuredClone(exportAll(db, { includeSecrets: false, now: T0 }));
    file.data.secrets = { passcode_hash: HASH_A };

    expect(restoreAll(db, file, { dir, now: T0 + HOUR }).secretsWritten).toBe(true);
    expect(secretsRepo.get(db, 'session_epoch')).toBe('4');
  });

  it.each([
    ['1e22', '1' + '0'.repeat(22)],
    ['2^53', '9007199254740992'],
    ['MAX_SAFE_INTEGER, so the next epoch is not safe', String(Number.MAX_SAFE_INTEGER)],
  ])('› a backup whose session_epoch is too large (%s) is invalid_backup, and nothing changes', async (_which, epoch) => {
    secretsRepo.put(db, 'passcode_hash', HASH_A);
    const cookie = `slipstream_session=${issueSession(secretsRepo.get(db, 'server_secret')!, 3, clock.now())}`;
    const file = structuredClone(exportAll(db, { includeSecrets: true, now: T0 }));
    file.data.secrets = { ...file.data.secrets, server_secret: 'another-server-secret-0123456789', session_epoch: epoch };
    const before = snapshot();

    const res = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      headers: { ...JSON_HEADERS, cookie },
      payload: file,
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_backup');
    expect(snapshot()).toEqual(before);
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
    expect(events).toEqual([]);
    // The cookie from before still signs in.
    expect((await app.inject({ method: 'GET', url: '/api/backups', headers: { cookie } })).statusCode).toBe(200);
  });

  it('› a schema-1 backup restores into the current schema, its templates in (name, id) order', async () => {
    // Add templates with names that will be out of order when reversed
    templatesRepo.insert(db, { name: 'Change request', defaults: {} }, iso(T0));
    templatesRepo.insert(db, { name: 'Aa First', defaults: {} }, iso(T0 + 1));
    const restore = (payload: unknown) =>
      app.inject({ method: 'POST', url: '/api/backups/restore', headers: JSON_HEADERS, payload: payload as object });
    // A file as schema 1 wrote it: templates have no position.
    const v1 = structuredClone(exportAll(db, { includeSecrets: false, now: T0 })) as any;
    v1.schemaVersion = 1;
    // Remove positions and put them in explicit order that differs from (name, id) sort
    const templates = v1.data.templates.map(({ position: _position, ...template }: any) => template);
    // Put in reverse alphabetical order: Weekly, Change, Aa
    v1.data.templates = [
      templates.find((t: any) => t.name === 'Weekly review'),
      templates.find((t: any) => t.name === 'Change request'),
      templates.find((t: any) => t.name === 'Aa First'),
    ];
    const before = snapshot();

    // Rows the API could not have written are still refused, and an upgrade never crashes on junk.
    const refused = {
      'javascript: link': (d: any) => (d.tasks[0].link = 'javascript:alert(1)'),
      'templates not a list': (d: any) => (d.templates = 'junk'),
      'a template not an object': (d: any) => (d.templates[0] = 7),
      'no data': (_d: any, file: any) => delete file.data,
    };
    for (const [why, change] of Object.entries(refused)) {
      const file = structuredClone(v1);
      change(file.data, file);
      const res = await restore(file);
      expect(res.statusCode, why).toBe(400);
      expect(res.json(), why).toMatchObject({ error: 'invalid_backup' });
    }
    expect(snapshot()).toEqual(before);

    const res = await restore(v1);
    expect(res.statusCode).toBe(200);
    // After upgrade, templates should be in (name, id) order, same as the migration would give
    const restored = templatesRepo.list(db).map((t) => [t.name, t.position]);
    const sortedByNameId = v1.data.templates
      .slice()
      .sort((a: any, b: any) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .map((t: any, i: number) => [t.name, i]);
    expect(restored).toEqual(sortedByNameId);
  });

  it('› restore writes safety backup first', () => {
    const file = exportAll(db, { includeSecrets: true, now: T0 });
    tasksRepo.insert(db, { boardId: mainBoard().id, title: 'Added after the backup' }, iso(T0 + HOUR));
    const current = snapshot();
    // The safety backup always carries the secrets, whatever "include secrets" says,
    // so undoing a restore also brings back the passcode and the ntfy token.
    expect(settingsRepo.get(db).backup.includeSecrets).toBe(false);
    const expectedSafety = exportAll(db, { includeSecrets: true, now: T0 + 2 * HOUR });
    expect(expectedSafety.data.secrets?.server_secret).toBeTruthy();
    expect(expectedSafety.data.channels[0].config.token).toBe('tk_one');

    // When the safety backup can't be written, nothing is restored.
    writeFileSync(dir, 'a file where the backups directory should be');
    expect(() => restoreAll(db, file, { dir, now: T0 + 2 * HOUR })).toThrow(/safety backup/i);
    expect(snapshot()).toEqual(current);
    rmSync(dir);

    const { safetyBackup } = restoreAll(db, file, { dir, now: T0 + 2 * HOUR });
    expect(readdirSync(dir)).toEqual([safetyBackup]);
    expect(JSON.parse(readFileSync(join(dir, safetyBackup), 'utf8'))).toEqual(expectedSafety);
    expect(tasksRepo.list(db).some((t) => t.title === 'Added after the backup')).toBe(false);
  });

  it('› newer schemaVersion rejected and data untouched', async () => {
    const before = snapshot();
    const file = exportAll(db, { includeSecrets: false, now: T0 });
    const newer = { ...file, schemaVersion: SCHEMA_VERSION + 1, data: { boards: 'reshaped by a later version' } };

    const res = await app.inject({ method: 'POST', url: '/api/backups/restore', headers: JSON_HEADERS, payload: newer });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'newer_backup' });
    expect(snapshot()).toEqual(before);
    expect(listBackups(dir)).toEqual([]); // rejected before the safety backup
    expect(events).toEqual([]);
  });

  it('› corrupted JSON rejected and data untouched', async () => {
    const before = snapshot();
    const text = JSON.stringify(exportAll(db, { includeSecrets: false, now: T0 }));
    const truncated = text.slice(0, Math.floor(text.length / 2));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'slipstream-20261201-030000.json'), truncated);

    const byName = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      headers: JSON_HEADERS,
      payload: { name: 'slipstream-20261201-030000.json' },
    });
    expect(byName.statusCode).toBe(400);
    expect(byName.json()).toMatchObject({ error: 'invalid_backup' });

    const upload = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      headers: JSON_HEADERS,
      payload: truncated,
    });
    expect(upload.statusCode).toBe(400);
    expect(upload.json()).toMatchObject({ error: 'invalid_backup' });

    expect(snapshot()).toEqual(before);
    expect(listBackups(dir).map((b) => b.name)).toEqual(['slipstream-20261201-030000.json']);
    expect(events).toEqual([]);
  });

  it('› a backup with rows the API could not have written, or that breaks a constraint, changes nothing', async () => {
    const file = exportAll(db, { includeSecrets: false, now: T0 });
    const existing = writeBackup(dir, file);
    const before = snapshot();
    const restore = (payload: unknown) =>
      app.inject({ method: 'POST', url: '/api/backups/restore', headers: JSON_HEADERS, payload: payload as object });
    const variant = (change: (data: any) => void) => {
      const copy = structuredClone(file) as any;
      change(copy.data);
      return copy;
    };
    const ticketId = file.data.fields.find((f) => f.type === 'url')!.id;
    const ticketTask = (d: any) => d.tasks.find((t: any) => t.values[ticketId] !== undefined);

    const rejected = {
      'status outside the enum': variant((d) => (d.tasks[0].status = 'cruising')),
      'javascript: link': variant((d) => (d.tasks[0].link = 'javascript:alert(document.cookie)')),
      '5000-character title': variant((d) => (d.tasks[0].title = 'x'.repeat(5000))),
      'junk template defaults': variant(
        (d) => (d.templates[0].defaults = { link: 'javascript:alert(1)', alarms: 'junk', priority: 9 })
      ),
      'javascript: in a url field value': variant((d) => (ticketTask(d).values[ticketId] = 'javascript:alert(1)')),
      'data: in a url field value': variant((d) => (ticketTask(d).values[ticketId] = 'data:text/html,<b>x</b>')),
      'javascript: in a template url default': variant(
        (d) => (d.templates[0].defaults.values[ticketId] = 'javascript:alert(1)')
      ),
      'non-http ntfy server': variant((d) => (d.channels[0].config.server = 'file:///etc/passwd')),
      'no main board': variant((d) => (d.boards = d.boards.filter((b: any) => b.placement !== 'main'))),
      'malformed passcode hash': variant((d) => (d.secrets = { passcode_hash: 'not-a-hash' })),
      'not a backup': { format: 'something-else' },
      // Valid in shape, but a task points at a board that isn't in the file.
      'task without its board': variant((d) => (d.tasks[0].boardId = 'no-such-board')),
    };
    for (const [why, payload] of Object.entries(rejected)) {
      const res = await restore(payload);
      expect(res.statusCode, why).toBe(400);
      expect(res.json(), why).toMatchObject({ error: 'invalid_backup' });
    }

    expect(snapshot()).toEqual(before);
    expect(events).toEqual([]);
    // The safety backup of a restore that failed is removed again.
    expect(readdirSync(dir)).toEqual([existing]);
  });

  it('› an invalid_backup echoes at most 20 issues, and says when there were more', async () => {
    const before = snapshot();
    const file = JSON.parse(JSON.stringify(exportAll(db, { includeSecrets: false, now: T0 })));
    file.data.tasks = Array(10_000).fill(5);
    const res = await app.inject({ method: 'POST', url: '/api/backups/restore', headers: JSON_HEADERS, payload: file });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.error).toBe('invalid_backup');
    expect(body.issues.length).toBeLessThanOrEqual(20);
    expect(body.issues[0].path).toEqual(['data', 'tasks', 0]);
    expect(body.truncated).toBe(true);
    expect(snapshot()).toEqual(before);

    // One bad row: its issue comes back with no flag
    const one = JSON.parse(JSON.stringify(exportAll(db, { includeSecrets: false, now: T0 })));
    one.data.tasks[0] = 5;
    const single = await app.inject({ method: 'POST', url: '/api/backups/restore', headers: JSON_HEADERS, payload: one });
    expect(single.json().issues).toHaveLength(1);
    expect(single.json()).not.toHaveProperty('truncated');
  });

  it('› a storage error during restore is a 500, and nothing changes', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const file = exportAll(db, { includeSecrets: false, now: T0 });
    const existing = writeBackup(dir, file);
    const before = snapshot();

    db.exec('PRAGMA query_only = ON'); // every write fails with SQLITE_READONLY, not a constraint
    try {
      const res = await app.inject({ method: 'POST', url: '/api/backups/restore', headers: JSON_HEADERS, payload: file });
      expect(res.statusCode).toBe(500);
    } finally {
      db.exec('PRAGMA query_only = OFF');
      errors.mockRestore();
    }

    expect(snapshot()).toEqual(before);
    expect(readdirSync(dir)).toEqual([existing]);
    expect(events).toEqual([]);
  });

  it('› secrets excluded by default and kept on restore', async () => {
    secretsRepo.put(db, 'passcode_hash', HASH_A);
    const serverSecret = secretsRepo.get(db, 'server_secret')!;
    const cookie = `slipstream_session=${issueSession(serverSecret, 3, clock.now())}`;
    const headers = { ...JSON_HEADERS, cookie };

    const made = await app.inject({ method: 'POST', url: '/api/backups', headers });
    expect(made.statusCode).toBe(200);
    const { name } = made.json();
    const text = readFileSync(join(dir, name), 'utf8');
    const file = JSON.parse(text);
    expect(file.data).not.toHaveProperty('secrets');
    expect(file.data.channels[0].config).not.toHaveProperty('token');
    for (const secret of [HASH_A, serverSecret, 'tk_one']) expect(text).not.toContain(secret);

    // The secrets change after the backup; restoring it keeps the current ones.
    secretsRepo.put(db, 'passcode_hash', HASH_B);
    setToken('tk_two');

    const restored = await app.inject({ method: 'POST', url: '/api/backups/restore', headers, payload: { name } });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().reauth).toBe(false);
    expect(secretsRepo.get(db, 'passcode_hash')).toBe(HASH_B);
    expect(secretsRepo.get(db, 'server_secret')).toBe(serverSecret);
    expect(secretsRepo.get(db, 'session_epoch')).toBe('3');
    expect(channelsRepo.list(db)[0].config.token).toBe('tk_two');

    // The session that restored is still signed in.
    expect((await app.inject({ method: 'GET', url: '/api/backups', headers: { cookie } })).statusCode).toBe(200);

    // A channel set up again since (a new id) still keeps its token.
    db.exec('DELETE FROM channel');
    channelsRepo.insert(
      db,
      { enabled: true, config: { server: 'https://ntfy.example.com', topic: 'strips', token: 'tk_three', priorityMap: [2, 3, 4, 5] } },
      iso(T0)
    );
    restoreAll(db, file, { dir, now: T0 });
    expect(channelsRepo.list(db)).toEqual([
      expect.objectContaining({ id: file.data.channels[0].id, config: expect.objectContaining({ token: 'tk_three' }) }),
    ]);

    // A token for another ntfy server doesn't carry over.
    db.exec('DELETE FROM channel');
    channelsRepo.insert(
      db,
      { enabled: true, config: { server: 'https://other.example.com', topic: 'strips', token: 'tk_four', priorityMap: [2, 3, 4, 5] } },
      iso(T0)
    );
    restoreAll(db, file, { dir, now: T0 });
    expect(channelsRepo.list(db)).toEqual([
      expect.objectContaining({ id: file.data.channels[0].id, config: expect.objectContaining({ token: null }) }),
    ]);

    // Nor does the token of the same channel since moved to another server.
    const [current] = channelsRepo.list(db);
    channelsRepo.update(
      db,
      current.id,
      { config: { ...current.config, server: 'https://other.example.com', token: 'tk_five' } },
      current.version,
      iso(T0)
    );
    restoreAll(db, file, { dir, now: T0 });
    expect(channelsRepo.list(db)).toEqual([
      expect.objectContaining({
        id: file.data.channels[0].id,
        config: expect.objectContaining({ server: 'https://ntfy.example.com', token: null }),
      }),
    ]);

    // The token stays with its server whatever the topic: a new topic on the same server keeps it.
    db.exec('DELETE FROM channel');
    channelsRepo.insert(
      db,
      { enabled: true, config: { server: 'https://ntfy.example.com/', topic: 'renamed', token: 'tk_six', priorityMap: [2, 3, 4, 5] } },
      iso(T0)
    );
    restoreAll(db, file, { dir, now: T0 });
    expect(channelsRepo.list(db)[0].config).toMatchObject({ topic: 'strips', token: 'tk_six' });
  });

  it('› prune keeps 14', () => {
    const names = Array.from({ length: 20 }, (_, i) =>
      writeBackup(dir, exportAll(db, { includeSecrets: false, now: T0 + i * DAY }))
    );
    expect(names[0]).toBe('slipstream-20261214-090000.json');
    writeFileSync(join(dir, 'notes.txt'), 'not a backup');

    const removed = pruneBackups(dir, 14);

    expect([...removed].sort()).toEqual(names.slice(0, 6));
    expect(listBackups(dir).map((b) => b.name)).toEqual(names.slice(6).reverse());
    expect(existsSync(join(dir, 'notes.txt'))).toBe(true);
  });

  it('› download rejects ../ names', async () => {
    const outside = 'slipstream-20261201-030000.json';
    writeFileSync(join(dataDir, outside), '{"outside":true}');
    mkdirSync(dir, { recursive: true });

    for (const url of [
      `/api/backups/..%2F${outside}`,
      '/api/backups/..%2F..%2F..%2Fetc%2Fpasswd',
      '/api/backups/%2Fetc%2Fpasswd',
      '/api/backups/slipstream.db',
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_name' });
    }

    const del = await app.inject({ method: 'DELETE', url: `/api/backups/..%2F${outside}`, headers: JSON_HEADERS });
    expect(del.statusCode).toBe(400);
    const restore = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      headers: JSON_HEADERS,
      payload: { name: `../${outside}` },
    });
    expect(restore.statusCode).toBe(400);
    expect(restore.json()).toMatchObject({ error: 'invalid_name' });
    expect(existsSync(join(dataDir, outside))).toBe(true);

    const missing = await app.inject({ method: 'GET', url: '/api/backups/slipstream-20990101-000000.json' });
    expect(missing.statusCode).toBe(404);
  });

  it('› back up now, list, download and delete', async () => {
    const first = await app.inject({ method: 'POST', url: '/api/backups', headers: JSON_HEADERS });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ name: 'slipstream-20261214-090000.json', size: expect.any(Number), createdAt: iso(T0) });

    // A second backup in the same second gets its own file.
    const second = (await app.inject({ method: 'POST', url: '/api/backups', headers: JSON_HEADERS })).json();
    expect(second.name).toBe('slipstream-20261214-090000-2.json');

    const list = await app.inject({ method: 'GET', url: '/api/backups' });
    expect(list.json()).toEqual([second, first.json()]);

    const download = await app.inject({ method: 'GET', url: `/api/backups/${second.name}` });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-disposition']).toBe(`attachment; filename="${second.name}"`);
    expect(download.headers['content-type']).toMatch(/^application\/json/);
    expect(download.body).toBe(readFileSync(join(dir, second.name), 'utf8'));
    expect(BackupFile.safeParse(download.json()).success).toBe(true);

    const del = await app.inject({ method: 'DELETE', url: `/api/backups/${second.name}`, headers: JSON_HEADERS });
    expect(del.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/backups' })).json()).toEqual([first.json()]);
    const again = await app.inject({ method: 'DELETE', url: `/api/backups/${second.name}`, headers: JSON_HEADERS });
    expect(again.statusCode).toBe(404);
  });

  it('› restore by upload takes a body over 1 MB, then emits reset', async () => {
    const notes = 'x'.repeat(1_500_000);
    const long = tasksRepo.insert(db, { boardId: mainBoard().id, title: 'Long notes', notes }, iso(T0));
    const file = exportAll(db, { includeSecrets: false, now: T0 });
    const payload = JSON.stringify(file);
    expect(payload.length).toBeGreaterThan(1024 * 1024);
    tasksRepo.remove(db, long.id);

    const res = await app.inject({ method: 'POST', url: '/api/backups/restore', headers: JSON_HEADERS, payload });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, safetyBackup: expect.stringMatching(/^slipstream-[\d-]+\.json$/), reauth: false });
    expect(events).toEqual([{ type: 'reset' }]);
    expect(tasksRepo.get(db, long.id).notes).toBe(notes);

    // Other routes keep the 1 MB limit.
    const big = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: JSON_HEADERS,
      payload: JSON.stringify({ boardId: mainBoard().id, title: 'Too big', notes }),
    });
    expect(big.statusCode).toBe(413);
  });

  it('› scheduled backups run once per period and keep the retention count', async () => {
    updateSettings((s) => ({ ...s, backup: { ...s.backup, schedule: 'daily', at: '03:00', retention: 2 } }));
    const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz: 'UTC' });
    const scheduler = createScheduler({ db, bus, clock, dispatcher, tz: 'UTC', backupDir: dir });
    const backedUpAt = async (ms: number) => {
      clock.set(ms);
      return (await scheduler.runDue(ms)).backedUp;
    };
    const DUE = Date.UTC(2026, 11, 15, 3, 0);

    expect(await backedUpAt(T0)).toBe(true); // the first run catches up once
    expect(await backedUpAt(T0 + 15_000)).toBe(false);
    expect(await backedUpAt(DUE - 1_000)).toBe(false);
    expect(await backedUpAt(DUE)).toBe(true);
    expect(await backedUpAt(DUE + 15_000)).toBe(false);
    expect(await backedUpAt(DUE + 3 * DAY)).toBe(true); // after downtime: once, not three times
    expect(await backedUpAt(DUE + 3 * DAY + 15_000)).toBe(false);
    expect(listBackups(dir).map((b) => b.name)).toEqual([
      'slipstream-20261218-030000.json',
      'slipstream-20261215-030000.json',
    ]);

    // Weekly runs on the first day of the week (Monday by default).
    updateSettings((s) => ({ ...s, backup: { ...s.backup, schedule: 'weekly' } }));
    const MONDAY = Date.UTC(2026, 11, 21, 3, 0);
    expect(await backedUpAt(MONDAY - 1_000)).toBe(false);
    expect(await backedUpAt(MONDAY)).toBe(true);
    expect(await backedUpAt(MONDAY + DAY)).toBe(false);

    updateSettings((s) => ({ ...s, backup: { ...s.backup, schedule: 'off' } }));
    expect(await backedUpAt(MONDAY + 8 * DAY)).toBe(false);
    expect(events.filter((e) => e.type === 'reset')).toEqual([]);
  });
});
