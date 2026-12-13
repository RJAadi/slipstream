/**
 * Backup and restore: a versioned JSON export of every table.
 *
 * Backups live in $DATA_DIR/backups as `slipstream-YYYYMMDD-HHmmss.json` (UTC
 * export time). A restore validates the whole file before it writes anything,
 * takes a safety backup of the current data, then replaces every table in one
 * transaction, so a failure at any point leaves the data as it was.
 */

import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z, type ZodError } from 'zod';
import { SCHEMA_VERSION, tx, type DatabaseSync } from '../db/db.ts';
import { APP_VERSION } from '../version.ts';
import { BackupFile } from '../../../shared/src/schemas.ts';
import type { BackupEntry } from '../../../shared/src/types.ts';
import { NotFoundError, objectToRow, rowToObject } from '../repo/rows.ts';
import * as settingsRepo from '../repo/settings.ts';
import * as secretsRepo from '../repo/secrets.ts';
import { REDACTED_TOKEN } from '../notify/ntfy.ts';

type Data = BackupFile['data'];
type ChannelRow = Data['channels'][number];

/** Every table a backup carries, ordered so each foreign key points at an earlier one. */
const TABLES = ['board', 'sector', 'field', 'task', 'alarm', 'notification', 'template', 'channel'] as const;
type Table = (typeof TABLES)[number];

const SECRET_KEYS = ['server_secret', 'passcode_hash', 'session_epoch'] as const;

/** The only names the API accepts; checked before any filesystem access. */
export const BACKUP_NAME = /^slipstream-[\d-]+\.json$/;

export const backupDirFor = (dataDir: string) => join(dataDir, 'backups');

export type BackupErrorCode = 'invalid_name' | 'invalid_backup' | 'newer_backup' | 'safety_backup_failed';

/** A rejected backup operation; the HTTP layer answers `{ error: code, message, issues? }`. */
export class BackupError extends Error {
  public readonly code: BackupErrorCode;
  public readonly statusCode: number;
  /** The schema's findings, when the file failed validation. */
  public readonly issues?: ZodError['issues'];

  constructor(
    code: BackupErrorCode,
    message: string,
    { statusCode = 400, issues, cause }: { statusCode?: number; issues?: ZodError['issues']; cause?: unknown } = {}
  ) {
    super(message, { cause });
    this.name = 'BackupError';
    this.code = code;
    this.statusCode = statusCode;
    this.issues = issues;
  }
}

// ---- Export -----------------------------------------------------------------

function readRows<T>(db: DatabaseSync, table: Table): T[] {
  const rows = db.prepare(`SELECT * FROM ${table} ORDER BY id`).all() as Record<string, unknown>[];
  return rows.map((row) => rowToObject<T>(table, row));
}

function readSecrets(db: DatabaseSync): NonNullable<Data['secrets']> {
  const secrets: NonNullable<Data['secrets']> = {};
  for (const key of SECRET_KEYS) {
    const value = secretsRepo.get(db, key);
    if (value !== null) secrets[key] = value;
  }
  return secrets;
}

export interface ExportOptions {
  /** Include the `secret` table and the channel tokens. */
  includeSecrets: boolean;
  /** Export time (epoch ms); defaults to the system clock. */
  now?: number;
}

export function exportAll(db: DatabaseSync, { includeSecrets, now = Date.now() }: ExportOptions): BackupFile {
  const channels = readRows<ChannelRow>(db, 'channel').map((channel) => {
    if (includeSecrets) return channel;
    const { token: _token, ...config } = channel.config;
    return { ...channel, config };
  });

  const data: Data = {
    boards: readRows(db, 'board'),
    sectors: readRows(db, 'sector'),
    fields: readRows(db, 'field'),
    tasks: readRows(db, 'task'),
    alarms: readRows(db, 'alarm'),
    notifications: readRows(db, 'notification'),
    templates: readRows(db, 'template'),
    channels,
    settings: settingsRepo.get(db),
  };
  if (includeSecrets) data.secrets = readSecrets(db);

  return {
    format: 'slipstream-backup',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    appVersion: APP_VERSION,
    data,
  };
}

// ---- Files ------------------------------------------------------------------

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';

/** `YYYYMMDD-HHmmss` in UTC. */
function fileStamp(exportedAt: string): string {
  const ms = Date.parse(exportedAt);
  const iso = new Date(Number.isNaN(ms) ? Date.now() : ms).toISOString();
  return iso.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
}

/**
 * Writes `file` as a new backup in `dir` (created if needed) and returns its
 * name. It never replaces a file: a second backup in the same second gets a
 * `-2`, `-3`… suffix. The file is written and synced under a temporary name,
 * then renamed, so a crash can't leave a partial file under a backup name.
 */
export function writeBackup(dir: string, file: BackupFile): string {
  mkdirSync(dir, { recursive: true });
  const stamp = fileStamp(file.exportedAt);
  let name = `slipstream-${stamp}.json`;
  for (let n = 2; existsSync(join(dir, name)); n++) name = `slipstream-${stamp}-${n}.json`;

  const temp = join(dir, `.${name}.tmp`);
  try {
    const fd = openSync(temp, 'w', 0o600);
    try {
      writeFileSync(fd, JSON.stringify(file));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, join(dir, name));
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
  return name;
}

const STAMPED_NAME = /^slipstream-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-\d+)?\.json$/;

/** The export time a backup's name records, if it follows the usual pattern. */
function stampedAt(name: string): number | null {
  const m = STAMPED_NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

const byName = new Intl.Collator('en', { numeric: true });
const stem = (name: string) => name.slice(0, -'.json'.length);

/** The backups in `dir`, newest first; [] when it doesn't exist yet. */
export function listBackups(dir: string): BackupEntry[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }

  const entries: Array<BackupEntry & { at: number }> = [];
  for (const name of names) {
    if (!BACKUP_NAME.test(name)) continue;
    const stat = lstatSync(join(dir, name));
    if (!stat.isFile()) continue;
    const at = stampedAt(name) ?? stat.mtimeMs;
    entries.push({ name, size: stat.size, createdAt: new Date(at).toISOString(), at });
  }
  entries.sort((a, b) => b.at - a.at || byName.compare(stem(b.name), stem(a.name)));
  return entries.map(({ at: _at, ...entry }) => entry);
}

/** Deletes all but the newest `keep` backups (always keeping one); returns the deleted names. */
export function pruneBackups(dir: string, keep: number): string[] {
  if (!Number.isFinite(keep)) return [];
  const doomed = listBackups(dir).slice(Math.max(1, Math.floor(keep)));
  for (const { name } of doomed) unlinkSync(join(dir, name));
  return doomed.map((b) => b.name);
}

/** The path of backup `name` in `dir`. Anything but a plain backup name is invalid_name. */
export function backupPath(dir: string, name: string): string {
  if (!BACKUP_NAME.test(name)) throw new BackupError('invalid_name', 'Not a backup file name');
  const root = resolve(dir);
  const path = resolve(root, name);
  if (dirname(path) !== root) throw new BackupError('invalid_name', 'Not a backup file name');
  return path;
}

/** The real path of an existing backup file; a link that leads out of `dir` is invalid_name. */
export function existingBackup(dir: string, name: string): string {
  const path = backupPath(dir, name);
  let real: string;
  try {
    real = realpathSync(path);
  } catch (error) {
    if (isMissing(error)) throw new NotFoundError('Backup', name);
    throw error;
  }
  if (dirname(real) !== realpathSync(dir) || !statSync(real).isFile()) {
    throw new BackupError('invalid_name', 'Not a backup file name');
  }
  return real;
}

/** The parsed JSON of backup `name`; invalid_backup when it isn't JSON. */
export function readBackup(dir: string, name: string): unknown {
  const text = readFileSync(existingBackup(dir, name), 'utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new BackupError('invalid_backup', `${name} is not valid JSON`);
  }
}

export function deleteBackup(dir: string, name: string): void {
  unlinkSync(existingBackup(dir, name));
}

// ---- Restore ----------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * upgraders[v] turns a schema-v backup into a schema v + 1 one. Schema 1 is the
 * first. Each one runs before the file is validated, so it reshapes only what
 * it finds and leaves anything else for the schema to reject.
 */
export const upgraders: Record<number, (file: unknown) => unknown> = {
  // Schema 2 gave templates a position: sort by (name, id) and assign 0..n-1, matching the migration.
  1: (file) => {
    const upgraded: Record<string, unknown> = { ...(file as Record<string, unknown>), schemaVersion: 2 };
    const { data } = upgraded;
    if (isRecord(data) && Array.isArray(data.templates)) {
      const sorted = data.templates
        .slice()
        .sort((a: unknown, b: unknown) => {
          if (!isRecord(a) || !isRecord(b)) return 0;
          const nameA = String(a.name ?? '');
          const nameB = String(b.name ?? '');
          const nameCmp = nameA.localeCompare(nameB);
          if (nameCmp !== 0) return nameCmp;
          const idA = String(a.id ?? '');
          const idB = String(b.id ?? '');
          return idA.localeCompare(idB);
        });
      const templates = sorted.map((t: unknown, position) => (isRecord(t) ? { ...t, position } : t));
      upgraded.data = { ...data, templates };
    }
    return upgraded;
  },
};

const Envelope = z.object({
  format: z.literal('slipstream-backup'),
  schemaVersion: z.number().int().positive(),
});

/** A ZodError as invalid_backup, its first finding in the message. */
function invalid(error: ZodError): BackupError {
  const [first] = error.issues;
  const where = first?.path.length ? `${first.path.join('.')}: ` : '';
  return new BackupError('invalid_backup', `Not a valid Slipstream backup (${where}${first?.message})`, {
    issues: error.issues,
  });
}

/**
 * Validates a backup and upgrades it to the current schema. Throws
 * newer_backup for a later schema (before the data is looked at, since its
 * shape may differ), and invalid_backup when the file doesn't match.
 */
export function parseBackup(input: unknown): BackupFile {
  const envelope = Envelope.safeParse(input);
  if (!envelope.success) throw invalid(envelope.error);
  const { schemaVersion } = envelope.data;
  if (schemaVersion > SCHEMA_VERSION) {
    throw new BackupError(
      'newer_backup',
      `This backup is from a newer version of Slipstream (schema ${schemaVersion}; this server reads up to ${SCHEMA_VERSION})`
    );
  }
  let file = input;
  for (let v = schemaVersion; v < SCHEMA_VERSION; v++) {
    const upgrade = upgraders[v];
    if (!upgrade) throw new BackupError('invalid_backup', `Backups with schema version ${v} can't be upgraded`);
    file = upgrade(file);
  }
  const parsed = BackupFile.safeParse(file);
  if (!parsed.success) throw invalid(parsed.error);
  return parsed.data;
}

export interface RestoreOptions {
  /** Where the safety backup goes. */
  dir: string;
  /** Time of the safety backup (epoch ms); defaults to the system clock. */
  now?: number;
}

/** SQLITE_CONSTRAINT, the primary code of every constraint failure. */
const SQLITE_CONSTRAINT = 19;

const isConstraintError = (error: unknown) =>
  (error as { code?: unknown }).code === 'ERR_SQLITE_ERROR' &&
  (((error as { errcode?: number }).errcode ?? 0) & 0xff) === SQLITE_CONSTRAINT;

/**
 * Replaces all data with the backup `input` (parsed JSON). It validates the
 * file, writes a safety backup of the current data, secrets included (it
 * lives beside the database, and undoing a restore must bring them back),
 * then deletes and inserts every table in one transaction. Secrets and
 * channel tokens the file leaves out keep their current values. Nothing
 * changes unless all of it succeeds; a failed restore removes its safety
 * backup again. The caller emits `reset`.
 *
 * A file that writes any secret also moves `session_epoch` past both the
 * current epoch and the file's, so no session from before the restore, issued
 * here or on the backup's timeline, stays valid. `secretsWritten` says so.
 * A file whose epoch would make that move unsafe is invalid_backup, before
 * anything is written.
 */
export function restoreAll(
  db: DatabaseSync,
  input: unknown,
  { dir, now = Date.now() }: RestoreOptions
): { safetyBackup: string; secretsWritten: boolean } {
  const file = parseBackup(input);
  const epoch = epochAfterRestore(db, file.data);

  let safetyBackup: string;
  try {
    safetyBackup = writeBackup(dir, exportAll(db, { includeSecrets: true, now }));
  } catch (error) {
    throw new BackupError('safety_backup_failed', 'Could not write the safety backup, so nothing was restored', {
      statusCode: 500,
      cause: error,
    });
  }

  try {
    tx(db, () => replaceAll(db, file.data, epoch));
  } catch (error) {
    // The data is as it was, so the safety backup would only count against retention.
    rmSync(join(dir, safetyBackup), { force: true });
    // A constraint the schema can't see, such as a task whose board isn't in the file.
    // Anything else (a full disk, an I/O error) is the server's problem: a 500.
    if (isConstraintError(error)) {
      throw new BackupError('invalid_backup', `The backup doesn't fit the database: ${(error as Error).message}`);
    }
    throw error;
  }
  return { safetyBackup, secretsWritten: epoch !== null };
}

/**
 * The `session_epoch` restoring `data` stores: max(the current epoch, the
 * file's) + 1 when the file writes any secret, else null (the epoch stays).
 * An epoch that isn't a safe integer is refused: past 2^53 the + 1 is lost,
 * and from 1e21 the stored string becomes `1e+21`, which reads back as 1.
 */
function epochAfterRestore(db: DatabaseSync, data: Data): number | null {
  const secrets = data.secrets ?? {};
  if (!SECRET_KEYS.some((key) => secrets[key] !== undefined)) return null;
  const before = parseInt(secretsRepo.get(db, 'session_epoch') || '0', 10);
  const inFile = secrets.session_epoch === undefined ? before : Number(secrets.session_epoch);
  const next = Math.max(before, inFile) + 1;
  if (!Number.isSafeInteger(inFile) || !Number.isSafeInteger(next)) {
    throw new BackupError('invalid_backup', 'The backup\'s session_epoch is too large');
  }
  return next;
}

/**
 * Runs inside one transaction: no step may open its own. `epoch` is
 * epochAfterRestore's: when not null, the file's secrets are written and
 * then the epoch.
 */
function replaceAll(db: DatabaseSync, data: Data, epoch: number | null): void {
  const keepToken = currentTokens(db);

  for (const table of [...TABLES].reverse()) db.exec(`DELETE FROM ${table}`);

  insertRows(db, 'board', data.boards);
  insertRows(db, 'sector', data.sectors);
  insertRows(db, 'field', data.fields);
  insertRows(db, 'task', data.tasks);
  insertRows(db, 'alarm', data.alarms);
  insertRows(db, 'notification', data.notifications);
  insertRows(db, 'template', data.templates);
  insertRows(
    db,
    'channel',
    data.channels.map((channel) => {
      const { server, topic, token, priorityMap } = channel.config;
      const missing = token === undefined || token === REDACTED_TOKEN;
      return { ...channel, config: { server, topic, token: missing ? keepToken(channel) : token, priorityMap } };
    })
  );

  settingsRepo.put(db, settingsRepo.mergeWithDefaults(data.settings));

  if (epoch === null) return;
  for (const key of SECRET_KEYS) {
    const value = data.secrets?.[key];
    if (value !== undefined) secretsRepo.put(db, key, value);
  }
  secretsRepo.put(db, 'session_epoch', String(epoch));
}

/**
 * The stored token of the same channel: matched by id, else by type, server
 * and topic (the first such channel). A token never moves to another server.
 */
function currentTokens(db: DatabaseSync): (channel: ChannelRow) => string | null {
  const endpoint = (c: ChannelRow) => JSON.stringify([c.type, c.config.server, c.config.topic]);
  const byId = new Map<string, string | null>();
  const byEndpoint = new Map<string, string | null>();
  for (const c of readRows<ChannelRow>(db, 'channel')) {
    byId.set(c.id, c.config.token ?? null);
    if (!byEndpoint.has(endpoint(c))) byEndpoint.set(endpoint(c), c.config.token ?? null);
  }
  return (channel) =>
    byId.has(channel.id) ? (byId.get(channel.id) ?? null) : (byEndpoint.get(endpoint(channel)) ?? null);
}

/** Inserts rows by the table's own column list, so only known columns are ever named. */
function insertRows(db: DatabaseSync, table: Table, rows: readonly object[]): void {
  const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
  const stmt = db.prepare(
    `INSERT INTO ${table} (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
  );
  for (const row of rows) {
    const values = objectToRow(table, row as Record<string, unknown>);
    stmt.run(...(columns.map((c) => values[c] ?? null) as any[]));
  }
}
