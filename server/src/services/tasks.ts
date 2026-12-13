/**
 * Task service: business operations for tasks
 */

import { ulid } from 'ulid';
import { generateKeyBetween } from 'fractional-indexing';
import type { DatabaseSync } from '../db/db.ts';
import type { Task, Alarm, Id, Board, Notification } from '../../../shared/src/types.ts';
import { effectiveTimeZone, type Clock } from '../scheduler/clock.ts';
import type { EventBus } from '../events.ts';
import { tx } from '../db/db.ts';
import { NotFoundError } from '../repo/rows.ts';
import * as tasksRepo from '../repo/tasks.ts';
import * as alarmsRepo from '../repo/alarms.ts';
import * as notificationsRepo from '../repo/notifications.ts';
import * as boardsRepo from '../repo/boards.ts';
import * as settingsRepo from '../repo/settings.ts';
import * as sectorsRepo from '../repo/sectors.ts';
import * as fieldsRepo from '../repo/fields.ts';
import { nextOccurrence } from '../../../shared/src/repeat.ts';
import { TASK_TITLE_MAX } from '../../../shared/src/schemas.ts';
import { rawAttention, alarmFireAt } from '../../../shared/src/attention.ts';
import { filterTasks } from '../../../shared/src/search.ts';
import { assertUrlValues } from './fieldValues.ts';

interface TaskServiceDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
  scheduler?: { poke(): void };
  /** The server zone (TZ, else the host's) for when Settings has no time zone. */
  tz: string;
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

/** What acknowledging a task changed: the task, its fired alarms and its open notifications. */
export interface TaskAck {
  task: Task;
  alarms: Alarm[];
  notifications: Notification[];
}

/** Whether fractional-indexing accepts the rank; empty or malformed ranks fail. */
function isValidRank(rank: string): boolean {
  try {
    generateKeyBetween(rank, null);
    return true;
  } catch {
    return false;
  }
}

/** The highest valid rank among the tasks, or null; invalid ranks count as absent. */
function highestRank(tasks: Task[]): string | null {
  let highest: string | null = null;
  for (const { manualRank } of tasks) {
    if (isValidRank(manualRank) && (highest === null || manualRank > highest)) highest = manualRank;
  }
  return highest;
}

/** "<title> (copy)", cut to fit TASK_TITLE_MAX without splitting a character. */
function copyTitle(title: string): string {
  const suffix = ' (copy)';
  let base = title.slice(0, TASK_TITLE_MAX - suffix.length);
  if (/[\uD800-\uDBFF]$/.test(base)) base = base.slice(0, -1);
  return base + suffix;
}

export function createTaskService(deps: TaskServiceDeps) {
  const { db, bus, clock, scheduler } = deps;
  const serverZone = deps.tz;

  /**
   * Resolve and validate a board ID.
   * If explicitBoardId is provided, it must exist (throws NotFoundError).
   * Otherwise falls back to defaultBoardId (if valid) or first main board.
   */
  function resolveBoardId(explicitBoardId?: string): string {
    if (explicitBoardId) {
      // Explicit board must exist
      boardsRepo.get(db, explicitBoardId);
      return explicitBoardId;
    }

    // Try default board
    const settings = settingsRepo.get(db);
    const defaultBoardId = settings.behaviour.defaultBoardId;
    if (defaultBoardId) {
      try {
        boardsRepo.get(db, defaultBoardId);
        return defaultBoardId;
      } catch {
        // Default board doesn't exist, fall through
      }
    }

    // Fall back to first main board
    const boards = boardsRepo.list(db);
    const mainBoard = boards.find((b) => b.placement === 'main');
    if (!mainBoard) {
      throw new Error('No main board available');
    }
    return mainBoard.id;
  }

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

  /**
   * A rank just after `task`'s own, or after its board's highest rank when its
   * own is empty or malformed (a row from a backup may carry one).
   */
  function rankAfter(task: Task): string {
    const after = isValidRank(task.manualRank)
      ? task.manualRank
      : highestRank(tasksRepo.list(db, { scope: 'board', boardId: task.boardId }));
    return generateKeyBetween(after, null);
  }

  function create(input: TaskCreateInput): Task {
    const now = new Date(clock.now()).toISOString();
    assertUrlValues(db, input.values, ['values']);

    // Validate and resolve board
    const boardId = resolveBoardId(input.boardId);

    // Determine manualRank: after the board's last task in rank order
    let manualRank = input.manualRank;
    if (!manualRank) {
      const boardTasks = tasksRepo.list(db, { scope: 'board', boardId });
      manualRank = generateKeyBetween(highestRank(boardTasks), null);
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

    let task: Task;
    const alarms: Alarm[] = [];

    tx(db, () => {
      task = tasksRepo.insert(db, draft, now);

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
          alarms.push(alarm);
        }
      }
    });

    // Emit after successful transaction
    emitUpsert(task!);
    for (const alarm of alarms) {
      emitAlarmUpsert(alarm);
    }

    return task!;
  }

  /**
   * The scope's tasks (newest first), narrowed to those `q` finds as the web's
   * search does: title, notes, sector name, text values and option labels. The
   * archive and trash are bounded by cleanup, so this filters in memory.
   */
  function list(filter: tasksRepo.TaskFilter & { q?: string }): Task[] {
    const { q, ...where } = filter;
    const tasks = tasksRepo.list(db, where);
    if (!q?.trim()) return tasks;
    return filterTasks(tasks, q, { sectors: sectorsRepo.list(db), fields: fieldsRepo.list(db) });
  }

  function patch(id: Id, p: TaskPatch): Task {
    const { version, ...rest } = p;
    const now = new Date(clock.now()).toISOString();
    const current = tasksRepo.get(db, id);
    assertUrlValues(db, rest.values, ['values']);

    // Check if eta is changing
    const etaChanging = rest.eta !== undefined && rest.eta !== current.eta;

    let updateData = { ...rest };

    let task: Task;
    const updatedAlarms: Alarm[] = [];

    tx(db, () => {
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
            updatedAlarms.push(updated);
          }
        }
      }

      task = tasksRepo.update(db, id, updateData, version ?? current.version, now);
    });

    // Emit after successful transaction
    emitUpsert(task!);
    for (const alarm of updatedAlarms) {
      emitAlarmUpsert(alarm);
    }

    return task!;
  }

  /**
   * Lands the task and, when it repeats, makes the next occurrence. A task
   * that has already landed (a second tab, a retried request) is returned as
   * it is, with no second occurrence.
   */
  function land(id: Id): { task: Task; next: Task | null } {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);
    if (task.landedAt !== null) return { task, next: null };

    // Stop time tracker if running
    let timeTracked = task.timeTracked;
    if (timeTracked.runningSince) {
      const elapsed = clock.now() - Date.parse(timeTracked.runningSince);
      timeTracked = {
        runningSince: null,
        accumulatedMs: timeTracked.accumulatedMs + elapsed,
      };
    }

    let landed: Task;
    let next: Task | null = null;
    const nextAlarms: Alarm[] = [];

    tx(db, () => {
      // Update task to landed
      landed = tasksRepo.update(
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

      // Spawn next task if repeat is set
      if (task.repeat) {
        const settings = settingsRepo.get(db);
        const tz = effectiveTimeZone(settings, serverZone);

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
        next = tasksRepo.insert(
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
            manualRank: rankAfter(task),
            values: task.values,
            checklist: nextChecklist,
            repeat: task.repeat,
            repeatParentId: task.id,
            timeTracked: { runningSince: null, accumulatedMs: 0 },
          },
          now
        );

        // Copy alarms. A fixed-time alarm moves with the ETA, keeping its
        // distance from it; with no old ETA to measure from, it is left out.
        // An alarm whose time on the next occurrence has already passed comes
        // over gone off and acknowledged, so it doesn't go off at the landing
        // and the occurrence after this one has it again.
        const shiftMs = task.eta ? Date.parse(nextEta) - Date.parse(task.eta) : null;
        const alarms = alarmsRepo.list(db).filter((a) => a.taskId === task.id);
        for (const alarm of alarms) {
          let at = alarm.at;
          if (alarm.kind === 'at') {
            const moved = shiftMs !== null && alarm.at ? Date.parse(alarm.at) + shiftMs : NaN;
            if (Number.isNaN(moved)) continue;
            at = new Date(moved).toISOString();
          }
          const fireAt = alarmFireAt({ ...alarm, at }, next);
          const gone = fireAt !== null && fireAt <= clock.now() ? now : null;
          const copiedAlarm = alarmsRepo.insert(
            db,
            {
              taskId: next.id,
              kind: alarm.kind,
              offsetMs: alarm.offsetMs,
              at,
              firedAt: gone,
              acknowledgedAt: gone,
              repeatEveryMs: alarm.repeatEveryMs,
            },
            now
          );
          nextAlarms.push(copiedAlarm);
        }
      }
    });

    // Emit after successful transaction
    emitUpsert(landed!);
    if (next) {
      emitUpsert(next);
      for (const alarm of nextAlarms) {
        emitAlarmUpsert(alarm);
      }
    }

    return { task: landed!, next };
  }

  function unland(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Find spawned next task
    const spawnedNext = tasksRepo
      .list(db, { scope: 'all' })
      .find((t) => t.repeatParentId === id);

    let unlanded: Task;
    const deletedAlarmIds: Id[] = [];
    const deletedNotificationIds: Id[] = [];

    tx(db, () => {
      // Delete spawned next if it's still version 1
      if (spawnedNext && spawnedNext.version === 1) {
        // Its alarms and notifications first: removing the task would delete
        // the alarms and unlink the notifications before they were listed
        for (const alarm of alarmsRepo.list(db).filter((a) => a.taskId === spawnedNext.id)) {
          alarmsRepo.remove(db, alarm.id);
          deletedAlarmIds.push(alarm.id);
        }
        for (const notification of notificationsRepo.list(db).filter((n) => n.taskId === spawnedNext.id)) {
          notificationsRepo.remove(db, notification.id);
          deletedNotificationIds.push(notification.id);
        }

        tasksRepo.remove(db, spawnedNext.id);
      }

      // Revert task to todo
      unlanded = tasksRepo.update(
        db,
        id,
        {
          status: 'todo',
          landedAt: null,
        },
        task.version,
        now
      );
    });

    // Emit after successful transaction
    emitUpsert(unlanded!);
    if (spawnedNext && spawnedNext.version === 1) {
      emitDelete(spawnedNext.id);
      for (const alarmId of deletedAlarmIds) {
        emitAlarmDelete(alarmId);
      }
      for (const notificationId of deletedNotificationIds) {
        bus.emit({ type: 'delete', entity: 'notification', id: notificationId });
      }
    }

    return unlanded!;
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

    // Validate until is in the future (a time that doesn't parse isn't)
    if (!(Date.parse(until) > clock.now())) {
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

  /**
   * To a board, between `afterId` and `beforeId` (either may be absent). With
   * neither, it goes after the board's highest rank, as a new task does, so
   * moves without a place never share a rank.
   */
  function move(
    id: Id,
    opts: { boardId: Id; beforeId?: Id; afterId?: Id }
  ): Task {
    const now = new Date(clock.now()).toISOString();

    /** A neighbour's rank; it must be on the target board. */
    const rankOf = (neighbourId: Id, which: string): string => {
      const neighbour = tasksRepo.get(db, neighbourId);
      if (neighbour.boardId !== opts.boardId) {
        const error = new Error(`${which} task is on a different board`) as any;
        error.statusCode = 400;
        error.code = 'invalid_position';
        throw error;
      }
      return neighbour.manualRank;
    };

    const updated = tx(db, () => {
      const task = tasksRepo.get(db, id);
      // Validate board exists
      boardsRepo.get(db, opts.boardId);

      const beforeRank = opts.beforeId ? rankOf(opts.beforeId, 'Before') : null;
      const afterRank = opts.afterId
        ? rankOf(opts.afterId, 'After')
        : beforeRank === null
          ? highestRank(tasksRepo.list(db, { scope: 'board', boardId: opts.boardId }).filter((t) => t.id !== id))
          : null;

      let newRank: string;
      try {
        newRank = generateKeyBetween(afterRank, beforeRank);
      } catch {
        const err = new Error('Invalid position: cannot generate rank between neighbours') as any;
        err.statusCode = 400;
        err.code = 'invalid_position';
        throw err;
      }

      return tasksRepo.update(db, id, { boardId: opts.boardId, manualRank: newRank }, task.version, now);
    });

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

  /**
   * The writes of acknowledging task `id`, with no transaction and no events:
   * the caller runs it inside its own tx() and passes the result to emitAck
   * after the commit (tx() doesn't nest). ack() does both for one task.
   */
  function ackWrites(id: Id): TaskAck {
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

    const updated = tasksRepo.update(db, id, { ackLevel: newAckLevel, ackAt: now }, task.version, now);

    // Acknowledge the task's open notifications and fired alarms
    const notifications = notificationsRepo
      .list(db)
      .filter((n) => n.taskId === id && !n.acknowledgedAt)
      .map((n) => notificationsRepo.update(db, n.id, { acknowledgedAt: now }, n.version, now));
    const ackedAlarms = alarms
      .filter((a) => a.firedAt && !a.acknowledgedAt)
      .map((a) => alarmsRepo.update(db, a.id, { acknowledgedAt: now }, a.version, now));

    return { task: updated, alarms: ackedAlarms, notifications };
  }

  /** Emits what an acknowledgement changed; call it once its transaction has committed. */
  function emitAck({ task, alarms, notifications }: TaskAck): void {
    emitUpsert(task);
    for (const alarm of alarms) {
      emitAlarmUpsert(alarm);
    }
    for (const notification of notifications) {
      bus.emit({ type: 'upsert', entity: 'notification', data: notification });
    }
  }

  function ack(id: Id): Task {
    const result = tx(db, () => ackWrites(id));
    emitAck(result);
    return result.task;
  }

  /**
   * A copy of the task as a new task: a landed one starts as To do, a hold
   * that has ended is dropped, and the acknowledgement starts over. Alarms
   * whose time has passed come over as gone off and acknowledged, so the copy
   * doesn't alert for a time before it existed; the others are armed. With a
   * hold still ahead, a passed alarm that hasn't gone off on the original
   * stays armed, so it goes off when the hold ends, as the original's does;
   * one that already went off comes over gone off and acknowledged.
   */
  function duplicate(id: Id): Task {
    const now = new Date(clock.now()).toISOString();
    const task = tasksRepo.get(db, id);

    // Rank after the original
    const newRank = rankAfter(task);
    const holdUntil = task.holdUntil && Date.parse(task.holdUntil) > clock.now() ? task.holdUntil : null;

    let duplicated: Task;
    const copiedAlarms: Alarm[] = [];

    tx(db, () => {
      duplicated = tasksRepo.insert(
        db,
        {
          boardId: task.boardId,
          title: copyTitle(task.title),
          sectorId: task.sectorId,
          link: task.link,
          notes: task.notes,
          eta: task.eta,
          etaMode: task.etaMode,
          timerDurationMs: task.timerDurationMs,
          dueSoonWindowMs: task.dueSoonWindowMs,
          notifyAtEta: task.notifyAtEta,
          priority: task.priority,
          status: task.status === 'landed' ? 'todo' : task.status,
          pinned: task.pinned,
          holdUntil,
          manualRank: newRank,
          ackLevel: 0,
          ackAt: null,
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

      // Copy alarms. Under a hold still ahead, those that haven't gone off on the
      // original stay armed, as there: the ones whose time has passed go off when
      // the hold ends. One that already went off comes over gone off.
      const alarms = alarmsRepo.list(db).filter((a) => a.taskId === id);
      for (const alarm of alarms) {
        const fireAt = alarmFireAt(alarm, duplicated);
        const passed = fireAt !== null && fireAt <= clock.now();
        const gone = passed && (holdUntil === null || alarm.firedAt !== null) ? now : null;
        const copiedAlarm = alarmsRepo.insert(
          db,
          {
            taskId: duplicated.id,
            kind: alarm.kind,
            offsetMs: alarm.offsetMs,
            at: alarm.at,
            firedAt: gone,
            acknowledgedAt: gone,
            repeatEveryMs: alarm.repeatEveryMs,
          },
          now
        );
        copiedAlarms.push(copiedAlarm);
      }
    });

    // Emit after successful transaction
    emitUpsert(duplicated!);
    for (const alarm of copiedAlarms) {
      emitAlarmUpsert(alarm);
    }

    return duplicated!;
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

    let updateData: Partial<Task> = {};

    if (task.trashedAt) {
      // Restore from trash, to where it was: its board, or the Archive when cleanup moved it on from there. Back
      // in the Archive its time there starts over, or the next daily cleanup would trash it again at once.
      updateData.trashedAt = null;
      if (task.archivedAt) updateData.archivedAt = now;
    } else if (task.archivedAt) {
      // Restore from archive
      updateData.archivedAt = null;
      updateData.landedAt = null;
      updateData.status = 'todo';
    }

    // Check if board still exists, use resolveBoardId (no explicit board, so it falls back)
    try {
      boardsRepo.get(db, task.boardId);
    } catch {
      // Board doesn't exist, resolve a fallback board
      updateData.boardId = resolveBoardId();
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

    const deletedAlarmIds: Id[] = [];
    const deletedNotificationIds: Id[] = [];

    tx(db, () => {
      // Delete alarms
      const alarms = alarmsRepo.list(db).filter((a) => a.taskId === id);
      for (const alarm of alarms) {
        alarmsRepo.remove(db, alarm.id);
        deletedAlarmIds.push(alarm.id);
      }

      // Delete notifications
      const notifications = notificationsRepo.list(db).filter((n) => n.taskId === id);
      for (const notification of notifications) {
        notificationsRepo.remove(db, notification.id);
        deletedNotificationIds.push(notification.id);
      }

      // Delete task
      tasksRepo.remove(db, id);
    });

    // Emit after successful transaction
    emitDelete(id);
    for (const alarmId of deletedAlarmIds) {
      emitAlarmDelete(alarmId);
    }
    for (const notificationId of deletedNotificationIds) {
      bus.emit({ type: 'delete', entity: 'notification', id: notificationId });
    }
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
    list,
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
    ackWrites,
    emitAck,
    duplicate,
    trash,
    restore,
    destroy,
    timerStart,
    timerStop,
  };
}
