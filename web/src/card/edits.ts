/**
 * How a task card saves. An existing task saves every edit through
 * `AppState.optimistic` (applied at once, sent in order, refreshed on a 409);
 * a new task's form edits a local draft until Save.
 */

import type { Alarm, Board, Id, Level, Settings, Task, TaskDraft } from '@slipstream/shared';
import { api, ApiError, type AlarmInput } from '../lib/api.ts';
import { taskChange } from '../lib/rebase.ts';
import type { AppState } from '../lib/state.svelte.ts';
import type { TaskActions } from '../lib/actions.ts';
import type { CardEdits, TaskFields, TaskOp } from './context.ts';

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Plain words for the server's stable error codes. The server sends a code it
 * has one for without a message (`{ error: 'hold_in_past' }`); a 404 says what
 * wasn't found (`Board not found: …`).
 */
const ERRORS: Record<string, string> = {
  hold_in_past: 'Pick a hold time in the future',
  invalid: 'That value isn’t valid',
  not_found: 'This task no longer exists',
  invalid_position: 'Couldn’t move the task there',
  last_main_board: 'This is the only board on main. Show another board on main first.',
  invalid_move_target: 'Pick another board for its tasks',
  builtin_field: 'Built-in fields can’t be deleted. Turn it off to hide it.',
  invalid_order: 'Couldn’t save the new order',
  invalid_backup: 'That isn’t a Slipstream backup, or it is damaged. Nothing was changed.',
  newer_backup: 'That backup comes from a newer Slipstream. Update Slipstream to restore it.',
  safety_backup_failed: 'Couldn’t take the safety backup, so nothing was restored',
  invalid_name: 'That isn’t a backup’s name',
  not_trashed: 'Only a task in the trash can be deleted forever',
};

const NOT_FOUND: Record<string, string> = {
  Board: 'That board no longer exists',
  Alarm: 'That alarm no longer exists',
  Template: 'That template no longer exists',
  Sector: 'That sector no longer exists',
  Field: 'That field no longer exists',
  Backup: 'That backup no longer exists',
};

export function errorWords(error: unknown, fallback = 'Couldn’t save that change'): string {
  if (error instanceof ApiError) {
    if (error.code === 'not_found') {
      const entity = /^(\w+) not found\b/.exec(error.detail ?? '')?.[1];
      if (entity && NOT_FOUND[entity]) return NOT_FOUND[entity];
    }
    return ERRORS[error.code] ?? (error.status === 400 && error.detail ? error.detail : fallback);
  }
  return fallback;
}

/** The change each operation makes, applied before the server answers. */
function localChange(op: TaskOp, now: number, level: Level): (t: Task) => void {
  switch (op) {
    case 'land':
      return (t) => {
        t.status = 'landed';
        t.landedAt = iso(now);
        if (t.timeTracked.runningSince) {
          t.timeTracked = {
            runningSince: null,
            accumulatedMs: t.timeTracked.accumulatedMs + Math.max(0, now - Date.parse(t.timeTracked.runningSince)),
          };
        }
      };
    case 'unland':
      return (t) => {
        t.status = 'todo';
        t.landedAt = null;
      };
    case 'start':
      return (t) => {
        t.status = 'in_progress';
      };
    case 'unhold':
      return (t) => {
        t.holdUntil = null;
      };
    case 'ack':
      return (t) => {
        t.ackLevel = Math.max(t.ackLevel, level) as Level;
        t.ackAt = iso(now);
      };
    case 'timer-start':
      return (t) => {
        if (!t.timeTracked.runningSince) t.timeTracked = { ...t.timeTracked, runningSince: iso(now) };
      };
    case 'timer-stop':
      return (t) => {
        const since = t.timeTracked.runningSince;
        if (since) {
          t.timeTracked = { runningSince: null, accumulatedMs: t.timeTracked.accumulatedMs + Math.max(0, now - Date.parse(since)) };
        }
      };
  }
}

function call(op: TaskOp, id: Id): Promise<Task> {
  switch (op) {
    case 'land':
      return api.tasks.land(id).then((r) => r.task);
    case 'unland':
      return api.tasks.unland(id);
    case 'start':
      return api.tasks.start(id);
    case 'unhold':
      return api.tasks.unhold(id);
    case 'ack':
      return api.tasks.ack(id);
    case 'timer-start':
      return api.tasks.timerStart(id);
    case 'timer-stop':
      return api.tasks.timerStop(id);
  }
}

/**
 * Acknowledge task `id` through its edit queue, showing at once all that the
 * server's ack changes: the task's ack level, its fired alarms and its open
 * notifications. `send` makes the request: the task's own ack, or the ack of
 * one of its notifications (the server acks the task for it). If it fails,
 * the alarms and notifications go back to waiting and the error is rethrown.
 */
export function acknowledge(app: AppState, id: Id, live: { now: number; level: Level }, send: () => Promise<unknown>): Promise<void> {
  const at = iso(live.now);
  const alarms = app.alarms.filter((a) => a.taskId === id && a.firedAt && !a.acknowledgedAt);
  for (const a of alarms) a.acknowledgedAt = at;
  const unmark = app.markNotificationsAcked((n) => n.taskId === id, at);
  return app.optimistic(id, localChange('ack', live.now, live.level), send).catch((error) => {
    for (const a of alarms) if (a.acknowledgedAt === at) a.acknowledgedAt = null;
    unmark();
    throw error;
  });
}

/** Edits for an existing task. `now` and `level` are read when an edit is made. */
export function taskEdits(app: AppState, id: Id, live: { now: () => number; level: () => Level }): CardEdits {
  const fail = (error: unknown) => app.toast(errorWords(error));

  return {
    creating: false,

    async patch(fields: TaskFields) {
      const before = app.tasksById.get(id);
      if (!before) return;
      // Recorded as the change it makes, so it can be replayed onto a newer copy of the task
      const change = taskChange(before, fields);
      const keys = Object.keys(fields) as (keyof TaskFields)[];
      try {
        await app.optimistic(id, change, (target) =>
          api.tasks.patch(id, { ...Object.fromEntries(keys.map((k) => [k, target[k]])), version: target.version })
        );
      } catch (error) {
        fail(error);
      }
    },

    async op(op: TaskOp) {
      const now = live.now();
      try {
        if (op === 'ack') await acknowledge(app, id, { now, level: live.level() }, () => call(op, id));
        else await app.optimistic(id, localChange(op, now, live.level()), () => call(op, id));
      } catch (error) {
        fail(error);
      }
    },

    async hold(untilMs: number) {
      try {
        await app.optimistic(
          id,
          (t) => (t.holdUntil = iso(untilMs)),
          () => api.tasks.hold(id, iso(untilMs))
        );
      } catch (error) {
        fail(error);
      }
    },

    async addAlarm(draft: AlarmInput) {
      try {
        const alarm = await api.tasks.addAlarm(id, draft);
        app.apply({ type: 'upsert', entity: 'alarm', data: alarm });
      } catch (error) {
        fail(error);
      }
    },

    async removeAlarm(alarmId: Id) {
      const before = app.alarms;
      app.alarms = before.filter((a) => a.id !== alarmId);
      try {
        await api.alarms.delete(alarmId);
      } catch (error) {
        app.alarms = before;
        fail(error);
      }
    },
  };
}

/** A blank task for the new-task form. */
export function draftTask(draft: Partial<TaskDraft> & { boardId: Id }, now: number): Task {
  const at = iso(now);
  return {
    id: 'new',
    owner: 'local',
    createdAt: at,
    updatedAt: at,
    version: 0,
    boardId: draft.boardId,
    title: draft.title ?? '',
    sectorId: draft.sectorId ?? null,
    link: draft.link ?? null,
    notes: draft.notes ?? null,
    eta: draft.eta ?? null,
    etaMode: draft.etaMode ?? 'eta',
    timerDurationMs: draft.timerDurationMs ?? null,
    dueSoonWindowMs: draft.dueSoonWindowMs ?? null,
    notifyAtEta: draft.notifyAtEta ?? null,
    priority: draft.priority ?? 1,
    status: draft.status === 'in_progress' ? 'in_progress' : 'todo',
    pinned: draft.pinned ?? false,
    holdUntil: null,
    manualRank: '',
    ackLevel: 0,
    ackAt: null,
    landedAt: null,
    archivedAt: null,
    trashedAt: null,
    values: { ...(draft.values ?? {}) },
    checklist: (draft.checklist ?? []).map((c) => ({ ...c })),
    repeat: draft.repeat ?? null,
    repeatParentId: null,
    timeTracked: { runningSince: null, accumulatedMs: 0 },
  };
}

/** A draft alarm, shaped like a stored one so the Alarms tile can list it. */
export function draftAlarm(draft: AlarmInput, n: number, now: number): Alarm {
  const at = iso(now);
  return {
    id: `new-${n}`,
    owner: 'local',
    createdAt: at,
    updatedAt: at,
    version: 0,
    taskId: 'new',
    kind: draft.kind,
    offsetMs: draft.kind === 'before_eta' ? draft.offsetMs : null,
    at: draft.kind === 'at' ? draft.at : null,
    firedAt: null,
    acknowledgedAt: null,
    repeatEveryMs: draft.repeatEveryMs ?? null,
  };
}

/** What the server needs to create the drafted task. */
export function createBody(t: Task): TaskDraft {
  return {
    boardId: t.boardId,
    title: t.title.trim(),
    sectorId: t.sectorId,
    link: t.link,
    notes: t.notes,
    eta: t.eta,
    etaMode: t.etaMode,
    timerDurationMs: t.timerDurationMs,
    dueSoonWindowMs: t.dueSoonWindowMs,
    notifyAtEta: t.notifyAtEta,
    priority: t.priority,
    status: t.status,
    pinned: t.pinned,
    values: t.values,
    checklist: t.checklist,
    repeat: t.repeat,
  };
}

/**
 * Create a new task, then add its alarms, putting each on screen as the server
 * answers and saying so in the snackbar, with Undo: that takes the new task
 * back to the trash, without asking first or offering an Undo of its own. Once
 * the task exists a failed alarm is counted rather than thrown (saving again
 * would add the task twice); a failed create throws.
 */
export async function createTask(
  app: AppState,
  body: TaskDraft,
  alarms: AlarmInput[],
  actions: Pick<TaskActions, 'trash'>
): Promise<Task> {
  const created = await api.tasks.create(body);
  app.apply({ type: 'upsert', entity: 'task', data: created });
  let missed = 0;
  for (const draft of alarms) {
    try {
      const alarm = await api.tasks.addAlarm(created.id, draft);
      app.apply({ type: 'upsert', entity: 'alarm', data: alarm });
    } catch {
      missed++;
    }
  }
  const board = app.boards.find((b) => b.id === created.boardId)?.name ?? 'the board';
  app.toast(
    [
      'Added ',
      { strong: created.title },
      missed ? ` to ${board}, but ${missed === 1 ? 'an alarm' : `${missed} alarms`} didn’t save` : ` to ${board}`,
    ],
    { action: { label: 'Undo', run: () => void actions.trash(created.id, { quiet: true }) } }
  );
  return created;
}

export function alarmBody(a: Alarm): AlarmInput {
  return a.kind === 'at'
    ? { kind: 'at', at: a.at!, repeatEveryMs: a.repeatEveryMs }
    : { kind: 'before_eta', offsetMs: a.offsetMs ?? 0, repeatEveryMs: a.repeatEveryMs };
}

/** Edits for the new-task form: they change the draft and its draft alarms. */
export function draftEdits(task: Task, alarms: { list: Alarm[] }, now: () => number): CardEdits {
  let n = alarms.list.length;
  return {
    creating: true,
    async patch(fields) {
      Object.assign(task, fields);
    },
    async op(op) {
      if (op === 'start') task.status = 'in_progress';
      else if (op === 'unland') task.status = 'todo';
    },
    async hold() {},
    async addAlarm(draft) {
      alarms.list = [...alarms.list, draftAlarm(draft, ++n, now())];
    },
    async removeAlarm(id) {
      alarms.list = alarms.list.filter((a) => a.id !== id);
    },
  };
}

/**
 * The board a new task is filed on: the one asked for if it exists, else the
 * default board from settings if that exists, else the first main board (or
 * the first board at all). Null when there are no boards.
 */
export function newTaskBoard(boardId: Id | undefined, boards: Board[], settings: Settings): Id | null {
  const exists = (id: Id | null | undefined) => !!id && boards.some((b) => b.id === id);
  if (exists(boardId)) return boardId!;
  const fallback = settings?.behaviour?.defaultBoardId;
  if (exists(fallback)) return fallback!;
  const byPosition = [...boards].sort((a, b) => a.position - b.position);
  return (byPosition.find((b) => b.placement === 'main') ?? byPosition[0])?.id ?? null;
}
