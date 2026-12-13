/**
 * API client with typed wrappers for the server routes (Ruling R3).
 *
 * Every mutation sends `Content-Type: application/json` and a JSON body, `{}`
 * when the route takes none: the server refuses anything else.
 */

import type {
  Alarm,
  Bootstrap,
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
    public issues: ApiIssue[] = []
  ) {
    super(`API Error ${status}: ${code}`);
  }
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);

  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'unknown' }));
    const issues = Array.isArray(body.issues) ? body.issues : [];
    throw new ApiError(response.status, body.error || 'unknown', body.current, body.message, issues);
  }

  return response.json();
}

function send<T>(method: 'POST' | 'PATCH' | 'DELETE', url: string, body: unknown = {}): Promise<T> {
  return fetchJson<T>(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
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
};
