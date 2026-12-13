/**
 * Task service: business operations for tasks
 */

import { ulid } from 'ulid';
import { generateKeyBetween } from 'fractional-indexing';
import type { DatabaseSync } from '../db/db.ts';
import type { Task, Alarm, Id, Board } from '../../../shared/src/types.ts';
import type { Clock } from '../scheduler/clock.ts';
import type { EventBus } from '../events.ts';
import * as tasksRepo from '../repo/tasks.ts';
import * as alarmsRepo from '../repo/alarms.ts';
import * as notificationsRepo from '../repo/notifications.ts';
import * as boardsRepo from '../repo/boards.ts';
import * as settingsRepo from '../repo/settings.ts';
import { nextOccurrence } from '../../../shared/src/repeat.ts';
import { rawAttention, alarmFireAt } from '../../../shared/src/attention.ts';

interface TaskServiceDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
  scheduler?: { poke(): void };
}

interface AlarmDraft {
  kind: 'before_eta' | 'at';
  offsetMs?: number | null;
  at?: string | null;
  repeatEveryMs?: number | null;
}

interface TaskCreateInput {
  boardId?: string;
  title: string;
  sectorId?: string | null;
  link?: string | null;
  notes?: string | null;
  eta?: string | null;
  etaMode?: 'eta' | 'timer';
  timerDurationMs?: number | null;
  dueSoonWindowMs?: number | null;
  notifyAtEta?: boolean | null;
  priority?: 0 | 1 | 2 | 3;
  status?: 'todo' | 'in_progress' | 'landed';
  pinned?: boolean;
  holdUntil?: string | null;
  manualRank?: string;
  ackLevel?: 0 | 1 | 2 | 3;
  ackAt?: string | null;
  landedAt?: string | null;
  archivedAt?: string | null;
  trashedAt?: string | null;
  values?: Record<string, unknown>;
  checklist?: Array<{ id: string; text: string; done: boolean }>;
  repeat?: {
    freq: 'day' | 'week' | 'month';
    interval: number;
    weekdays?: number[];
    monthDay?: number | 'last';
    anchor: 'eta' | 'landed';
    time?: string;
  } | null;
  repeatParentId?: string | null;
  timeTracked?: { runningSince: string | null; accumulatedMs: number };
  alarms?: AlarmDraft[];
}

interface TaskPatch {
  boardId?: string;
  title?: string;
  sectorId?: string | null;
  link?: string | null;
  notes?: string | null;
  eta?: string | null;
  etaMode?: 'eta' | 'timer';
  timerDurationMs?: number | null;
  dueSoonWindowMs?: number | null;
  notifyAtEta?: boolean | null;
  priority?: 0 | 1 | 2 | 3;
  status?: 'todo' | 'in_progress' | 'landed';
  pinned?: boolean;
  holdUntil?: string | null;
  manualRank?: string;
  ackLevel?: 0 | 1 | 2 | 3;
  ackAt?: string | null;
  landedAt?: string | null;
  archivedAt?: string | null;
  trashedAt?: string | null;
  values?: Record<string, unknown>;
  checklist?: Array<{ id: string; text: string; done: boolean }>;
  repeat?: {
    freq: 'day' | 'week' | 'month';
    interval: number;
    weekdays?: number[];
    monthDay?: number | 'last';
    anchor: 'eta' | 'landed';
    time?: string;
  } | null;
  repeatParentId?: string | null;
  timeTracked?: { runningSince: string | null; accumulatedMs: number };
  version?: number;
}

export function createTaskService(deps: TaskServiceDeps) {
  const { db, bus, clock, scheduler } = deps;

  function emitUpsert(task: Task): void {
    bus.emit({ type: 'upsert', entity: 'task', data: task });
    scheduler?.poke();
  }

  function emitDelete(id: Id): void {
    bus.emit({ type: 'delete', entity: 'task', id });
    scheduler?.poke();
  }

  function emitAlarmUpsert(alarm: Alarm): void {
    bus.emit({ type: 'upsert', entity: 'alarm', data: alarm });
    scheduler?.poke();
  }

  function emitAlarmDelete(id: Id): void {
    bus.emit({ type: 'delete', entity: 'alarm', id });
    scheduler?.poke();
  }

  function create(input: TaskCreateInput): Task {
    const now = new Date(clock.now()).toISOString();
    const settings = settingsRepo.get(db);

    // Determine board
    let boardId = input.boardId ?? settings.behaviour.defaultBoardId;
    if (!boardId) {
      const boards = boardsRepo.list(db);
      const mainBoard = boards.find((b) => b.placement === 'main');
      boardId = mainBoard!.id;
    }

    // Determine manualRank: after the board's last task
    let manualRank = input.manualRank;
    if (!manualRank) {
      const boardTasks = tasksRepo.list(db, { scope: 'board', boardId });
      const lastRank = boardTasks.length > 0 ? boardTasks[boardTasks.length - 1].manualRank : null;
      manualRank = generateKeyBetween(lastRank, null);
    }

    // Timer mode: set eta = now + timerDurationMs
    let eta = input.eta ?? null;
    if (input.etaMode === 'timer' && input.timerDurationMs) {
      eta = new Date(clock.now() + input.timerDurationMs).toISOString();
    }

    const draft: Partial<Task> = {
      ...input,
      boardId,
      eta,
      manualRank,
    };

    const task = tasksRepo.insert(db, draft, now);

    // Create alarms if provided
    if (input.alarms && input.alarms.length > 0) {
      for (const alarmDraft of input.alarms) {
        const alarm = alarmsRepo.insert(
          db,
          {
            taskId: task.id,
            kind: alarmDraft.kind,
            offsetMs: alarmDraft.offsetMs ?? null,
            at: alarmDraft.at ?? null,
            repeatEveryMs: alarmDraft.repeatEveryMs ?? null,
          },
          now
        );
        emitAlarmUpsert(alarm);
      }
    }

    emitUpsert(task);
    return task;
  }

  function patch(id: Id, p: TaskPatch): Task {
    const { version, ...rest } = p;
    const now = new Date(clock.now()).toISOString();
    const current = tasksRepo.get(db, id);

    // Check if eta is changing
    const etaChanging = rest.eta !== undefined && rest.eta !== current.eta;

    let updateData = { ...rest };

    // Reset ackLevel if eta changes
    if (etaChanging) {
      updateData.ackLevel = 0;

      // Re-arm future alarms
      const alarms = alarmsRepo.list(db).filter((a) => a.taskId === id);
      for (const alarm of alarms) {
        // Compute new fire time with the updated eta
        const updatedTask = { ...current, ...updateData };
        const newFireAt = alarmFireAt(alarm, updatedTask as Task);

        // If fire time is in the future, reset firedAt and acknowledgedAt
        if (newFireAt !== null && newFireAt > clock.now()) {
          const updated = alarmsRepo.update(
            db,
            alarm.id,
            {
              firedAt: null,
              acknowledgedAt: null,
            },
            alarm.version,
            now
          );
          emitAlarmUpsert(updated);
        }
      }
    }

    const task = tasksRepo.update(db, id, updateData, version ?? current.version, now);
    emitUpsert(task);
    return task;
  }

  function land(id: Id): { task: Task; next: Task | null } {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Stop time tracker if running
    let timeTracked = task.timeTracked;
    if (timeTracked.runningSince) {
      const elapsed = clock.now() - Date.parse(timeTracked.runningSince);
      timeTracked = {
        runningSince: null,
        accumulatedMs: timeTracked.accumulatedMs + elapsed,
      };
    }

    // Update task to landed
    const landed = tasksRepo.update(
      db,
      id,
      {
        status: 'landed',
        landedAt: now,
        timeTracked,
      },
      task.version,
      now
    );

    emitUpsert(landed);

    // Spawn next task if repeat is set
    let next: Task | null = null;
    if (task.repeat) {
      const settings = settingsRepo.get(db);
      const tz = settings.display.timeZone ?? process.env.TZ ?? 'UTC';

      const nextEta = nextOccurrence(task.repeat, {
        prevEta: task.eta ? Date.parse(task.eta) : null,
        landedAt: clock.now(),
        tz,
      });

      // Reset checklist
      const nextChecklist = task.checklist.map((item) => ({
        ...item,
        done: false,
      }));

      // Copy task fields
      const nextTask = tasksRepo.insert(
        db,
        {
          boardId: task.boardId,
          title: task.title,
          sectorId: task.sectorId,
          link: task.link,
          notes: task.notes,
          eta: nextEta,
          etaMode: task.etaMode,
          timerDurationMs: task.timerDurationMs,
          dueSoonWindowMs: task.dueSoonWindowMs,
          notifyAtEta: task.notifyAtEta,
          priority: task.priority,
          status: 'todo',
          pinned: task.pinned,
          manualRank: generateKeyBetween(task.manualRank, null),
          values: task.values,
          checklist: nextChecklist,
          repeat: task.repeat,
          repeatParentId: task.id,
          timeTracked: { runningSince: null, accumulatedMs: 0 },
        },
        now
      );

      // Copy alarms
      const alarms = alarmsRepo.list(db).filter((a) => a.taskId === task.id);
      for (const alarm of alarms) {
        const copiedAlarm = alarmsRepo.insert(
          db,
          {
            taskId: nextTask.id,
            kind: alarm.kind,
            offsetMs: alarm.offsetMs,
            at: alarm.at,
            firedAt: null,
            acknowledgedAt: null,
            repeatEveryMs: alarm.repeatEveryMs,
          },
          now
        );
        emitAlarmUpsert(copiedAlarm);
      }

      next = nextTask;
      emitUpsert(nextTask);
    }

    return { task: landed, next };
  }

  function unland(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Find spawned next task
    const spawnedNext = tasksRepo
      .list(db, { scope: 'all' })
      .find((t) => t.repeatParentId === id);

    // Delete spawned next if it's still version 1
    if (spawnedNext && spawnedNext.version === 1) {
      tasksRepo.remove(db, spawnedNext.id);
      emitDelete(spawnedNext.id);

      // Delete its alarms
      const alarms = alarmsRepo.list(db).filter((a) => a.taskId === spawnedNext.id);
      for (const alarm of alarms) {
        alarmsRepo.remove(db, alarm.id);
        emitAlarmDelete(alarm.id);
      }
    }

    // Revert task to todo
    const unlanded = tasksRepo.update(
      db,
      id,
      {
        status: 'todo',
        landedAt: null,
      },
      task.version,
      now
    );

    emitUpsert(unlanded);
    return unlanded;
  }

  function start(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    const updated = tasksRepo.update(
      db,
      id,
      {
        status: 'in_progress',
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  function hold(id: Id, until: string): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Validate until is in the future
    if (Date.parse(until) <= clock.now()) {
      const error = new Error('Hold until must be in the future') as any;
      error.statusCode = 400;
      error.code = 'hold_in_past';
      throw error;
    }

    const updated = tasksRepo.update(
      db,
      id,
      {
        holdUntil: until,
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  function unhold(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    const updated = tasksRepo.update(
      db,
      id,
      {
        holdUntil: null,
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  function move(
    id: Id,
    opts: { boardId: Id; beforeId?: Id; afterId?: Id }
  ): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Calculate new manualRank
    let beforeRank: string | null = null;
    let afterRank: string | null = null;

    if (opts.beforeId) {
      const beforeTask = tasksRepo.get(db, opts.beforeId);
      beforeRank = beforeTask.manualRank;
    }

    if (opts.afterId) {
      const afterTask = tasksRepo.get(db, opts.afterId);
      afterRank = afterTask.manualRank;
    }

    const newRank = generateKeyBetween(afterRank, beforeRank);

    const updated = tasksRepo.update(
      db,
      id,
      {
        boardId: opts.boardId,
        manualRank: newRank,
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  function pin(id: Id, pinned: boolean): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    const updated = tasksRepo.update(
      db,
      id,
      {
        pinned,
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  function ack(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);
    const settings = settingsRepo.get(db);

    // Get board for effective settings
    const board = boardsRepo.get(db, task.boardId);

    // Calculate current raw level
    const alarms = alarmsRepo.list(db).filter((a) => a.taskId === id);
    const currentLevel = rawAttention(task, alarms, {
      now: clock.now(),
      dueSoonWindowMs:
        task.dueSoonWindowMs ?? board.dueSoonWindowMs ?? settings.attention.dueSoonWindowMs,
      alarmLeadMs: settings.attention.alarmLeadMs,
    });

    // Set ackLevel to max(ackLevel, currentLevel)
    const newAckLevel = Math.max(task.ackLevel, currentLevel) as 0 | 1 | 2 | 3;

    const updated = tasksRepo.update(
      db,
      id,
      {
        ackLevel: newAckLevel,
        ackAt: now,
      },
      task.version,
      now
    );

    // Acknowledge notifications for this task
    const notifications = notificationsRepo.list(db).filter((n) => n.taskId === id);
    for (const notification of notifications) {
      if (!notification.acknowledgedAt) {
        notificationsRepo.update(
          db,
          notification.id,
          {
            acknowledgedAt: now,
          },
          notification.version,
          now
        );
        // Note: notification updates are not emitted via upsert in the event bus
        // The web tracks notification state through the notifications list endpoint
      }
    }

    // Acknowledge alarms for this task
    for (const alarm of alarms) {
      if (alarm.firedAt && !alarm.acknowledgedAt) {
        const updatedAlarm = alarmsRepo.update(
          db,
          alarm.id,
          {
            acknowledgedAt: now,
          },
          alarm.version,
          now
        );
        emitAlarmUpsert(updatedAlarm);
      }
    }

    emitUpsert(updated);
    return updated;
  }

  function duplicate(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Rank after the original
    const newRank = generateKeyBetween(task.manualRank, null);

    const duplicated = tasksRepo.insert(
      db,
      {
        boardId: task.boardId,
        title: `${task.title} (copy)`,
        sectorId: task.sectorId,
        link: task.link,
        notes: task.notes,
        eta: task.eta,
        etaMode: task.etaMode,
        timerDurationMs: task.timerDurationMs,
        dueSoonWindowMs: task.dueSoonWindowMs,
        notifyAtEta: task.notifyAtEta,
        priority: task.priority,
        status: task.status,
        pinned: task.pinned,
        holdUntil: task.holdUntil,
        manualRank: newRank,
        ackLevel: task.ackLevel,
        ackAt: task.ackAt,
        values: task.values,
        checklist: task.checklist.map((item) => ({
          ...item,
          id: ulid(),
        })),
        repeat: task.repeat,
        timeTracked: { runningSince: null, accumulatedMs: 0 },
      },
      now
    );

    // Copy alarms
    const alarms = alarmsRepo.list(db).filter((a) => a.taskId === id);
    for (const alarm of alarms) {
      const copiedAlarm = alarmsRepo.insert(
        db,
        {
          taskId: duplicated.id,
          kind: alarm.kind,
          offsetMs: alarm.offsetMs,
          at: alarm.at,
          firedAt: alarm.firedAt,
          acknowledgedAt: alarm.acknowledgedAt,
          repeatEveryMs: alarm.repeatEveryMs,
        },
        now
      );
      emitAlarmUpsert(copiedAlarm);
    }

    emitUpsert(duplicated);
    return duplicated;
  }

  function trash(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    const updated = tasksRepo.update(
      db,
      id,
      {
        trashedAt: now,
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  function restore(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);
    const settings = settingsRepo.get(db);

    let updateData: Partial<Task> = {};

    if (task.trashedAt) {
      // Restore from trash
      updateData.trashedAt = null;
    } else if (task.archivedAt) {
      // Restore from archive
      updateData.archivedAt = null;
      updateData.landedAt = null;
      updateData.status = 'todo';
    }

    // Check if board still exists
    try {
      boardsRepo.get(db, task.boardId);
    } catch {
      // Board doesn't exist, move to default board
      let boardId = settings.behaviour.defaultBoardId ?? null;
      if (!boardId) {
        const boards = boardsRepo.list(db);
        const mainBoard = boards.find((b) => b.placement === 'main');
        boardId = mainBoard!.id;
      }
      updateData.boardId = boardId;
    }

    const updated = tasksRepo.update(db, id, updateData, task.version, now);

    emitUpsert(updated);
    return updated;
  }

  function destroy(id: Id): void {
    const task = tasksRepo.get(db, id);

    // Only allow destroying trashed tasks
    if (!task.trashedAt) {
      const error = new Error('Task must be trashed before destroying') as any;
      error.statusCode = 400;
      error.code = 'not_trashed';
      throw error;
    }

    // Delete alarms
    const alarms = alarmsRepo.list(db).filter((a) => a.taskId === id);
    for (const alarm of alarms) {
      alarmsRepo.remove(db, alarm.id);
      emitAlarmDelete(alarm.id);
    }

    // Delete notifications
    const notifications = notificationsRepo.list(db).filter((n) => n.taskId === id);
    for (const notification of notifications) {
      notificationsRepo.remove(db, notification.id);
      // Note: notification deletes are not emitted via the event bus
      // The web tracks notification state through the notifications list endpoint
    }

    // Delete task
    tasksRepo.remove(db, id);
    emitDelete(id);
  }

  function timerStart(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Idempotent: if already running, do nothing
    if (task.timeTracked.runningSince) {
      return task;
    }

    const updated = tasksRepo.update(
      db,
      id,
      {
        timeTracked: {
          runningSince: now,
          accumulatedMs: task.timeTracked.accumulatedMs,
        },
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  function timerStop(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Idempotent: if not running, do nothing
    if (!task.timeTracked.runningSince) {
      return task;
    }

    const elapsed = clock.now() - Date.parse(task.timeTracked.runningSince);
    const updated = tasksRepo.update(
      db,
      id,
      {
        timeTracked: {
          runningSince: null,
          accumulatedMs: task.timeTracked.accumulatedMs + elapsed,
        },
      },
      task.version,
      now
    );

    emitUpsert(updated);
    return updated;
  }

  return {
    create,
    patch,
    land,
    unland,
    start,
    hold,
    unhold,
    move,
    pin,
    ack,
    duplicate,
    trash,
    restore,
    destroy,
    timerStart,
    timerStop,
  };
}
