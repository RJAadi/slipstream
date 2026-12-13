/**
 * Fixtures for the end-to-end suite.
 *
 * Each worker runs the built server (`npm run build` first) on a free port,
 * with its own temporary DATA_DIR, and stops it with SIGTERM when it is done.
 * Every test that uses `api` starts from the same data, the first-run
 * content: the worker backs it up once the server is up and restores that
 * before each test. A test that changes what a restore keeps (the passcode),
 * or needs an empty backup list, starts its own server with `freshServer`.
 */

import { test as base, expect, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Alarm, Board, Notification, RepeatRule, Sector, Settings, Task } from '@slipstream/shared';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAIN = join(ROOT, 'server', 'dist', 'main.js');
const INDEX = join(ROOT, 'server', 'public', 'index.html');

/** The server's zone and the browser's, so wall-clock times agree. */
export const ZONE = 'Europe/Amsterdam';

/** Ports a developer's own servers use (the app's default, Vite, and others): never these. */
const RESERVED_PORTS = new Set([4780, 5173, 4790, 8765, 8090]);

/** Settings the server reads from the environment; a run never inherits them. */
const SERVER_ENV = ['PORT', 'HOST', 'DATA_DIR', 'SLIPSTREAM_PASSCODE', 'TZ', 'PUBLIC_URL', 'TRUST_PROXY'];

const STARTUP_MS = 15_000;
const STOP_MS = 5_000;

/** A free port on loopback: bind port 0, read the port, close. */
async function freePort(): Promise<number> {
  for (;;) {
    const port = await new Promise<number>((resolve, reject) => {
      const probe = createServer();
      probe.once('error', reject);
      probe.listen(0, '127.0.0.1', () => {
        const { port } = probe.address() as AddressInfo;
        probe.close(() => resolve(port));
      });
    });
    if (!RESERVED_PORTS.has(port)) return port;
  }
}

// ---- The API, as a script would use it ----

type Json = Record<string, unknown>;

export class Api {
  readonly base: string;
  /** The session cookie, once `login` has signed in. */
  private cookie: string | null = null;

  constructor(base: string) {
    this.base = base;
  }

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    // Every mutation sends the JSON content type, a bodiless one too (the server's CSRF guard)
    if (method !== 'GET') headers['content-type'] = 'application/json';
    if (this.cookie) headers.cookie = this.cookie;
    const response = await fetch(this.base + path, {
      method,
      headers,
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${text}`);
    return (text ? JSON.parse(text) : null) as T;
  }

  get = <T>(path: string) => this.call<T>('GET', path);
  post = <T>(path: string, body?: unknown) => this.call<T>('POST', path, body);
  patch = <T>(path: string, body?: unknown) => this.call<T>('PATCH', path, body);
  delete = <T>(path: string, body?: unknown) => this.call<T>('DELETE', path, body);

  async login(passcode: string): Promise<void> {
    const response = await fetch(this.base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    if (!response.ok) throw new Error(`login → ${response.status}`);
    this.cookie = response.headers.get('set-cookie')?.split(';')[0] ?? null;
  }

  boards = () => this.get<Board[]>('/api/boards');
  sectors = () => this.get<Sector[]>('/api/sectors');
  settings = () => this.get<Settings>('/api/settings');
  notifications = () => this.get<Notification[]>('/api/notifications');
  alarms = () => this.get<Alarm[]>('/api/alarms');
  tasks = (scope: 'board' | 'all' = 'all') => this.get<Task[]>(`/api/tasks?scope=${scope}`);
  task = (id: string) => this.get<Task>(`/api/tasks/${id}`);

  async board(name: string): Promise<Board> {
    const board = (await this.boards()).find((b) => b.name === name);
    if (!board) throw new Error(`No board named ${name}`);
    return board;
  }

  async taskNamed(title: string): Promise<Task> {
    const task = (await this.tasks()).find((t) => t.title === title);
    if (!task) throw new Error(`No task titled ${title}`);
    return task;
  }

  async createBoard(name: string, over: Json = {}): Promise<Board> {
    const position = Math.max(-1, ...(await this.boards()).map((b) => b.position)) + 1;
    return this.post<Board>('/api/boards', { name, position, ...over });
  }

  createTask(boardId: string, title: string, over: Json & { repeat?: RepeatRule } = {}): Promise<Task> {
    return this.post<Task>('/api/tasks', { boardId, title, ...over });
  }

  hold = (id: string, untilMs: number) => this.post<Task>(`/api/tasks/${id}/hold`, { until: iso(untilMs) });
  alarmAt = (taskId: string, atMs: number) => this.post<Alarm>(`/api/tasks/${taskId}/alarms`, { kind: 'at', at: iso(atMs) });

  /** Wait until each of these tasks has a notification (a page opened after that has them from the start). */
  async notified(taskIds: string[]): Promise<void> {
    await expect
      .poll(async () => {
        const have = new Set((await this.notifications()).map((n) => n.taskId));
        return taskIds.filter((id) => !have.has(id));
      })
      .toEqual([]);
  }

  /**
   * The demo set, laid out as it was designed: three main boards and four on
   * standby (the empty first-run boards go). It returns once the scheduler has
   * notified the tasks the demo loads overdue, so no notification turns up
   * later in the test.
   */
  async loadDemo(): Promise<void> {
    await this.post('/api/demo');
    for (const board of await this.boards()) {
      if (board.name === 'Tasks' || board.name === 'Someday') await this.delete(`/api/boards/${board.id}`);
    }
    const overdue = (await this.tasks('board')).filter((t) => t.eta && Date.parse(t.eta) < Date.now() && !t.landedAt);
    await this.notified(overdue.map((t) => t.id));
  }
}

export const iso = (ms: number) => new Date(ms).toISOString();

// ---- The server ----

export interface Server {
  url: string;
  api: Api;
  stop(): Promise<void>;
}

function serverEnv(extra: Record<string, string>, port: number, dataDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of SERVER_ENV) delete env[key];
  return { ...env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, TZ: ZONE, ...extra };
}

/** Start the built server with a fresh DATA_DIR; `env` adds settings such as SLIPSTREAM_PASSCODE. */
export async function startServer(env: Record<string, string> = {}): Promise<Server> {
  if (!existsSync(MAIN) || !existsSync(INDEX)) throw new Error('The e2e suite runs the built app: run `npm run build` first');
  const dataDir = await mkdtemp(join(tmpdir(), 'slipstream-e2e-'));

  // A port can be taken between the probe and the bind: then the server exits, and another port is tried
  for (let attempt = 1; ; attempt++) {
    const port = await freePort();
    const child = spawn(process.execPath, [MAIN], {
      cwd: ROOT,
      env: serverEnv(env, port, dataDir),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const keep = (chunk: Buffer) => (log = (log + chunk.toString()).slice(-4000));
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const running = () => child.exitCode === null && child.signalCode === null;

    const url = `http://127.0.0.1:${port}`;
    const api = new Api(url);
    const deadline = Date.now() + STARTUP_MS;
    let ready = false;
    while (running() && Date.now() < deadline) {
      ready = await fetch(`${url}/api/auth/status`).then((r) => r.ok, () => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    if (!ready) {
      if (running()) child.kill('SIGKILL');
      await exited;
      if (attempt < 3 && /EADDRINUSE/.test(log)) continue;
      await rm(dataDir, { recursive: true, force: true });
      throw new Error(`The server didn't start on port ${port}:\n${log}`);
    }

    async function stop(): Promise<void> {
      if (running()) {
        child.kill('SIGTERM');
        const kill = setTimeout(() => child.kill('SIGKILL'), STOP_MS);
        await exited;
        clearTimeout(kill);
      }
      await rm(dataDir, { recursive: true, force: true });
    }

    return { url, api, stop };
  }
}

// ---- Fixtures ----

interface TestFixtures {
  /** The worker's server, reset to the first-run data for this test. */
  api: Api;
  /** A server of the test's own, stopped when the test ends. */
  freshServer: (env?: Record<string, string>) => Promise<Server>;
  /** Uncaught errors in the page fail the test. */
  pageErrors: string[];
}

interface WorkerFixtures {
  /** The worker's server, and the backup of its first-run data that each test starts from. */
  server: Server & { baseline: string };
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  server: [
    async ({}, use) => {
      const server = await startServer();
      const { name } = await server.api.post<{ name: string }>('/api/backups');
      await use({ ...server, baseline: name });
      await server.stop();
    },
    { scope: 'worker' },
  ],

  baseURL: async ({ server }, use) => use(server.url),

  api: async ({ server }, use) => {
    // Whatever the test before did, this one starts from the first-run data
    await server.api.post('/api/backups/restore', { name: server.baseline });
    await use(server.api);
  },

  freshServer: async ({}, use) => {
    const started: Server[] = [];
    await use(async (env) => {
      const server = await startServer(env);
      started.push(server);
      return server;
    });
    await Promise.all(started.map((s) => s.stop()));
  },

  pageErrors: [
    async ({ context }, use) => {
      const errors: string[] = [];
      context.on('weberror', (e) => errors.push(String(e.error())));
      await use(errors);
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

// ---- Page helpers ----

/** Open the board and wait until it shows (the first board header is on screen). */
export async function openBoard(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('.board').first()).toBeVisible();
}

/** A task's strip in a board's active list. */
export const strip = (page: Page, title: string) =>
  page.locator('.task-list[data-list="active"] .task[data-id]').filter({ has: page.locator('.t-title', { hasText: new RegExp(`^${escapeRe(title)}$`) }) });

/** A board (main or open standby) by its name. */
export const boardEl = (page: Page, name: string) =>
  page.locator('section.board').filter({ has: page.locator('.bh-name', { hasText: new RegExp(`^${escapeRe(name)}$`) }) });

/** A tucked standby header by its board's name. */
export const tucked = (page: Page, name: string) =>
  page.locator('.sb-tucked').filter({ has: page.locator('.bh-name', { hasText: new RegExp(`^${escapeRe(name)}$`) }) });

/** The titles a board shows in its active list, top first (the drag placeholder left out). */
export const titlesOn = (page: Page, name: string) =>
  boardEl(page, name).locator('.task-list[data-list="active"] > li:not(.task-ph) .t-title').allTextContents();

/**
 * Wait until nothing on the page is still moving: no CSS transition or
 * finite animation running (the attention pulses repeat forever and don't count).
 */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity)
  );
}

/** The snackbar on screen. */
export const snackbar = (page: Page) => page.locator('.snackbar.is-on');

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
