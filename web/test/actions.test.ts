import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Alarm, type Board, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: {
        get: vi.fn(),
        patch: vi.fn(),
        land: vi.fn(),
        unland: vi.fn(),
        move: vi.fn(),
        trash: vi.fn(),
        restore: vi.fn(),
        duplicate: vi.fn(),
      },
      templates: { create: vi.fn() },
    },
  };
});

import { api, ApiError } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { moveNeighbours, rankBetween, taskActions, templateBody } from '../src/lib/actions.ts';
import { confirms } from '../src/ui/confirm.svelte.ts';

const NOW = Date.parse('2026-12-13T14:30:00Z');
const tasksApi = api.tasks as unknown as Record<string, ReturnType<typeof vi.fn>>;

function board(id: string, name: string): Board {
  return {
    id, owner: 'test', createdAt: '', updatedAt: '', version: 1, name, code: null, position: 0, placement: 'main',
    sortMode: 'manual', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
    notifyAtEta: null,
  };
}

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id, boardId: 'ops', title: `Task ${id}`, sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
    timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
    holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
    values: {}, checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
    owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1, ...over,
  };
}

function alarm(id: string, over: Partial<Alarm> = {}): Alarm {
  return {
    id, taskId: 'x', kind: 'before_eta', offsetMs: 0, at: null, firedAt: null, acknowledgedAt: null, repeatEveryMs: null,
    owner: 'test', createdAt: '', updatedAt: '', version: 1, ...over,
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

let state: AppState;
let actions: ReturnType<typeof taskActions>;

beforeEach(() => {
  vi.clearAllMocks();
  confirms.current?.answer(false);
  state = new AppState({
    serverTime: new Date(NOW).toISOString(), serverTimeZone: 'UTC', version: '0.1.0',
    boards: [board('ops', 'Operations'), board('home', 'Home')],
    sectors: [], fields: [],
    tasks: [task('x', { manualRank: 'a1' }), task('before', { manualRank: 'a0' }), task('after', { manualRank: 'a2' }), task('other', { boardId: 'home', manualRank: 'a1' })],
    alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  });
  actions = taskActions(state, { now: () => NOW });
});

describe('land, trash and move offer Undo', () => {
  it('land shows a snackbar whose Undo unlands', async () => {
    tasksApi.land.mockImplementation(async () => ({ task: task('x', { status: 'landed', landedAt: new Date(NOW).toISOString(), version: 2 }), next: null }));
    tasksApi.unland.mockImplementation(async () => task('x', { version: 3 }));
    const done = actions.land('x');
    expect(state.tasksById.get('x')!.status).toBe('landed');
    // The title in bold, as the reference has it, with no quotes
    expect(state.snack?.message).toBe('Task x landed');
    expect(state.snack?.parts).toEqual([{ strong: 'Task x' }, ' landed']);
    expect(state.snack?.action?.label).toBe('Undo');
    await done;

    state.snack!.action!.run();
    expect(state.tasksById.get('x')!.status).toBe('todo');
    await flush();
    expect(tasksApi.unland).toHaveBeenCalledWith('x');
    expect(state.tasksById.get('x')!.version).toBe(3);
  });

  it('trash shows a snackbar whose Undo restores', async () => {
    state.settings.behaviour.confirmTrash = false;
    tasksApi.trash.mockImplementation(async () => task('x', { trashedAt: new Date(NOW).toISOString(), version: 2 }));
    tasksApi.restore.mockImplementation(async () => task('x', { version: 3 }));
    await actions.trash('x');
    expect(state.snack?.message).toBe('Task x moved to trash');
    expect(state.snack?.parts).toEqual([{ strong: 'Task x' }, ' moved to trash']);
    state.snack!.action!.run();
    expect(state.tasksById.get('x')!.trashedAt).toBeNull();
    await flush();
    expect(tasksApi.restore).toHaveBeenCalledWith('x');
  });

  it('move shows a snackbar whose Undo puts the task back between its old neighbours', async () => {
    tasksApi.move.mockImplementation(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, manualRank: 'a0', version: 2 }));
    await actions.move('x', 'home');
    expect(tasksApi.move).toHaveBeenLastCalledWith('x', { boardId: 'home' });
    expect(state.tasksById.get('x')!.boardId).toBe('home');
    expect(state.snack?.message).toBe('Moved Task x to Home');
    expect(state.snack?.parts).toEqual(['Moved ', { strong: 'Task x' }, ' to Home']);

    state.snack!.action!.run();
    expect(state.tasksById.get('x')!.boardId).toBe('ops');
    await flush();
    expect(tasksApi.move).toHaveBeenLastCalledWith('x', { boardId: 'ops', afterId: 'before', beforeId: 'after' });
  });

  it('ranks a moved task strictly between its neighbours while the server places it', () => {
    const cases: [string | null, string | null][] = [
      ['a0', 'a1'],
      ['a0', 'a0V'],
      ['a1', null],
      [null, 'a0'],
      [null, 'Zz'],
      ['a0', 'b00'],
      [null, null],
    ];
    for (const [lo, hi] of cases) {
      const r = rankBetween(lo, hi);
      if (lo !== null) expect(r > lo, `${r} > ${lo}`).toBe(true);
      if (hi !== null) expect(r < hi, `${r} < ${hi}`).toBe(true);
    }
  });

  it('finds the old neighbours by rank, ignoring trashed tasks and the task itself', () => {
    const list = [
      task('x', { manualRank: 'a5' }),
      task('p', { manualRank: 'a1' }),
      task('q', { manualRank: 'a3' }),
      task('gone', { manualRank: 'a4', trashedAt: '2026-12-01T00:00:00Z' }),
      task('r', { manualRank: 'a7' }),
      task('elsewhere', { boardId: 'home', manualRank: 'a6' }),
    ];
    expect(moveNeighbours(list, 'x', 'ops', 'a5')).toEqual({ afterId: 'q', beforeId: 'r' });
    expect(moveNeighbours(list, 'x', 'ops', 'a0')).toEqual({ beforeId: 'p' });
    expect(moveNeighbours(list, 'x', 'ops', 'a9')).toEqual({ afterId: 'r' });
    expect(moveNeighbours(list, 'x', 'home', 'a0')).toEqual({ beforeId: 'elsewhere' });
    // Never-ranked tasks (empty rank) can't be placed against; a never-ranked task just goes back
    expect(moveNeighbours([...list, task('blank', { manualRank: '' })], 'x', 'ops', 'a2')).toEqual({ afterId: 'p', beforeId: 'q' });
    expect(moveNeighbours(list, 'x', 'ops', '')).toEqual({});
  });

  it('undo still moves the task back when the server can’t place it between its old neighbours', async () => {
    tasksApi.move
      .mockImplementationOnce(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, version: 2 }))
      // As the server sends it: a neighbour moved to another board meanwhile, or no rank fits between them
      .mockImplementationOnce(async () => {
        throw new ApiError(400, 'invalid_position');
      })
      .mockImplementationOnce(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, version: 4 }));
    await actions.move('x', 'home');
    state.snack!.action!.run();
    await flush();
    await flush();
    expect(tasksApi.move.mock.calls.slice(1)).toEqual([
      ['x', { boardId: 'ops', afterId: 'before', beforeId: 'after' }],
      ['x', { boardId: 'ops' }],
    ]);
    expect(state.tasksById.get('x')).toMatchObject({ boardId: 'ops', version: 4 });
    expect(state.snack?.message).toBe('Moved Task x to Home');
  });

  it('undo falls back the same way when an old neighbour was deleted, and not for other errors', async () => {
    tasksApi.move
      .mockImplementationOnce(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, version: 2 }))
      .mockImplementationOnce(async () => {
        throw new ApiError(404, 'not_found', undefined, 'Task not found: after');
      })
      .mockImplementationOnce(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, version: 4 }));
    await actions.move('x', 'home');
    state.snack!.action!.run();
    await flush();
    await flush();
    expect(tasksApi.move.mock.calls.slice(1)).toEqual([
      ['x', { boardId: 'ops', afterId: 'before', beforeId: 'after' }],
      ['x', { boardId: 'ops' }],
    ]);
    expect(state.tasksById.get('x')).toMatchObject({ boardId: 'ops', version: 4 });

    // Anything else is a real failure: no second try, the task stays where it was, and the snackbar says so
    tasksApi.move.mockReset();
    tasksApi.move
      .mockImplementationOnce(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, version: 5 }))
      .mockImplementationOnce(async () => {
        throw new ApiError(400, 'invalid');
      });
    await actions.move('x', 'home');
    state.snack!.action!.run();
    await flush();
    await flush();
    expect(tasksApi.move).toHaveBeenCalledTimes(2);
    expect(state.tasksById.get('x')!.boardId).toBe('home');
    expect(state.snack?.message).toBe('That value isn’t valid');
  });

  it('a move to a place on a board sends its neighbours and shows it there before the server answers', async () => {
    const reply = deferred<Task>();
    tasksApi.move.mockImplementation(() => reply.promise);
    // x (a1) goes between before (a0) and... nothing: to the end of the same board, after `after` (a2)
    const done = actions.move('x', 'ops', { afterId: 'after' });
    const shown = state.tasksById.get('x')!;
    expect(shown.manualRank > 'a2').toBe(true);
    await flush();
    expect(tasksApi.move).toHaveBeenLastCalledWith('x', { boardId: 'ops', afterId: 'after' });
    // A reorder within the board isn't a move to another board: no snackbar
    expect(state.snack).toBeNull();
    reply.resolve(task('x', { manualRank: 'a3', version: 2 }));
    await done;
    expect(state.tasksById.get('x')!.manualRank).toBe('a3');
  });

  it('a move to another board between two tasks offers Undo back to the old place', async () => {
    tasksApi.move.mockImplementation(async (id: string, to: { boardId: string }) => task(id, { boardId: to.boardId, manualRank: 'a0V', version: 2 }));
    await actions.move('x', 'home', { beforeId: 'other' });
    expect(tasksApi.move).toHaveBeenLastCalledWith('x', { boardId: 'home', beforeId: 'other' });
    expect(state.snack?.message).toBe('Moved Task x to Home');
    state.snack!.action!.run();
    await flush();
    expect(tasksApi.move).toHaveBeenLastCalledWith('x', { boardId: 'ops', afterId: 'before', beforeId: 'after' });
  });

  it('one snackbar at a time: a newer one replaces the older', async () => {
    tasksApi.land.mockImplementation(async (id: string) => ({ task: task(id, { status: 'landed', version: 2 }), next: null }));
    void actions.land('x');
    const first = state.snack!;
    void actions.land('before');
    expect(state.snack!.id).not.toBe(first.id);
    expect(state.snack!.message).toBe('Task before landed');
    // The older snackbar's timer doesn't take the newer one away
    state.dismissSnack(first.id);
    expect(state.snack?.message).toBe('Task before landed');
    await flush();
  });
});

describe('actions and the edit queue', () => {
  it('an action waits for the queued edit ahead of it, and its echo doesn’t undo that edit', async () => {
    const patch = deferred<Task>();
    tasksApi.patch.mockImplementation(() => patch.promise);
    tasksApi.land.mockImplementation(async () => ({ task: task('x', { priority: 3, status: 'landed', landedAt: new Date(NOW).toISOString(), version: 3 }), next: null }));

    void actions.priority('x', 3);
    const landed = actions.land('x');
    expect(tasksApi.land).not.toHaveBeenCalled();
    expect(state.tasksById.get('x')).toMatchObject({ priority: 3, status: 'landed' });

    // The PATCH's own SSE echo arrives while it is still in flight: both edits stay on screen
    state.apply({ type: 'upsert', entity: 'task', data: task('x', { priority: 3, manualRank: 'a1', version: 2 }) });
    expect(state.tasksById.get('x')).toMatchObject({ priority: 3, status: 'landed' });

    patch.resolve(task('x', { priority: 3, manualRank: 'a1', version: 2 }));
    await landed;
    expect(tasksApi.patch).toHaveBeenCalledWith('x', { priority: 3, version: 1 });
    expect(tasksApi.land).toHaveBeenCalledWith('x');
    expect(state.tasksById.get('x')).toMatchObject({ priority: 3, status: 'landed', version: 3 });
  });

  it('a failed action puts the task back and says so in place of its snackbar', async () => {
    state.settings.behaviour.confirmTrash = false;
    tasksApi.trash.mockRejectedValue(new Error('offline'));
    await actions.trash('x');
    expect(state.tasksById.get('x')!.trashedAt).toBeNull();
    expect(state.snack?.message).toBe('Couldn’t save that change');
    expect(state.snack?.action).toBeNull();
  });

  it('duplicate waits for queued edits and adds the copy', async () => {
    tasksApi.duplicate.mockImplementation(async () => task('copy', { title: 'Task x (copy)' }));
    await actions.duplicate('x');
    expect(state.tasksById.get('copy')?.title).toBe('Task x (copy)');
    expect(state.snack?.message).toBe('Added Task x (copy)');
    expect(state.snack?.parts).toEqual(['Added ', { strong: 'Task x (copy)' }]);
  });
});

describe('confirm before trash (Settings → Behaviour)', () => {
  it('with confirmTrash on, nothing is trashed until confirmed, and Cancel leaves the task alone', async () => {
    expect(state.settings.behaviour.confirmTrash).toBe(true);
    tasksApi.trash.mockImplementation(async () => task('x', { trashedAt: new Date(NOW).toISOString(), version: 2 }));

    const cancelled = actions.trash('x');
    expect(confirms.current).toMatchObject({ title: 'Move to trash?', confirmLabel: 'Move to trash', danger: true });
    expect(confirms.current!.message).toEqual([{ strong: 'Task x' }, ' goes to the trash.']);
    expect(state.tasksById.get('x')!.trashedAt).toBeNull();
    confirms.current!.answer(false);
    await cancelled;
    expect(confirms.current).toBeNull();
    expect(tasksApi.trash).not.toHaveBeenCalled();
    expect(state.tasksById.get('x')!.trashedAt).toBeNull();
    expect(state.snack).toBeNull();

    const confirmed = actions.trash('x');
    expect(tasksApi.trash).not.toHaveBeenCalled();
    confirms.current!.answer(true);
    await confirmed;
    expect(tasksApi.trash).toHaveBeenCalledWith('x');
    expect(state.tasksById.get('x')!.trashedAt).not.toBeNull();
    // Still offers Undo after confirming
    expect(state.snack?.message).toBe('Task x moved to trash');
    expect(state.snack?.action?.label).toBe('Undo');
  });

  it('with confirmTrash off, it trashes at once with Undo', async () => {
    state.settings.behaviour.confirmTrash = false;
    tasksApi.trash.mockImplementation(async () => task('x', { trashedAt: new Date(NOW).toISOString(), version: 2 }));
    const done = actions.trash('x');
    expect(confirms.current).toBeNull();
    expect(state.tasksById.get('x')!.trashedAt).not.toBeNull();
    expect(state.snack?.action?.label).toBe('Undo');
    await done;
    expect(tasksApi.trash).toHaveBeenCalledWith('x');
  });

  it('quiet (the Undo of adding a task) neither asks nor puts up a snackbar of its own', async () => {
    expect(state.settings.behaviour.confirmTrash).toBe(true);
    tasksApi.trash.mockImplementation(async () => task('x', { trashedAt: new Date(NOW).toISOString(), version: 2 }));
    await actions.trash('x', { quiet: true });
    expect(confirms.current).toBeNull();
    expect(tasksApi.trash).toHaveBeenCalledWith('x');
    expect(state.tasksById.get('x')!.trashedAt).not.toBeNull();
    expect(state.snack).toBeNull();
  });

  it('a second question replaces the first, which counts as Cancel', async () => {
    const first = actions.trash('x');
    void actions.trash('before');
    await first;
    expect(confirms.current!.message).toEqual([{ strong: 'Task before' }, ' goes to the trash.']);
    confirms.current!.answer(false);
    expect(state.tasksById.get('x')!.trashedAt).toBeNull();
    expect(tasksApi.trash).not.toHaveBeenCalled();
  });
});

describe('save as template', () => {
  it('keeps what a new task can start with, without an absolute ETA', () => {
    const t = task('x', {
      title: 'Weekly report', sectorId: 's1', priority: 2, link: 'https://example.com/r', notes: 'Use the template',
      eta: '2026-12-14T09:00:00Z', values: { f1: 'Draft' },
      checklist: [{ id: 'c1', text: 'Collect numbers', done: true }, { id: 'c2', text: 'Send', done: false }],
    });
    expect(templateBody(t)).toEqual({
      name: 'Weekly report',
      boardId: 'ops',
      defaults: {
        sectorId: 's1', priority: 2, link: 'https://example.com/r', notes: 'Use the template', values: { f1: 'Draft' },
        checklist: [{ id: 'c1', text: 'Collect numbers', done: false }, { id: 'c2', text: 'Send', done: false }],
        alarms: [],
      },
    });
    const timer = templateBody(task('y', { etaMode: 'timer', timerDurationMs: 45 * 60_000, eta: '2026-12-13T15:15:00Z' }));
    expect(timer.defaults).toMatchObject({ etaMode: 'timer', timerDurationMs: 45 * 60_000 });
    expect(timer.defaults).not.toHaveProperty('eta');
  });

  it('keeps the alarms set relative to the ETA, but not those at a set time', () => {
    const alarms = [
      alarm('a1', { kind: 'before_eta', offsetMs: 15 * 60_000, firedAt: '2026-12-13T14:00:00Z', acknowledgedAt: '2026-12-13T14:01:00Z' }),
      alarm('a2', { kind: 'at', offsetMs: null, at: '2026-12-14T08:00:00Z' }),
      alarm('a3', { kind: 'before_eta', offsetMs: 0, repeatEveryMs: 5 * 60_000 }),
    ];
    expect(templateBody(task('x'), alarms).defaults.alarms).toEqual([
      { kind: 'before_eta', offsetMs: 15 * 60_000, repeatEveryMs: null },
      { kind: 'before_eta', offsetMs: 0, repeatEveryMs: 5 * 60_000 },
    ]);
    expect(templateBody(task('x')).defaults.alarms).toEqual([]);
  });

  it('posts the template, with the task’s alarms, and confirms it', async () => {
    (api.templates.create as ReturnType<typeof vi.fn>).mockImplementation(async (body: { name: string }) => ({ id: 'tp1', ...body }));
    state.apply({ type: 'upsert', entity: 'alarm', data: alarm('a1', { taskId: 'x', kind: 'before_eta', offsetMs: 600_000 }) });
    await actions.saveAsTemplate('x');
    expect(api.templates.create).toHaveBeenCalledWith(templateBody(state.tasksById.get('x')!, state.alarmsByTask.get('x')));
    expect((api.templates.create as ReturnType<typeof vi.fn>).mock.calls[0][0].defaults.alarms).toEqual([
      { kind: 'before_eta', offsetMs: 600_000, repeatEveryMs: null },
    ]);
    expect(state.templates.map((t) => t.id)).toEqual(['tp1']);
    expect(state.snack?.message).toBe('Saved Task x as a template');
  });
});

describe('restore (a search result in the archive or trash)', () => {
  const iso = (min: number) => new Date(NOW + min * 60_000).toISOString();
  const passport = (over: Partial<Task> = {}) =>
    task('old', { title: 'Renew the passport', boardId: 'home', status: 'landed', landedAt: iso(-90), archivedAt: iso(-60), version: 3, ...over });

  it('brings back a task that isn’t loaded: the server restores it and it goes on its board', async () => {
    tasksApi.restore.mockImplementation(async () => task('old', { title: 'Renew the passport', boardId: 'home', version: 4 }));
    await actions.restore('old', passport());
    expect(tasksApi.restore).toHaveBeenCalledWith('old');
    expect(state.tasksById.get('old')).toMatchObject({ boardId: 'home', archivedAt: null, trashedAt: null, version: 4 });
    expect(state.boardView('home', NOW).active.map((t) => t.id)).toContain('old');
    expect(state.snack?.parts).toEqual([{ strong: 'Renew the passport' }, ' restored to Home']);
  });

  it('a trashed task that was archived goes back to the Archive, and says so', async () => {
    // Cleanup moves the archive on to the trash: restoring is one step back, and its archive time starts over
    tasksApi.restore.mockImplementation(async () => passport({ archivedAt: iso(0), version: 5 }));
    await actions.restore('old', passport({ trashedAt: iso(-10), version: 4 }));
    expect(state.tasksById.get('old')).toMatchObject({ archivedAt: iso(0), trashedAt: null, version: 5 });
    expect(state.boardView('home', NOW).active.map((t) => t.id)).not.toContain('old');
    expect(state.snack?.parts).toEqual([{ strong: 'Renew the passport' }, ' restored to the Archive']);
  });

  it('a loaded trashed task goes back at once, and the server’s copy replaces it', async () => {
    state.tasksById.get('x')!.trashedAt = new Date(NOW).toISOString();
    tasksApi.restore.mockImplementation(async () => task('x', { manualRank: 'a1', version: 3 }));
    const done = actions.restore('x');
    expect(state.tasksById.get('x')!.trashedAt).toBeNull();
    await done;
    expect(state.tasksById.get('x')!.version).toBe(3);
    expect(state.snack?.parts).toEqual([{ strong: 'Task x' }, ' restored to Operations']);
  });

  it('a loaded task in the trash from the archive goes back to the Archive, its time there from now', async () => {
    Object.assign(state.tasksById.get('x')!, { status: 'landed', landedAt: iso(-90), archivedAt: iso(-60), trashedAt: iso(-5) });
    tasksApi.restore.mockImplementation(async () => task('x', { status: 'landed', landedAt: iso(-90), archivedAt: iso(0), version: 2 }));
    const done = actions.restore('x');
    expect(state.tasksById.get('x')).toMatchObject({ status: 'landed', archivedAt: iso(0), trashedAt: null });
    await done;
    expect(state.snack?.parts).toEqual([{ strong: 'Task x' }, ' restored to the Archive']);
  });

  it('Undo puts a task restored from the trash back there, as it was', async () => {
    state.tasksById.get('x')!.trashedAt = iso(-5);
    tasksApi.restore.mockImplementation(async () => task('x', { manualRank: 'a1', version: 3 }));
    tasksApi.patch.mockImplementation(async (_id, p) => task('x', { manualRank: 'a1', trashedAt: (p as Task).trashedAt, version: 4 }));
    await actions.restore('x');
    expect(state.snack?.action?.label).toBe('Undo');

    state.snack!.action!.run();
    expect(state.tasksById.get('x')!.trashedAt).toBe(iso(-5));
    await flush();
    // Its own time in the trash, not a new one: the trash empties by it
    expect(tasksApi.patch).toHaveBeenCalledWith('x', { trashedAt: iso(-5), version: 3 });
    expect(tasksApi.trash).not.toHaveBeenCalled();
    expect(state.tasksById.get('x')).toMatchObject({ trashedAt: iso(-5), version: 4 });
  });

  it('Undo puts a task restored from the archive back there, landed as it was', async () => {
    tasksApi.restore.mockImplementation(async () => task('old', { title: 'Renew the passport', boardId: 'home', version: 4 }));
    tasksApi.patch.mockImplementation(async (_id, p) => passport({ ...(p as Partial<Task>), version: 5 }));
    await actions.restore('old', passport());

    state.snack!.action!.run();
    expect(state.tasksById.get('old')).toMatchObject({ status: 'landed', landedAt: iso(-90), archivedAt: iso(-60) });
    expect(state.boardView('home', NOW).active.map((t) => t.id)).not.toContain('old');
    await flush();
    expect(tasksApi.patch).toHaveBeenCalledWith('old', { archivedAt: iso(-60), landedAt: iso(-90), status: 'landed', version: 4 });
    expect(state.tasksById.get('old')!.version).toBe(5);
  });

  it('Undo of an archive-to-archive restore puts it back in the trash with both its old stamps', async () => {
    tasksApi.restore.mockImplementation(async () => passport({ archivedAt: iso(0), version: 5 }));
    tasksApi.patch.mockImplementation(async (_id, p) => passport({ ...(p as Partial<Task>), version: 6 }));
    await actions.restore('old', passport({ trashedAt: iso(-10), version: 4 }));

    state.snack!.action!.run();
    expect(state.tasksById.get('old')).toMatchObject({ archivedAt: iso(-60), trashedAt: iso(-10) });
    await flush();
    // The restore started its archive time over; Undo puts back the one it had, so cleanup goes by it again
    expect(tasksApi.patch).toHaveBeenCalledWith('old', { trashedAt: iso(-10), archivedAt: iso(-60), version: 5 });
    expect(state.tasksById.get('old')).toMatchObject({ archivedAt: iso(-60), trashedAt: iso(-10) });
  });

  it('Undo of a loaded archive-to-archive restore puts back both stamps too', async () => {
    Object.assign(state.tasksById.get('x')!, { status: 'landed', landedAt: iso(-90), archivedAt: iso(-60), trashedAt: iso(-5) });
    tasksApi.restore.mockImplementation(async () => task('x', { status: 'landed', landedAt: iso(-90), archivedAt: iso(0), version: 2 }));
    tasksApi.patch.mockImplementation(async (_id, p) => task('x', { status: 'landed', landedAt: iso(-90), ...(p as Partial<Task>), version: 3 }));
    await actions.restore('x');

    state.snack!.action!.run();
    await flush();
    expect(tasksApi.patch).toHaveBeenCalledWith('x', { trashedAt: iso(-5), archivedAt: iso(-60), version: 2 });
    expect(state.tasksById.get('x')).toMatchObject({ archivedAt: iso(-60), trashedAt: iso(-5), version: 3 });
  });

  it('says so when the server refuses', async () => {
    tasksApi.restore.mockRejectedValueOnce(new ApiError(404, 'not_found'));
    await actions.restore('old', passport());
    expect(state.tasksById.has('old')).toBe(false);
    expect(state.snack?.message).toBeTruthy();
    expect(state.snack?.action).toBeFalsy();
  });
});
