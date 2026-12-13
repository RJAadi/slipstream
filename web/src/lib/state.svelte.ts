/**
 * Global application state store
 */

import type {
  Bootstrap,
  ServerEvent,
  Task,
  Alarm,
  Board,
  Sector,
  FieldDef,
  Template,
  Channel,
  Notification,
  Settings,
  Id,
  Level,
} from '@slipstream/shared';
import { partitionBoard, sortActive, rawAttention } from '@slipstream/shared';
import { api, ApiError } from './api.ts';

export class AppState {
  // Bootstrap data
  serverTime = $state<string>('');
  version = $state<string>('');
  clockOffset = $state<number>(0); // server time - client time

  // Collections
  boards = $state<Board[]>([]);
  sectors = $state<Sector[]>([]);
  fields = $state<FieldDef[]>([]);
  tasks = $state<Task[]>([]);
  alarms = $state<Alarm[]>([]);
  templates = $state<Template[]>([]);
  channels = $state<Channel[]>([]);
  notifications = $state<Notification[]>([]);
  settings = $state<Settings>({} as Settings);

  // Maps for fast lookup
  tasksById = $derived(new Map(this.tasks.map((t) => [t.id, t])));
  alarmsById = $derived(new Map(this.alarms.map((a) => [a.id, a])));
  alarmsByTask = $derived(
    this.alarms.reduce((acc, a) => {
      if (!acc.has(a.taskId)) acc.set(a.taskId, []);
      acc.get(a.taskId)!.push(a);
      return acc;
    }, new Map<Id, Alarm[]>())
  );

  // UI state
  needsBootstrap = $state(false);
  snackbarMessage = $state<string | null>(null);

  constructor(bootstrap: Bootstrap) {
    this.loadBootstrap(bootstrap);
  }

  private loadBootstrap(data: Bootstrap): void {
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
  apply(event: ServerEvent): void {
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
      const idx = collection.findIndex((item) => item.id === (data as any).id);

      if (idx >= 0) {
        collection[idx] = data as any;
      } else {
        collection.push(data as any);
      }

      // Trigger reactivity
      this[entity === 'field' ? 'fields' : (`${entity}s` as keyof this)] = collection as any;
      return;
    }

    if (event.type === 'delete') {
      const { entity, id } = event;
      const collection = this.getCollection(entity);
      const filtered = collection.filter((item: any) => item.id !== id);

      this[entity === 'field' ? 'fields' : (`${entity}s` as keyof this)] = filtered as any;
      return;
    }
  }

  private getCollection(entity: string): Array<Board | Sector | FieldDef | Task | Alarm | Template | Channel> {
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
  async optimistic(
    id: Id,
    patchFn: (task: Task) => void,
    apiCall: () => Promise<Task>
  ): Promise<void> {
    const task = this.tasksById.get(id);
    if (!task) return;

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
    } catch (error: any) {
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
        } catch {
          // Refetch failed, just revert
          const idx = this.tasks.findIndex((t) => t.id === id);
          if (idx >= 0) {
            this.tasks[idx] = original;
            this.tasks = [...this.tasks];
          }
        }
      } else {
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
  boardView(boardId: Id, now: number): {
    holding: Task[];
    active: Task[];
    landed: Task[];
  } {
    const boardTasks = this.tasks.filter((t) => t.boardId === boardId);
    const board = this.boards.find((b) => b.id === boardId);
    if (!board) return { holding: [], active: [], landed: [] };

    const partitioned = partitionBoard(boardTasks, now);

    // Build levelOf function
    const levelOf = (task: Task): Level => {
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
