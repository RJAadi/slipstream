/**
 * API client with typed wrappers for the server routes (Ruling R3).
 *
 * Every mutation sends `Content-Type: application/json` and a JSON body, `{}`
 * when the route takes none: the server refuses anything else.
 *
 * A 401 `unauthorized` is the session check refusing: the session ended (sign
 * out everywhere, a passcode change, a restore, expiry). Every call that gets
 * one tells the signed-out handler (`onSignedOut`), which takes the app to
 * Login, and still rejects. Other 401 codes (a wrong passcode) are answers.
 */

import type {
  About,
  Alarm,
  BackupEntry,
  Bootstrap,
  Channel,
  CleanupCounts,
  Board,
  Sector,
  FieldDef,
  Task,
  TaskDraft,
  Template,
  Settings,
  Notification,
} from '@slipstream/shared';

/**
 * A new alarm for a task. (The shared `AlarmDraft` drops the per-kind fields,
 * because `Omit` over a union keeps only the common keys.)
 */
export type AlarmInput =
  | { kind: 'before_eta'; offsetMs: number; repeatEveryMs?: number | null }
  | { kind: 'at'; at: string; repeatEveryMs?: number | null };

/** One thing a 400 `invalid` found wrong: where in the body, and the server's words. */
export interface ApiIssue {
  path: (string | number)[];
  message: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    /** The stable code in the error body, such as `version_conflict` or `hold_in_past`. */
    public code: string,
    public current?: number,
    /** The server's explanation, when it sends one. */
    public detail?: string,
    /** With `invalid`: what was wrong, and where. */
    public issues: ApiIssue[] = [],
    /** With `rate_limited`: how long until a try is checked again. */
    public retryAfterMs?: number
  ) {
    super(`API Error ${status}: ${code}`);
  }
}

/** The session check's code: the session is over and the app has to sign in again. */
export const UNAUTHORIZED = 'unauthorized';

let signedOutHandler: (() => void) | null = null;

/** Who hears of a 401 `unauthorized` (the app, which shows Login); null to stop. */
export function onSignedOut(handler: (() => void) | null): void {
  signedOutHandler = handler;
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);

  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'unknown' }));
    const issues = Array.isArray(body.issues) ? body.issues : [];
    const code = body.error || 'unknown';
    if (response.status === 401 && code === UNAUTHORIZED) signedOutHandler?.();
    const wait = typeof body.retryAfterMs === 'number' ? body.retryAfterMs : undefined;
    throw new ApiError(response.status, code, body.current, body.message, issues, wait);
  }

  return response.json();
}

function send<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, body: unknown = {}): Promise<T> {
  return fetchJson<T>(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** The ntfy channel as the API shows it: the token is never sent back, only whether there is one. */
export type NtfyChannel = Omit<Channel, 'config'> & { config: Channel['config'] & { hasToken: boolean } };

/** What PUT /api/channels/ntfy takes: a token left out (or "••••") keeps the stored one, null or "" clears it. */
export interface NtfyPut {
  enabled: boolean;
  version?: number;
  config: { server: string; topic: string; token?: string | null; priorityMap: [number, number, number, number] };
}

/** How a restore went: the safety backup taken first, and whether this tab has to sign in again. */
export interface RestoreResult {
  ok: boolean;
  safetyBackup: string;
  reauth: boolean;
}

const enc = encodeURIComponent;

export const api = {
  bootstrap: {
    get: (): Promise<Bootstrap> => fetchJson('/api/bootstrap'),
  },

  boards: {
    list: (): Promise<Board[]> => fetchJson('/api/boards'),
    get: (id: string): Promise<Board> => fetchJson(`/api/boards/${enc(id)}`),
    create: (data: unknown): Promise<Board> => send('POST', '/api/boards', data),
    patch: (id: string, patch: unknown): Promise<Board> => send('PATCH', `/api/boards/${enc(id)}`, patch),
    delete: (id: string, moveTasksTo?: string): Promise<{ ok: boolean }> =>
      send('DELETE', `/api/boards/${enc(id)}${moveTasksTo ? `?moveTasksTo=${enc(moveTasksTo)}` : ''}`),
    /** The rows whose place changed come back, with their new versions. */
    reorder: (ids: string[]): Promise<{ ok: boolean; moved: Board[] }> => send('POST', '/api/boards/reorder', { ids }),
    /** Manual, with these tasks ranked in this order (the rest after): the board and the tasks whose rank changed. */
    manualOrder: (id: string, ids: string[]): Promise<{ board: Board; tasks: Task[] }> =>
      send('POST', `/api/boards/${enc(id)}/manual-order`, { ids }),
  },

  sectors: {
    list: (): Promise<Sector[]> => fetchJson('/api/sectors'),
    get: (id: string): Promise<Sector> => fetchJson(`/api/sectors/${enc(id)}`),
    create: (data: unknown): Promise<Sector> => send('POST', '/api/sectors', data),
    patch: (id: string, patch: unknown): Promise<Sector> => send('PATCH', `/api/sectors/${enc(id)}`, patch),
    delete: (id: string): Promise<{ ok: boolean }> => send('DELETE', `/api/sectors/${enc(id)}`),
    /** The rows whose place changed come back, with their new versions. */
    reorder: (ids: string[]): Promise<{ ok: boolean; moved: Sector[] }> => send('POST', '/api/sectors/reorder', { ids }),
  },

  fields: {
    list: (): Promise<FieldDef[]> => fetchJson('/api/fields'),
    get: (id: string): Promise<FieldDef> => fetchJson(`/api/fields/${enc(id)}`),
    create: (data: unknown): Promise<FieldDef> => send('POST', '/api/fields', data),
    patch: (id: string, patch: unknown): Promise<FieldDef> => send('PATCH', `/api/fields/${enc(id)}`, patch),
    delete: (id: string): Promise<{ ok: boolean }> => send('DELETE', `/api/fields/${enc(id)}`),
    /** The rows whose place changed come back, with their new versions. */
    reorder: (ids: string[]): Promise<{ ok: boolean; moved: FieldDef[] }> => send('POST', '/api/fields/reorder', { ids }),
  },

  tasks: {
    list: (params?: { scope?: 'board' | 'archive' | 'trash' | 'all'; q?: string; boardId?: string }): Promise<Task[]> => {
      const query = new URLSearchParams();
      if (params?.scope) query.set('scope', params.scope);
      if (params?.q) query.set('q', params.q);
      if (params?.boardId) query.set('boardId', params.boardId);
      const qs = query.toString();
      return fetchJson(`/api/tasks${qs ? `?${qs}` : ''}`);
    },
    get: (id: string): Promise<Task> => fetchJson(`/api/tasks/${enc(id)}`),
    create: (draft: TaskDraft): Promise<Task> => send('POST', '/api/tasks', draft),
    patch: (id: string, patch: unknown): Promise<Task> => send('PATCH', `/api/tasks/${enc(id)}`, patch),
    land: (id: string): Promise<{ task: Task; next: Task | null }> => send('POST', `/api/tasks/${enc(id)}/land`),
    unland: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/unland`),
    start: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/start`),
    hold: (id: string, until: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/hold`, { until }),
    unhold: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/unhold`),
    move: (id: string, to: { boardId: string; beforeId?: string; afterId?: string }): Promise<Task> =>
      send('POST', `/api/tasks/${enc(id)}/move`, to),
    pin: (id: string, pinned: boolean): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/pin`, { pinned }),
    ack: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/ack`),
    duplicate: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/duplicate`),
    trash: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/trash`),
    restore: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/restore`),
    /** Delete forever: only a task in the trash (else 400 `not_trashed`). */
    destroy: (id: string): Promise<{ ok: boolean }> => send('DELETE', `/api/tasks/${enc(id)}`),
    timerStart: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/timer-start`),
    timerStop: (id: string): Promise<Task> => send('POST', `/api/tasks/${enc(id)}/timer-stop`),
    addAlarm: (id: string, draft: AlarmInput): Promise<Alarm> => send('POST', `/api/tasks/${enc(id)}/alarms`, draft),
  },

  alarms: {
    patch: (id: string, patch: unknown): Promise<Alarm> => send('PATCH', `/api/alarms/${enc(id)}`, patch),
    delete: (id: string): Promise<{ ok: boolean }> => send('DELETE', `/api/alarms/${enc(id)}`),
  },

  templates: {
    list: (): Promise<Template[]> => fetchJson('/api/templates'),
    get: (id: string): Promise<Template> => fetchJson(`/api/templates/${enc(id)}`),
    create: (data: unknown): Promise<Template> => send('POST', '/api/templates', data),
    patch: (id: string, patch: unknown): Promise<Template> => send('PATCH', `/api/templates/${enc(id)}`, patch),
    delete: (id: string): Promise<{ ok: boolean }> => send('DELETE', `/api/templates/${enc(id)}`),
    /** The rows whose place changed come back, with their new versions. */
    reorder: (ids: string[]): Promise<{ ok: boolean; moved: Template[] }> => send('POST', '/api/templates/reorder', { ids }),
  },

  notifications: {
    /** Newest first, at most `limit` (the server's default is 50). */
    list: (limit = 50): Promise<Notification[]> => fetchJson(`/api/notifications?limit=${limit}`),
    /** Acknowledges it, and its task as the task's own ack would; one already acknowledged comes back as it is. */
    ack: (id: string): Promise<Notification> => send('POST', `/api/notifications/${enc(id)}/ack`),
    /** Every open notification and its task, in one go. */
    ackAll: (): Promise<{ acknowledged: number }> => send('POST', '/api/notifications/ack-all'),
  },

  settings: {
    get: (): Promise<Settings> => fetchJson('/api/settings'),
    patch: (patch: unknown): Promise<Settings> => send('PATCH', '/api/settings', patch),
  },

  demo: {
    load: (): Promise<{ ok: boolean }> => send('POST', '/api/demo'),
  },

  auth: {
    /** Never refused: whether a passcode is set, and whether this browser is signed in. */
    status: (): Promise<{ required: boolean; authenticated: boolean }> => fetchJson('/api/auth/status'),
    /** 401 `invalid_passcode` when wrong; 429 `rate_limited` (with retryAfterMs) after too many. */
    login: (passcode: string): Promise<{ ok: boolean }> => send('POST', '/api/auth/login', { passcode }),
  },

  security: {
    /**
     * Set (`current` left out when there is none), change, or remove (`next: null`) the passcode.
     * 401 `current_required` or `invalid_current` when the current one is missing or wrong.
     */
    passcode: (body: { current?: string; next: string | null }): Promise<{ ok: boolean }> =>
      send('POST', '/api/security/passcode', body),
    /** Ends every session, this one too. */
    signOutAll: (): Promise<{ ok: boolean }> => send('POST', '/api/security/signout-all'),
  },

  backups: {
    /** Newest first. */
    list: (): Promise<BackupEntry[]> => fetchJson('/api/backups'),
    /** Back up now (with secrets when Settings says so). */
    create: (): Promise<BackupEntry> => send('POST', '/api/backups'),
    remove: (name: string): Promise<{ ok: boolean }> => send('DELETE', `/api/backups/${enc(name)}`),
    /** Where the browser downloads it from. */
    downloadUrl: (name: string): string => `/api/backups/${enc(name)}`,
    /** Restore one in the list (replaces all data; a safety backup is taken first). */
    restore: (by: { name: string }): Promise<RestoreResult> => send('POST', '/api/backups/restore', by),
    /** Restore an uploaded file, sent as it is (it must be a backup's JSON). */
    restoreFile: (text: string): Promise<RestoreResult> => send('POST', '/api/backups/restore', text),
  },

  cleanup: {
    /** `dryRun`: only count what the rules would move and delete. */
    run: (dryRun: boolean): Promise<CleanupCounts> => send('POST', '/api/cleanup', { dryRun }),
  },

  channels: {
    ntfy: {
      get: (): Promise<NtfyChannel> => fetchJson('/api/channels/ntfy'),
      put: (body: NtfyPut): Promise<NtfyChannel> => send('PUT', '/api/channels/ntfy', body),
      /** Sends a test through the saved config; ntfy's own refusal comes back as `{ ok: false, error }`. */
      test: (): Promise<{ ok: true } | { ok: false; error: string }> => send('POST', '/api/channels/ntfy/test'),
    },
  },

  about: {
    get: (): Promise<About> => fetchJson('/api/about'),
  },
};
