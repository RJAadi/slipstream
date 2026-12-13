/**
 * Task actions shared by the context menu, the keyboard shortcuts and the task
 * card. Every change to a task goes through its edit queue
 * (`AppState.optimistic`): it shows at once, is sent only after the edits ahead
 * of it, and its answer or SSE echo is folded into the queue instead of racing
 * a pending PATCH. Land, Trash, Move and Restore put up a snackbar with Undo;
 * when the change fails, the error message takes that snackbar's place. Trash
 * asks first when Settings → Behaviour → confirm before trash is on (but not as
 * the Undo of adding a task).
 */

import type { Alarm, AlarmDraft, Id, Priority, Task, Template } from '@slipstream/shared';
import { api, ApiError } from './api.ts';
import type { AppState, SnackAction } from './state.svelte.ts';
import { keepFocus } from './keyboard.ts';
import { errorWords, taskEdits } from '../card/edits.ts';
import { clockOpts, whenShort } from '../board/when.ts';
import { confirms, type ConfirmOptions } from '../ui/confirm.svelte.ts';

export interface TaskActions {
  land(id: Id): Promise<void>;
  /** To do → In progress. */
  start(id: Id): Promise<void>;
  /** In progress → To do. */
  toDo(id: Id): Promise<void>;
  hold(id: Id, untilMs: number): Promise<void>;
  unhold(id: Id): Promise<void>;
  /**
   * To another board (with a snackbar and Undo), or, given a place between two
   * of its tasks (a drop on a manual board), to that place, on this board too.
   */
  move(id: Id, boardId: Id, at?: DropAt): Promise<void>;
  priority(id: Id, priority: Priority): Promise<void>;
  pin(id: Id, pinned: boolean): Promise<void>;
  ack(id: Id): Promise<void>;
  duplicate(id: Id): Promise<void>;
  saveAsTemplate(id: Id): Promise<void>;
  /**
   * To the trash, with Undo; asks first when confirm before trash is on. `quiet`
   * (the Undo of an add) does neither: it only takes back what was just made.
   * `confirmed` skips the question when the caller has asked it already (the
   * open card asks over itself, then closes).
   */
  trash(id: Id, opts?: { quiet?: boolean; confirmed?: boolean }): Promise<void>;
  /**
   * One step back, as the server does it: out of the trash to where it was (its
   * board, or the archive when cleanup moved it on from there), or out of the
   * archive onto its board, with Undo. It needn't be loaded (search finds it on
   * the server): `known` is the copy the result came with, for the Undo.
   */
  restore(id: Id, known?: Task): Promise<void>;
}

/** Where a moved task goes on its board: after one task, before another (by manual rank). */
export interface DropAt {
  afterId?: Id;
  beforeId?: Id;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** The question confirm before trash asks, wherever the trash starts (a strip's menu, the open card). */
export function trashQuestion(title: string): ConfirmOptions {
  return { title: 'Move to trash?', message: [{ strong: title }, ' goes to the trash.'], confirmLabel: 'Move to trash', danger: true };
}

/**
 * A rank that sorts strictly between two others (either may be open), for
 * showing a moved task in its new place until the server's own rank arrives.
 * It need not be one the server would make, only order the same way.
 */
export function rankBetween(after: string | null, before: string | null): string {
  if (before === null) return `${after ?? 'a0'}V`;
  // Anything longer than `after` that isn't a prefix of `before` sorts between them
  if (after !== null && !before.startsWith(after)) return `${after}V`;
  // Else just under `before`: the same, but one step lower in its last place and open after it
  const last = before.length - 1;
  return `${before.slice(0, last)}${String.fromCharCode(before.charCodeAt(last) - 1)}V`;
}

/**
 * The tasks a task sat between on a board, by manual rank, for putting it back
 * there: the nearest rank below (`afterId`) and above (`beforeId`) its old one.
 * Tasks never ranked (an empty rank) can't be placed against, so they don't count.
 */
export function moveNeighbours(tasks: Task[], id: Id, boardId: Id, rank: string): { afterId?: Id; beforeId?: Id } {
  let after: Task | null = null;
  let before: Task | null = null;
  if (!rank) return {};
  for (const t of tasks) {
    if (t.id === id || t.boardId !== boardId || t.trashedAt || t.archivedAt || !t.manualRank) continue;
    if (t.manualRank < rank && (!after || t.manualRank > after.manualRank)) after = t;
    if (t.manualRank > rank && (!before || t.manualRank < before.manualRank)) before = t;
  }
  return { ...(after && { afterId: after.id }), ...(before && { beforeId: before.id }) };
}

/**
 * A template made from a task: named after it, on its board, starting with what
 * a new task can take from it. The checklist starts undone; a timer keeps its
 * duration and the alarms set before the ETA are kept, but an absolute ETA, and
 * alarms at a set time, are never copied.
 */
export function templateBody(
  t: Task,
  alarms: Alarm[] = []
): { name: string; boardId: Id; defaults: Partial<Task> & { alarms: AlarmDraft[] } } {
  const relative = alarms.flatMap((a): AlarmDraft[] =>
    a.kind === 'before_eta' && a.offsetMs !== null ? [{ kind: 'before_eta', offsetMs: a.offsetMs, repeatEveryMs: a.repeatEveryMs }] : []
  );
  return {
    name: t.title,
    boardId: t.boardId,
    defaults: {
      sectorId: t.sectorId,
      priority: t.priority,
      link: t.link,
      notes: t.notes,
      values: t.values,
      checklist: t.checklist.map((item) => ({ ...item, done: false })),
      ...(t.etaMode === 'timer' ? { etaMode: 'timer' as const, timerDurationMs: t.timerDurationMs } : {}),
      alarms: relative,
    },
  };
}

/** Moving back between old neighbours failed only because of them: one moved away or was deleted. */
const neighbourGone = (error: unknown) =>
  error instanceof ApiError && (error.code === 'invalid_position' || (error.status === 404 && error.code === 'not_found'));

export function taskActions(app: AppState, live: { now: () => number }): TaskActions {
  const get = (id: Id) => app.tasksById.get(id);
  const fail = (error: unknown) => app.toast(errorWords(error));
  const edits = (id: Id) =>
    taskEdits(app, id, {
      now: live.now,
      level: () => {
        const t = get(id);
        return t ? app.attentionOf(t, live.now()).level : 0;
      },
    });
  /** A change through the task's queue; a failure is put back by the queue and said in the snackbar. */
  const queue = (id: Id, change: (t: Task) => void, send: (target: Task) => Promise<unknown>) =>
    app.optimistic(id, change, send).catch(fail);
  const undo = (run: () => unknown): { action: SnackAction } => ({ action: { label: 'Undo', run: () => void run() } });

  /** Move through the queue; `rank` (when known) shows the task in its new place at once. */
  function moveTo(id: Id, boardId: Id, near: DropAt, rank: string | null) {
    return queue(
      id,
      (t) => {
        t.boardId = boardId;
        if (rank !== null) t.manualRank = rank;
      },
      () =>
        api.tasks.move(id, { boardId, ...near }).catch((error) => {
          // The server can't place it there (a neighbour moved or went meanwhile): back on the board is what matters
          if ((near.afterId || near.beforeId) && neighbourGone(error)) return api.tasks.move(id, { boardId });
          throw error;
        })
    );
  }

  return {
    land(id) {
      const t = get(id);
      if (!t || t.landedAt) return Promise.resolve();
      app.toast([{ strong: t.title }, ' landed'], undo(() => edits(id).op('unland')));
      return edits(id).op('land');
    },

    start(id) {
      return edits(id).op('start');
    },

    toDo(id) {
      return edits(id).patch({ status: 'todo' });
    },

    hold(id, untilMs) {
      const t = get(id);
      if (!t) return Promise.resolve();
      app.toast([{ strong: t.title }, ` holding until ${whenShort(untilMs, live.now(), clockOpts(app.settings))}`]);
      return edits(id).hold(untilMs);
    },

    unhold(id) {
      return edits(id).op('unhold');
    },

    move(id, boardId, at) {
      const t = get(id);
      const to = app.boards.find((b) => b.id === boardId);
      if (!t || !to || (t.boardId === boardId && !at)) return Promise.resolve();
      const rankOf = (other?: Id) => (other ? (get(other)?.manualRank ?? null) : null);
      const rank = at ? rankBetween(rankOf(at.afterId), rankOf(at.beforeId)) : null;
      // A new place on the same board is a reorder: no snackbar
      if (t.boardId === boardId) return moveTo(id, boardId, at ?? {}, rank);
      const from = { boardId: t.boardId, rank: t.manualRank };
      app.toast(
        ['Moved ', { strong: t.title }, ` to ${to.name}`],
        undo(() => {
          if (!app.boards.some((b) => b.id === from.boardId)) return app.toast('That board isn’t here any more');
          // Back to its old board, between the tasks it sat between (on an auto-sorted board the rank is moot)
          return moveTo(id, from.boardId, moveNeighbours(app.tasks, id, from.boardId, from.rank), from.rank);
        })
      );
      return moveTo(id, boardId, at ?? {}, rank);
    },

    priority(id, priority) {
      const t = get(id);
      if (!t || t.priority === priority) return Promise.resolve();
      return edits(id).patch({ priority });
    },

    pin(id, pinned) {
      return queue(id, (t) => (t.pinned = pinned), () => api.tasks.pin(id, pinned));
    },

    ack(id) {
      return edits(id).op('ack');
    },

    duplicate(id) {
      let copy: Task | null = null;
      // Behind the task's queued edits, so the copy has them
      return queue(
        id,
        () => {},
        async () => {
          copy = await api.tasks.duplicate(id);
        }
      ).then(() => {
        if (!copy) return;
        app.apply({ type: 'upsert', entity: 'task', data: copy });
        app.toast(['Added ', { strong: copy.title }]);
      });
    },

    async saveAsTemplate(id) {
      const t = get(id);
      if (!t) return;
      try {
        const template: Template = await api.templates.create(templateBody(t, app.alarmsByTask.get(id)));
        app.apply({ type: 'upsert', entity: 'template', data: template });
        app.toast(['Saved ', { strong: t.title }, ' as a template']);
      } catch (error) {
        app.toast(errorWords(error, 'Couldn’t save the template'));
      }
    },

    async trash(id, { quiet = false, confirmed = false } = {}) {
      const t = get(id);
      if (!t || t.trashedAt) return;
      const trash = () => queue(id, (x) => (x.trashedAt = iso(live.now())), () => api.tasks.trash(id));
      if (quiet) return trash();
      if (app.settings.behaviour.confirmTrash && !confirmed) {
        const ok = await confirms.ask(trashQuestion(t.title));
        const current = get(id);
        if (!ok || !current || current.trashedAt) return;
        // The dialog gave focus back to the strip, which is about to go: focus moves on to its neighbour
        keepFocus(id);
      }
      app.toast(
        [{ strong: t.title }, ' moved to trash'],
        undo(() => queue(id, (x) => (x.trashedAt = null), () => api.tasks.restore(id)))
      );
      return trash();
    },

    async restore(id, known) {
      // Undo puts back what the restore took off: its time in the trash (and, when the trash came from the
      // archive, the archive time the restore started over), or its place in the archive as it was (PATCH, not
      // trash: that would start its time in the trash over, and the archive has no endpoint of its own)
      const before = (t: Task): Partial<Task> =>
        t.trashedAt
          ? { trashedAt: t.trashedAt, ...(t.archivedAt ? { archivedAt: t.archivedAt } : {}) }
          : { archivedAt: t.archivedAt, landedAt: t.landedAt, status: t.status };
      const putBack = (back: Partial<Task>) =>
        queue(id, (x) => Object.assign(x, back), (target) => api.tasks.patch(id, { ...back, version: target.version }));
      const said = (t: Task, back: Partial<Task> | null) => {
        const board = app.boards.find((b) => b.id === t.boardId);
        const where = t.archivedAt ? ' restored to the Archive' : board ? ` restored to ${board.name}` : ' restored';
        app.toast([{ strong: t.title }, where], back ? undo(() => putBack(back)) : {});
      };
      const t = get(id);
      if (!t) {
        // Not loaded (the archive and trash aren't): the server's copy comes back, to its board or the archive
        try {
          const restored = await api.tasks.restore(id);
          app.apply({ type: 'upsert', entity: 'task', data: restored });
          said(restored, known ? before(known) : null);
        } catch (error) {
          fail(error);
        }
        return;
      }
      if (!t.trashedAt && !t.archivedAt) return;
      const back = before(t);
      let restored: Task | null = null;
      await queue(
        id,
        (x) => {
          // As the server does it: out of the trash as it was (back in the archive, its time there from now),
          // or out of the archive as a task to do
          if (x.trashedAt) {
            x.trashedAt = null;
            if (x.archivedAt) x.archivedAt = iso(live.now());
          } else {
            x.archivedAt = null;
            x.landedAt = null;
            x.status = 'todo';
          }
        },
        async () => (restored = await api.tasks.restore(id))
      );
      if (restored) said(restored, back);
    },
  };
}
