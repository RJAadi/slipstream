/**
 * Global application state store
 */
import { partitionBoard, sortActive, rawAttention } from '@slipstream/shared';
import { api } from './api.ts';
export class AppState {
    // Bootstrap data
    serverTime = $state('');
    version = $state('');
    clockOffset = $state(0); // server time - client time
    // Collections
    boards = $state([]);
    sectors = $state([]);
    fields = $state([]);
    tasks = $state([]);
    alarms = $state([]);
    templates = $state([]);
    channels = $state([]);
    notifications = $state([]);
    settings = $state({});
    // Maps for fast lookup
    tasksById = $derived(new Map(this.tasks.map((t) => [t.id, t])));
    alarmsById = $derived(new Map(this.alarms.map((a) => [a.id, a])));
    alarmsByTask = $derived(this.alarms.reduce((acc, a) => {
        if (!acc.has(a.taskId))
            acc.set(a.taskId, []);
        acc.get(a.taskId).push(a);
        return acc;
    }, new Map()));
    // UI state
    needsBootstrap = $state(false);
    snackbarMessage = $state(null);
    constructor(bootstrap) {
        this.loadBootstrap(bootstrap);
    }
    loadBootstrap(data) {
        this.serverTime = data.serverTime;
        this.version = data.version;
        this.clockOffset = Date.parse(data.serverTime) - Date.now();
        this.boards = data.boards;
        this.sectors = data.sectors;
        this.fields = data.fields;
        this.tasks = data.tasks;
        this.alarms = data.alarms;
        this.templates = data.templates;
        this.channels = data.channels;
        this.notifications = data.notifications;
        this.settings = data.settings;
        this.needsBootstrap = false;
    }
    /**
     * Apply a server event to the state
     */
    apply(event) {
        if (event.type === 'reset') {
            this.needsBootstrap = true;
            return;
        }
        if (event.type === 'settings') {
            this.settings = event.data;
            return;
        }
        if (event.type === 'notification') {
            this.notifications = [...this.notifications, event.data];
            // Later tasks: show snackbar for non-quiet notifications
            return;
        }
        if (event.type === 'upsert') {
            const { entity, data } = event;
            const collection = this.getCollection(entity);
            const idx = collection.findIndex((item) => item.id === data.id);
            if (idx >= 0) {
                collection[idx] = data;
            }
            else {
                collection.push(data);
            }
            // Trigger reactivity
            this[entity === 'field' ? 'fields' : `${entity}s`] = collection;
            return;
        }
        if (event.type === 'delete') {
            const { entity, id } = event;
            const collection = this.getCollection(entity);
            const filtered = collection.filter((item) => item.id !== id);
            this[entity === 'field' ? 'fields' : `${entity}s`] = filtered;
            return;
        }
    }
    getCollection(entity) {
        switch (entity) {
            case 'board':
                return this.boards;
            case 'sector':
                return this.sectors;
            case 'field':
                return this.fields;
            case 'task':
                return this.tasks;
            case 'alarm':
                return this.alarms;
            case 'template':
                return this.templates;
            case 'channel':
                return this.channels;
            default:
                return [];
        }
    }
    /**
     * Optimistic update: apply locally, call API, revert on 409
     */
    async optimistic(id, patchFn, apiCall) {
        const task = this.tasksById.get(id);
        if (!task)
            return;
        // Clone and apply optimistic change
        const original = { ...task };
        patchFn(task);
        // Trigger reactivity
        const idx = this.tasks.findIndex((t) => t.id === id);
        if (idx >= 0) {
            this.tasks[idx] = task;
            this.tasks = [...this.tasks];
        }
        try {
            // Call API (SSE will update with authoritative result)
            await apiCall();
        }
        catch (error) {
            if (error?.status === 409 && error?.code === 'version_conflict') {
                // Version conflict: refetch and revert
                try {
                    const updated = await api.tasks.get(id);
                    const idx = this.tasks.findIndex((t) => t.id === id);
                    if (idx >= 0) {
                        this.tasks[idx] = updated;
                        this.tasks = [...this.tasks];
                    }
                    this.snackbarMessage = 'Updated elsewhere — refreshed';
                    setTimeout(() => (this.snackbarMessage = null), 3000);
                }
                catch {
                    // Refetch failed, just revert
                    const idx = this.tasks.findIndex((t) => t.id === id);
                    if (idx >= 0) {
                        this.tasks[idx] = original;
                        this.tasks = [...this.tasks];
                    }
                }
            }
            else {
                // Other error: revert
                const idx = this.tasks.findIndex((t) => t.id === id);
                if (idx >= 0) {
                    this.tasks[idx] = original;
                    this.tasks = [...this.tasks];
                }
                throw error;
            }
        }
    }
    /**
     * Board view: partition and sort tasks
     */
    boardView(boardId, now) {
        const boardTasks = this.tasks.filter((t) => t.boardId === boardId);
        const board = this.boards.find((b) => b.id === boardId);
        if (!board)
            return { holding: [], active: [], landed: [] };
        const partitioned = partitionBoard(boardTasks, now);
        // Build levelOf function
        const levelOf = (task) => {
            const taskAlarms = this.alarmsByTask.get(task.id) || [];
            const { dueSoonWindowMs, alarmLeadMs } = this.settings.attention;
            return rawAttention(task, taskAlarms, { now, dueSoonWindowMs, alarmLeadMs });
        };
        // Sort active tasks
        partitioned.active = sortActive(partitioned.active, board, {
            now,
            priorityLeadsMs: this.settings.attention.priorityLeadsMs,
            levelOf,
        });
        return partitioned;
    }
}
