import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppState } from '../src/lib/state.svelte.ts';
// Mock the API module
vi.mock('../src/lib/api.ts', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        api: {
            tasks: {
                get: vi.fn(),
                patch: vi.fn(),
            },
        },
    };
});
import { api } from '../src/lib/api.ts';
describe('state.test.ts', () => {
    let state;
    let mockBootstrap;
    beforeEach(() => {
        mockBootstrap = {
            serverTime: new Date().toISOString(),
            version: '0.1.0',
            boards: [],
            sectors: [],
            fields: [],
            tasks: [],
            alarms: [],
            templates: [],
            channels: [],
            settings: {},
            notifications: [],
            auth: { required: false, exposedWithoutPasscode: false },
        };
        state = new AppState(mockBootstrap);
        vi.clearAllMocks();
    });
    it('apply upsert/delete/reset', () => {
        // Upsert a task
        const task = {
            id: 'task1',
            boardId: 'board1',
            title: 'Test',
            sectorId: null,
            link: null,
            notes: null,
            eta: null,
            etaMode: 'eta',
            timerDurationMs: null,
            dueSoonWindowMs: null,
            notifyAtEta: null,
            priority: 1,
            status: 'todo',
            pinned: false,
            holdUntil: null,
            manualRank: 'a0',
            ackLevel: 0,
            ackAt: null,
            landedAt: null,
            archivedAt: null,
            trashedAt: null,
            values: {},
            checklist: [],
            repeat: null,
            repeatParentId: null,
            timeTracked: { runningSince: null, accumulatedMs: 0 },
            owner: 'test',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            version: 1,
        };
        const upsertEvent = {
            type: 'upsert',
            entity: 'task',
            data: task,
        };
        state.apply(upsertEvent);
        expect(state.tasksById.get('task1')).toEqual(task);
        // Delete the task
        const deleteEvent = {
            type: 'delete',
            entity: 'task',
            id: 'task1',
        };
        state.apply(deleteEvent);
        expect(state.tasksById.has('task1')).toBe(false);
        // Reset
        state.tasksById.set('task2', { ...task, id: 'task2' });
        const resetEvent = { type: 'reset' };
        state.apply(resetEvent);
        expect(state.needsBootstrap).toBe(true);
    });
    it('optimistic 409 refetches and reverts', async () => {
        const task = {
            id: 'task1',
            boardId: 'board1',
            title: 'Original',
            sectorId: null,
            link: null,
            notes: null,
            eta: null,
            etaMode: 'eta',
            timerDurationMs: null,
            dueSoonWindowMs: null,
            notifyAtEta: null,
            priority: 1,
            status: 'todo',
            pinned: false,
            holdUntil: null,
            manualRank: 'a0',
            ackLevel: 0,
            ackAt: null,
            landedAt: null,
            archivedAt: null,
            trashedAt: null,
            values: {},
            checklist: [],
            repeat: null,
            repeatParentId: null,
            timeTracked: { runningSince: null, accumulatedMs: 0 },
            owner: 'test',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            version: 1,
        };
        state.tasks.push(task);
        // Mock API to return 409
        const updatedTask = { ...task, title: 'Server Version', version: 2 };
        const mockError = { status: 409, code: 'version_conflict', current: 2 };
        Object.setPrototypeOf(mockError, Error.prototype);
        mockError.name = 'ApiError';
        vi.mocked(api.tasks.patch).mockRejectedValueOnce(mockError);
        vi.mocked(api.tasks.get).mockResolvedValueOnce(updatedTask);
        // Try optimistic update
        await state.optimistic('task1', (t) => {
            t.title = 'Optimistic Update';
        }, () => api.tasks.patch('task1', { title: 'Optimistic Update', version: 1 }));
        // The optimistic change should be reverted and replaced with server version
        expect(state.tasksById.get('task1')?.title).toBe('Server Version');
        expect(state.snackbarMessage).toBe('Updated elsewhere — refreshed');
    });
});
