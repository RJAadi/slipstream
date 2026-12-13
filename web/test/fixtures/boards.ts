/**
 * Boards, tasks, sectors and fields for the tests. `boardsBootstrap` is the
 * drag and drop and sort tests' set: Operations sorts by ETA (a 10 min, b 20,
 * c 30) while its ranks run the other way (c a0, b a1, a a2), so no rank order
 * matches what it shows; Home is manual (m1 < m2 < m3); Finance is a standby
 * board.
 */
import { DEFAULT_SETTINGS, type Board, type Bootstrap, type FieldDef, type Sector, type Task } from '@slipstream/shared';

export const NOW = Date.parse('2026-12-13T14:30:00Z');

export const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

export function board(id: string, name: string, over: Partial<Board> = {}): Board {
  return {
    id, owner: 'test', createdAt: '', updatedAt: '', version: 1, name, code: null, position: 0, placement: 'main',
    sortMode: 'manual', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
    notifyAtEta: null, ...over,
  };
}

export function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id, boardId: 'ops', title: `Task ${id}`, sectorId: null, link: null, notes: null, eta: null, etaMode: 'eta',
    timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo', pinned: false,
    holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null, trashedAt: null,
    values: {}, checklist: [], repeat: null, repeatParentId: null, timeTracked: { runningSince: null, accumulatedMs: 0 },
    owner: 'test', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: 1, ...over,
  };
}

export function sector(id: string, name: string, over: Partial<Sector> = {}): Sector {
  return { id, name, color: 'teal', icon: null, position: 0, owner: 'test', createdAt: '', updatedAt: '', version: 1, ...over };
}

/** A field of `type`; select and multiselect take their options as `[id, label]` pairs. */
export function field(id: string, type: FieldDef['type'], options: [string, string][] = []): FieldDef {
  return {
    id, key: id, label: id, type, config: options.length ? { options: options.map(([oid, label]) => ({ id: oid, label, color: 'blue' })) } : {},
    builtin: false, enabled: true, position: 0, owner: 'test', createdAt: '', updatedAt: '', version: 1,
  };
}

export function boardsBootstrap(): Bootstrap {
  return {
    serverTime: new Date(NOW).toISOString(), serverTimeZone: 'UTC', version: '0.1.0',
    boards: [
      board('ops', 'Operations', { sortMode: 'eta' }),
      board('home', 'Home', { sortMode: 'manual' }),
      board('fin', 'Finance', { sortMode: 'eta', placement: 'standby' }),
    ],
    sectors: [], fields: [],
    tasks: [
      task('c', { eta: at(30), manualRank: 'a0' }),
      task('a', { eta: at(10), manualRank: 'a2' }),
      task('b', { eta: at(20), manualRank: 'a1' }),
      task('m1', { boardId: 'home', manualRank: 'a1' }),
      task('m2', { boardId: 'home', manualRank: 'a2' }),
      task('m3', { boardId: 'home', manualRank: 'a3' }),
    ],
    alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  };
}

/** What the server answers to a manual order: the board manual, the tasks ranked a0, a1… in that order. */
export function manualOrderAnswer(state: { tasksById: Map<string, Task>; boards: Board[] }, boardId: string, ids: string[]) {
  return {
    board: { ...state.boards.find((b) => b.id === boardId)!, sortMode: 'manual' as const, version: 2 },
    tasks: ids.map((id, i) => ({ ...state.tasksById.get(id)!, manualRank: `a${i}`, version: 2 })),
  };
}
