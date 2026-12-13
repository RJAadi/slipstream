import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board, Bootstrap, Settings, Task } from '@slipstream/shared';

type ChecklistItem = Task['checklist'][number];

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as any;
  return { ...actual, api: { tasks: { get: vi.fn(), patch: vi.fn() } } };
});

import { api, ApiError } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { taskChange } from '../src/lib/rebase.ts';
import { createBody, draftTask, errorWords, newTaskBoard, taskEdits } from '../src/card/edits.ts';
import { cleanRule, REPEAT_TIME } from '../src/card/repeat.ts';
import { sortedBy } from '../src/board/sort.ts';

function task(over: Partial<Task> = {}): Task {
  return {
    id: 'task1', boardId: 'board1', title: 'Original', sectorId: null, link: null, notes: null, eta: null,
    etaMode: 'eta', timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo',
    pinned: false, holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null,
    trashedAt: null, values: {}, checklist: [], repeat: null, repeatParentId: null,
    timeTracked: { runningSince: null, accumulatedMs: 0 }, owner: 'test', createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z', version: 1, ...over,
  };
}

const item = (id: string, text: string, done = false): ChecklistItem => ({ id, text, done });

function board(id: string, over: Partial<Board> = {}): Board {
  return {
    id, owner: 'test', createdAt: '', updatedAt: '', version: 1, name: id, code: null, position: 0, placement: 'main',
    sortMode: 'blend', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
    notifyAtEta: null, ...over,
  } as Board;
}

describe('a change replayed onto a newer copy of the task', () => {
  it('touches only the custom values it changed', () => {
    const before = task({ values: { a: 1, gone: true } });
    const change = taskChange(before, { values: { a: 2, b: 'new' } });
    // Meanwhile another tab set x
    const newer = task({ values: { a: 1, gone: true, x: 9 }, version: 2 });
    change(newer);
    expect(newer.values).toEqual({ a: 2, b: 'new', x: 9 });
  });

  it('replays a checklist tick, rename and removal by item, keeping items added elsewhere', () => {
    const before = task({ checklist: [item('1', 'One'), item('2', 'Two'), item('3', 'Three')] });
    const change = taskChange(before, { checklist: [item('1', 'One', true), item('2', 'Two!')] });
    const newer = task({ checklist: [item('1', 'One'), item('2', 'Two'), item('3', 'Three'), item('4', 'Four')] });
    change(newer);
    expect(newer.checklist).toEqual([item('1', 'One', true), item('2', 'Two!'), item('4', 'Four')]);
  });

  it('puts an added item after the one it followed, and replays a move', () => {
    const before = task({ checklist: [item('1', 'One'), item('2', 'Two')] });
    const add = taskChange(before, { checklist: [item('1', 'One'), item('new', 'New'), item('2', 'Two')] });
    const newer = task({ checklist: [item('0', 'Zero'), item('1', 'One'), item('2', 'Two')] });
    add(newer);
    expect(newer.checklist.map((c) => c.id)).toEqual(['0', '1', 'new', '2']);

    const move = taskChange(before, { checklist: [item('2', 'Two'), item('1', 'One')] });
    const other = task({ checklist: [item('1', 'One'), item('2', 'Two'), item('9', 'Nine')] });
    move(other);
    expect(other.checklist.map((c) => c.id)).toEqual(['2', '1', '9']);
  });

  it('sets plain fields as they are', () => {
    const change = taskChange(task(), { title: 'New', priority: 3 });
    const newer = task({ title: 'Elsewhere', notes: 'kept', version: 4 });
    change(newer);
    expect(newer).toMatchObject({ title: 'New', priority: 3, notes: 'kept', version: 4 });
  });
});

describe('card edits against the live state', () => {
  let state: AppState;

  beforeEach(() => {
    state = new AppState({
      serverTime: '', serverTimeZone: 'UTC', version: '0.1.0', boards: [], sectors: [], fields: [], tasks: [], alarms: [], templates: [],
      channels: [], settings: {} as any, notifications: [], auth: { required: false, exposedWithoutPasscode: false },
    } as Bootstrap);
    vi.clearAllMocks();
  });

  it('a change pushed from another tab survives a custom-field edit queued behind one in flight', async () => {
    state.tasks.push(task({ values: {}, version: 1 }));
    const sent: any[] = [];
    const answers: ((t: Task) => void)[] = [];
    vi.mocked(api.tasks.patch).mockImplementation((_id, body) => {
      sent.push(structuredClone(body));
      return new Promise((r) => answers.push(r));
    });
    const edits = taskEdits(state, 'task1', { now: () => 0, level: () => 0 });

    const first = edits.patch({ values: { a: 1 } });
    const second = edits.patch({ values: { a: 1, b: 2 } });
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    // The server took the first edit (v2), then another tab set x (v3), and that arrives first
    state.apply({ type: 'upsert', entity: 'task', data: task({ values: { a: 1, x: 9 }, version: 3 }) });
    expect(state.tasksById.get('task1')?.values).toEqual({ a: 1, b: 2, x: 9 });
    answers[0](task({ values: { a: 1 }, version: 2 }));
    await first;

    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(sent[1]).toEqual({ values: { a: 1, b: 2, x: 9 }, version: 3 });
    answers[1](task({ values: { a: 1, b: 2, x: 9 }, version: 4 }));
    await second;
    expect(state.tasksById.get('task1')).toMatchObject({ values: { a: 1, b: 2, x: 9 }, version: 4 });
  });
});

describe('the new-task form', () => {
  it('sends the due-soon window it was given', () => {
    const t = draftTask({ boardId: 'b', title: 'Rotate keys', dueSoonWindowMs: 45 * 60_000 }, 0);
    expect(createBody(t).dueSoonWindowMs).toBe(45 * 60_000);
  });

  it('files the task on a board that exists: the one asked for, else the default, else the first main board', () => {
    const boards = [
      board('standby', { placement: 'standby', position: 0 }),
      board('second', { position: 2 }),
      board('first', { position: 1 }),
    ];
    const settings = (defaultBoardId: string | null) => ({ behaviour: { defaultBoardId } }) as Settings;
    expect(newTaskBoard('second', boards, settings('first'))).toBe('second');
    expect(newTaskBoard('nope', boards, settings('second'))).toBe('second');
    expect(newTaskBoard(undefined, boards, settings('standby'))).toBe('standby');
    expect(newTaskBoard('nope', boards, settings('gone'))).toBe('first');
    expect(newTaskBoard(undefined, [board('s', { placement: 'standby' })], settings(null))).toBe('s');
    expect(newTaskBoard('x', [], settings(null))).toBeNull();
  });
});

describe('the repeat editor', () => {
  it('saves the time it shows when "At a set time" is ticked and left alone', () => {
    expect(cleanRule({ freq: 'day', interval: 1, anchor: 'eta' }, true).time).toBe(REPEAT_TIME);
    expect(cleanRule({ freq: 'day', interval: 1, anchor: 'eta', time: '07:30' }, true).time).toBe('07:30');
    expect(cleanRule({ freq: 'day', interval: 1, anchor: 'eta', time: '07:30' }, false).time).toBeUndefined();
  });

  it('saves only what the server takes: an interval of 1 to 99 and a real time of day', () => {
    expect(cleanRule({ freq: 'day', interval: 150, anchor: 'eta' }, false).interval).toBe(99);
    expect(cleanRule({ freq: 'day', interval: 0, anchor: 'eta' }, false).interval).toBe(1);
    expect(cleanRule({ freq: 'day', interval: 1, anchor: 'eta', time: '25:99' }, true).time).toBe(REPEAT_TIME);
  });
});

describe('the card header', () => {
  it('names the sort mode as the board’s sort chip does', () => {
    expect(sortedBy('priority')).toBe('sorted by Priority');
    expect(sortedBy('manual')).toBe('sorted by Manual');
    expect(sortedBy('blend')).toBe('sorted by ETA + priority');
    expect(sortedBy('eta')).toBe('sorted by ETA');
  });
});

describe('error words', () => {
  it('names the server’s stable codes as it sends them (code only, or with a not-found message)', () => {
    expect(errorWords(new ApiError(400, 'hold_in_past'))).toBe('Pick a hold time in the future');
    expect(errorWords(new ApiError(400, 'invalid_position'))).toBe('Couldn’t move the task there');
    expect(errorWords(new ApiError(400, 'invalid'))).toBe('That value isn’t valid');
    expect(errorWords(new ApiError(404, 'not_found', undefined, 'Task not found: t1'))).toBe('This task no longer exists');
    expect(errorWords(new ApiError(404, 'not_found', undefined, 'Board not found: b1'))).toBe('That board no longer exists');
    expect(errorWords(new ApiError(404, 'not_found'))).toBe('This task no longer exists');
    // A 400 without a stable code still says what the server said; anything else, the fallback
    expect(errorWords(new ApiError(400, 'error', undefined, 'Before task is on a different board'))).toBe('Before task is on a different board');
    expect(errorWords(new ApiError(500, 'internal_error'))).toBe('Couldn’t save that change');
    expect(errorWords(new Error('offline'), 'Couldn’t add the task')).toBe('Couldn’t add the task');
  });

  it('says in plain words what Settings’ deletes and reorders run into', () => {
    expect(errorWords(new ApiError(400, 'last_main_board'))).toBe('This is the only board on main. Show another board on main first.');
    expect(errorWords(new ApiError(400, 'invalid_move_target'))).toBe('Pick another board for its tasks');
    expect(errorWords(new ApiError(400, 'builtin_field'))).toBe('Built-in fields can’t be deleted. Turn it off to hide it.');
    expect(errorWords(new ApiError(400, 'invalid_order'))).toBe('Couldn’t save the new order');
    expect(errorWords(new ApiError(404, 'not_found', undefined, 'Sector not found: s1'))).toBe('That sector no longer exists');
  });
});
