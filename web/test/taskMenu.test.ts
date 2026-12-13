import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Board, type Task } from '@slipstream/shared';
import { AppState } from '../src/lib/state.svelte.ts';
import type { TaskActions } from '../src/lib/actions.ts';
import type { MenuEntry } from '../src/ui/Menu.svelte';
import { taskMenu } from '../src/menu/taskMenu.ts';

const NOW = Date.parse('2026-12-13T14:30:00Z');

function board(id: string, name: string, placement: Board['placement'], position: number, code: string | null = null): Board {
  return {
    id, owner: 'test', createdAt: '', updatedAt: '', version: 1, name, code, position, placement,
    sortMode: 'blend', faceFields: [], cardFields: [], overdueFirst: true, landedLingerMs: null, dueSoonWindowMs: null,
    notifyAtEta: null,
  };
}

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1', boardId: 'ops', title: 'Renew infra certificates', sectorId: null, link: null, notes: null, eta: null,
    etaMode: 'eta', timerDurationMs: null, dueSoonWindowMs: null, notifyAtEta: null, priority: 1, status: 'todo',
    pinned: false, holdUntil: null, manualRank: 'a0', ackLevel: 0, ackAt: null, landedAt: null, archivedAt: null,
    trashedAt: null, values: {}, checklist: [], repeat: null, repeatParentId: null,
    timeTracked: { runningSince: null, accumulatedMs: 0 }, owner: 'test', createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z', version: 1, ...over,
  };
}

function setup(t: Task, timeZone: string | null = null) {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.display.timeZone = timeZone;
  const state = new AppState({
    serverTime: new Date(NOW).toISOString(), serverTimeZone: 'UTC', version: '0.1.0',
    boards: [
      board('home', 'Home', 'main', 1, 'HOM'),
      board('fin', 'Finance', 'standby', 1),
      board('ops', 'Operations', 'main', 0, 'OPS'),
      board('trv', 'Travel', 'standby', 0, 'TRV'),
      board('lrn', 'Learning', 'main', 2),
    ],
    sectors: [], fields: [], tasks: [t], alarms: [], templates: [], channels: [], settings, notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  });
  const actions = {
    land: vi.fn(), start: vi.fn(), toDo: vi.fn(), hold: vi.fn(), unhold: vi.fn(), move: vi.fn(), priority: vi.fn(),
    pin: vi.fn(), ack: vi.fn(), duplicate: vi.fn(), saveAsTemplate: vi.fn(), trash: vi.fn(), restore: vi.fn(),
  } satisfies Record<keyof TaskActions, unknown>;
  const pickTime = vi.fn();
  const entries = () => taskMenu(state.tasksById.get(t.id)!, state, { now: NOW, actions: actions as unknown as TaskActions, pickTime });
  return { state, actions, pickTime, entries };
}

type Item = Extract<MenuEntry, { kind: 'item' }>;
const items = (entries: MenuEntry[]) => entries.filter((e): e is Item => e.kind === 'item');
const labels = (entries: MenuEntry[]) => items(entries).map((e) => e.label);
const item = (entries: MenuEntry[], label: string) => items(entries).find((e) => e.label === label)!;

describe('the task context menu', () => {
  it('lists the task actions in order, under the task’s name', () => {
    const { entries } = setup(task());
    const list = entries();
    expect(list[0]).toEqual({ kind: 'header', text: 'Renew infra certificates', sub: 'Operations · Normal priority' });
    expect(labels(list)).toEqual([
      'Land', 'In progress', 'Hold', 'Move to…', 'Priority', 'Pin', 'Duplicate', 'Save as template', 'Move to trash',
    ]);
    expect(item(list, 'Land').hint).toBe('L');
    expect(item(list, 'Pin').hint).toBe('P');
    expect(item(list, 'Move to trash').danger).toBe(true);
  });

  it('acknowledge only when pulsing', () => {
    // Overdue (raw level 3) and not acknowledged: pulsing
    const overdue = setup(task({ eta: new Date(NOW - 12 * 60_000).toISOString() }));
    const ack = item(overdue.entries(), 'Acknowledge');
    expect(ack).toBeDefined();
    expect(ack.hint).toBe('A');
    ack.onselect!();
    expect(overdue.actions.ack).toHaveBeenCalledWith('t1');

    // Acknowledged at that level: a static marker, nothing left to acknowledge
    expect(labels(setup(task({ eta: new Date(NOW - 12 * 60_000).toISOString(), ackLevel: 3 })).entries())).not.toContain('Acknowledge');
    // No attention at all
    expect(labels(setup(task({ eta: new Date(NOW + 3 * 3_600_000).toISOString() })).entries())).not.toContain('Acknowledge');
    // Overdue after being acknowledged while only due soon: it pulses again
    expect(labels(setup(task({ eta: new Date(NOW - 60_000).toISOString(), ackLevel: 1 })).entries())).toContain('Acknowledge');
  });

  it('move lists other boards', () => {
    const { entries, actions } = setup(task());
    const move = item(entries(), 'Move to…');
    expect(move.submenu).toBeDefined();
    const sub = move.submenu!;
    // Every board but the task’s own, main boards first, each group in position order
    expect(sub).toEqual([
      { kind: 'header', text: 'Boards', caption: true },
      expect.objectContaining({ kind: 'item', label: 'Home' }),
      expect.objectContaining({ kind: 'item', label: 'Learning' }),
      { kind: 'separator' },
      { kind: 'header', text: 'Standby', caption: true },
      expect.objectContaining({ kind: 'item', label: 'Travel', ariaLabel: 'Travel (standby)' }),
      expect.objectContaining({ kind: 'item', label: 'Finance', ariaLabel: 'Finance (standby)' }),
    ]);
    expect(labels(sub)).not.toContain('Operations');
    item(sub, 'Travel').onselect!();
    expect(actions.move).toHaveBeenCalledWith('t1', 'trv');
  });

  it('shows each board’s code at the end of its row, when it has one', () => {
    const sub = item(setup(task()).entries(), 'Move to…').submenu!;
    expect(items(sub).map((e) => [e.label, e.hint])).toEqual([
      ['Home', 'HOM'],
      ['Learning', undefined],
      ['Travel', 'TRV'],
      ['Finance', undefined],
    ]);
  });

  it('gives every item a stable id, the same whatever its label says now', () => {
    const ids = (entries: MenuEntry[]): string[] =>
      items(entries).flatMap((e) => [e.id!, ...(e.submenu ? ids(e.submenu) : [])]);
    const plain = setup(task()).entries();
    const all = ids(plain);
    expect(all.every(Boolean)).toBe(true);
    expect(new Set(all).size).toBe(all.length);
    // Pin/Unpin and In progress/Back to To do are the same item either way
    const other = setup(task({ pinned: true, status: 'in_progress' })).entries();
    expect(item(other, 'Unpin').id).toBe(item(plain, 'Pin').id);
    expect(item(other, 'Back to To do').id).toBe(item(plain, 'In progress').id);
    expect(item(plain, 'Duplicate').id).toBe('duplicate');
  });

  it('holds for 15 min, 1 h, until tomorrow 09:00 in the display zone, or a picked time', () => {
    const { entries, actions, pickTime } = setup(task(), 'Europe/Amsterdam');
    const sub = item(entries(), 'Hold').submenu!;
    expect(labels(sub)).toEqual(['15 min', '1 h', 'Tomorrow 09:00', 'Pick time…']);
    expect(item(sub, '1 h').hint).toBe('H');
    item(sub, '15 min').onselect!();
    item(sub, '1 h').onselect!();
    item(sub, 'Tomorrow 09:00').onselect!();
    expect(actions.hold.mock.calls).toEqual([
      ['t1', NOW + 15 * 60_000],
      ['t1', NOW + 3_600_000],
      // 09:00 in Amsterdam (UTC+1 in December) on 14 December
      ['t1', Date.parse('2026-12-14T08:00:00Z')],
    ]);
    item(sub, 'Pick time…').onselect!();
    expect(pickTime).toHaveBeenCalled();

    // A held task can stop holding from the same submenu
    const held = setup(task({ holdUntil: new Date(NOW + 3_600_000).toISOString() }));
    const heldSub = item(held.entries(), 'Hold').submenu!;
    expect(labels(heldSub)[0]).toBe('Stop holding');
    item(heldSub, 'Stop holding').onselect!();
    expect(held.actions.unhold).toHaveBeenCalledWith('t1');
  });

  it('sets priority, pins and goes back to To do from the menu', () => {
    const { entries, actions } = setup(task({ priority: 2, pinned: true, status: 'in_progress' }));
    const pri = item(entries(), 'Priority').submenu!;
    expect(pri.map((e) => (e.kind === 'item' ? [e.label, e.checked, e.hint] : e.kind))).toEqual([
      ['Low', false, '1'],
      ['Normal', false, '2'],
      ['High', true, '3'],
      ['Urgent', false, '4'],
    ]);
    item(pri, 'Urgent').onselect!();
    expect(actions.priority).toHaveBeenCalledWith('t1', 3);
    item(entries(), 'Unpin').onselect!();
    expect(actions.pin).toHaveBeenCalledWith('t1', false);
    item(entries(), 'Back to To do').onselect!();
    expect(actions.toDo).toHaveBeenCalledWith('t1');
  });

  it('a landed task can’t land, start or pin again', () => {
    const { entries } = setup(task({ status: 'landed', landedAt: new Date(NOW - 60_000).toISOString() }));
    const list = entries();
    expect(item(list, 'Land').disabled).toBe(true);
    expect(item(list, 'In progress').disabled).toBe(true);
    expect(item(list, 'Pin').disabled).toBe(true);
    expect(item(list, 'Move to trash').disabled).toBeFalsy();
  });
});
