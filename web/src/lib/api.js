/**
 * API client with typed wrappers for existing routes (Ruling R3)
 */
export class ApiError extends Error {
    status;
    code;
    current;
    constructor(status, code, current) {
        super(`API Error ${status}: ${code}`);
        this.status = status;
        this.code = code;
        this.current = current;
    }
}
async function fetchJson(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
        const body = await response.json().catch(() => ({ error: 'unknown' }));
        throw new ApiError(response.status, body.error || 'unknown', body.current);
    }
    return response.json();
}
export const api = {
    bootstrap: {
        get: () => fetchJson('/api/bootstrap'),
    },
    boards: {
        list: () => fetchJson('/api/boards'),
        get: (id) => fetchJson(`/api/boards/${id}`),
        create: (data) => fetchJson('/api/boards', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        }),
        patch: (id, patch) => fetchJson(`/api/boards/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        }),
        delete: (id, moveTasksTo) => fetchJson(`/api/boards/${id}${moveTasksTo ? `?moveTasksTo=${moveTasksTo}` : ''}`, {
            method: 'DELETE',
        }),
        reorder: (ids) => fetchJson('/api/boards/reorder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
        }),
    },
    sectors: {
        list: () => fetchJson('/api/sectors'),
        get: (id) => fetchJson(`/api/sectors/${id}`),
        create: (data) => fetchJson('/api/sectors', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        }),
        patch: (id, patch) => fetchJson(`/api/sectors/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        }),
        delete: (id) => fetchJson(`/api/sectors/${id}`, { method: 'DELETE' }),
        reorder: (ids) => fetchJson('/api/sectors/reorder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
        }),
    },
    fields: {
        list: () => fetchJson('/api/fields'),
        get: (id) => fetchJson(`/api/fields/${id}`),
        create: (data) => fetchJson('/api/fields', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        }),
        patch: (id, patch) => fetchJson(`/api/fields/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        }),
        delete: (id) => fetchJson(`/api/fields/${id}`, { method: 'DELETE' }),
        reorder: (ids) => fetchJson('/api/fields/reorder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
        }),
    },
    tasks: {
        // Only GET and PATCH for optimistic updates (Ruling R3)
        get: (id) => fetchJson(`/api/tasks/${id}`),
        patch: (id, patch) => fetchJson(`/api/tasks/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        }),
    },
    templates: {
        list: () => fetchJson('/api/templates'),
        get: (id) => fetchJson(`/api/templates/${id}`),
        create: (data) => fetchJson('/api/templates', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        }),
        patch: (id, patch) => fetchJson(`/api/templates/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        }),
        delete: (id) => fetchJson(`/api/templates/${id}`, { method: 'DELETE' }),
        reorder: (ids) => fetchJson('/api/templates/reorder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
        }),
    },
    settings: {
        get: () => fetchJson('/api/settings'),
        patch: (patch) => fetchJson('/api/settings', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        }),
    },
    demo: {
        load: () => fetchJson('/api/demo', { method: 'POST' }),
    },
};
