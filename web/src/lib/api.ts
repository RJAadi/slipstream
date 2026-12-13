/**
 * API client with typed wrappers for existing routes (Ruling R3)
 */

import type {
  Bootstrap,
  Board,
  Sector,
  FieldDef,
  Task,
  Template,
  Settings,
} from '@slipstream/shared';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public current?: number
  ) {
    super(`API Error ${status}: ${code}`);
  }
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);

  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'unknown' }));
    throw new ApiError(
      response.status,
      body.error || 'unknown',
      body.current
    );
  }

  return response.json();
}

export const api = {
  bootstrap: {
    get: (): Promise<Bootstrap> => fetchJson('/api/bootstrap'),
  },

  boards: {
    list: (): Promise<Board[]> => fetchJson('/api/boards'),
    get: (id: string): Promise<Board> => fetchJson(`/api/boards/${id}`),
    create: (data: unknown): Promise<Board> =>
      fetchJson('/api/boards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    patch: (id: string, patch: unknown): Promise<Board> =>
      fetchJson(`/api/boards/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
    delete: (id: string, moveTasksTo?: string): Promise<{ ok: boolean }> =>
      fetchJson(`/api/boards/${id}${moveTasksTo ? `?moveTasksTo=${moveTasksTo}` : ''}`, {
        method: 'DELETE',
      }),
    reorder: (ids: string[]): Promise<{ ok: boolean }> =>
      fetchJson('/api/boards/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      }),
  },

  sectors: {
    list: (): Promise<Sector[]> => fetchJson('/api/sectors'),
    get: (id: string): Promise<Sector> => fetchJson(`/api/sectors/${id}`),
    create: (data: unknown): Promise<Sector> =>
      fetchJson('/api/sectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    patch: (id: string, patch: unknown): Promise<Sector> =>
      fetchJson(`/api/sectors/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
    delete: (id: string): Promise<{ ok: boolean }> =>
      fetchJson(`/api/sectors/${id}`, { method: 'DELETE' }),
    reorder: (ids: string[]): Promise<{ ok: boolean }> =>
      fetchJson('/api/sectors/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      }),
  },

  fields: {
    list: (): Promise<FieldDef[]> => fetchJson('/api/fields'),
    get: (id: string): Promise<FieldDef> => fetchJson(`/api/fields/${id}`),
    create: (data: unknown): Promise<FieldDef> =>
      fetchJson('/api/fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    patch: (id: string, patch: unknown): Promise<FieldDef> =>
      fetchJson(`/api/fields/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
    delete: (id: string): Promise<{ ok: boolean }> =>
      fetchJson(`/api/fields/${id}`, { method: 'DELETE' }),
    reorder: (ids: string[]): Promise<{ ok: boolean }> =>
      fetchJson('/api/fields/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      }),
  },

  tasks: {
    // Only GET and PATCH for optimistic updates (Ruling R3)
    get: (id: string): Promise<Task> => fetchJson(`/api/tasks/${id}`),
    patch: (id: string, patch: unknown): Promise<Task> =>
      fetchJson(`/api/tasks/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
  },

  templates: {
    list: (): Promise<Template[]> => fetchJson('/api/templates'),
    get: (id: string): Promise<Template> => fetchJson(`/api/templates/${id}`),
    create: (data: unknown): Promise<Template> =>
      fetchJson('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    patch: (id: string, patch: unknown): Promise<Template> =>
      fetchJson(`/api/templates/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
    delete: (id: string): Promise<{ ok: boolean }> =>
      fetchJson(`/api/templates/${id}`, { method: 'DELETE' }),
    reorder: (ids: string[]): Promise<{ ok: boolean }> =>
      fetchJson('/api/templates/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      }),
  },

  settings: {
    get: (): Promise<Settings> => fetchJson('/api/settings'),
    patch: (patch: unknown): Promise<Settings> =>
      fetchJson('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
  },

  demo: {
    load: (): Promise<{ ok: boolean }> =>
      fetchJson('/api/demo', { method: 'POST' }),
  },
};
