/**
 * The entries of a task's context menu (spec: Interaction): Land, In progress,
 * Hold ▸, Move to… ▸, Priority ▸, Pin, Acknowledge (only while the task pulses),
 * Duplicate, Save as template and Move to trash. The hints show the keys that
 * do the same on a focused strip.
 */

import type { Board, Priority, Task } from '@slipstream/shared';
import type { TaskActions } from '../lib/actions.ts';
import type { TaskShortcut } from '../lib/keyboard.ts';
import type { AppState } from '../lib/state.svelte.ts';
import { dayAt } from '../lib/zoned.ts';
import { clockOpts } from '../board/when.ts';
import type { MenuEntry } from '../ui/Menu.svelte';

export interface TaskMenuEnv {
  now: number;
  actions: TaskActions;
  /** Open the time picker for "Pick time…". */
  pickTime: () => void;
}

const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'] as const;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Where a task shows on its board right now. */
export function stripPlace(task: Task, now: number): 'active' | 'holding' | 'landed' {
  if (task.landedAt) return 'landed';
  if (task.holdUntil && Date.parse(task.holdUntil) > now) return 'holding';
  return 'active';
}

const byPosition = (a: Board, b: Board) => a.position - b.position;

export function taskMenu(task: Task, state: AppState, env: TaskMenuEnv): MenuEntry[] {
  const { now, actions } = env;
  const id = task.id;
  const place = stripPlace(task, now);
  const board = state.boards.find((b) => b.id === task.boardId);
  const tz = clockOpts(state.settings).tz;
  const tomorrow = dayAt(now, 1, '09:00', tz);

  const hold: MenuEntry[] = [
    ...(place === 'holding'
      ? ([{ kind: 'item', label: 'Stop holding', onselect: () => actions.unhold(id) }, { kind: 'separator' }] as MenuEntry[])
      : []),
    { kind: 'item', label: '15 min', onselect: () => actions.hold(id, now + 15 * MINUTE) },
    { kind: 'item', label: '1 h', hint: 'H', onselect: () => actions.hold(id, now + HOUR) },
    ...(tomorrow !== null
      ? ([{ kind: 'item', label: 'Tomorrow 09:00', onselect: () => actions.hold(id, tomorrow) }] as MenuEntry[])
      : []),
    { kind: 'separator' },
    { kind: 'item', label: 'Pick time…', onselect: env.pickTime },
  ];

  // Every other board, main boards first, each group in position order
  const others = state.boards.filter((b) => b.id !== task.boardId);
  const mains = others.filter((b) => b.placement === 'main').sort(byPosition);
  const standby = others.filter((b) => b.placement === 'standby').sort(byPosition);
  const boardItem = (b: Board): MenuEntry => ({
    kind: 'item',
    label: b.name,
    ...(b.placement === 'standby' && { ariaLabel: `${b.name} (standby)` }),
    onselect: () => actions.move(id, b.id),
  });
  const move: MenuEntry[] = [
    ...(mains.length ? [{ kind: 'header', text: 'Boards', caption: true } as MenuEntry, ...mains.map(boardItem)] : []),
    ...(mains.length && standby.length ? [{ kind: 'separator' } as MenuEntry] : []),
    ...(standby.length ? [{ kind: 'header', text: 'Standby', caption: true } as MenuEntry, ...standby.map(boardItem)] : []),
  ];

  const priority: MenuEntry[] = PRIORITIES.map((label, p) => ({
    kind: 'item',
    label,
    checked: task.priority === p,
    hint: String(p + 1),
    onselect: () => actions.priority(id, p as Priority),
  }));

  const inProgress = task.status === 'in_progress';
  const pulsing = state.attentionOf(task, now).pulsing;

  return [
    {
      kind: 'header',
      text: task.title,
      sub: `${board?.name ?? 'No board'} · ${PRIORITIES[task.priority]} priority`,
    },
    { kind: 'item', label: 'Land', icon: 'check_circle', hint: 'L', disabled: place === 'landed', onselect: () => actions.land(id) },
    {
      kind: 'item',
      label: inProgress ? 'Back to To do' : 'In progress',
      icon: 'play_circle',
      disabled: place === 'landed',
      onselect: () => (inProgress ? actions.toDo(id) : actions.start(id)),
    },
    { kind: 'item', label: 'Hold', icon: 'pause_circle', disabled: place === 'landed', submenu: hold },
    { kind: 'item', label: 'Move to…', icon: 'move_item', disabled: !move.length, submenu: move },
    { kind: 'item', label: 'Priority', icon: 'priority_high', submenu: priority },
    { kind: 'separator' },
    {
      kind: 'item',
      label: task.pinned ? 'Unpin' : 'Pin',
      icon: task.pinned ? 'keep-fill' : 'keep',
      hint: 'P',
      disabled: place !== 'active',
      onselect: () => actions.pin(id, !task.pinned),
    },
    ...(pulsing
      ? ([{ kind: 'item', label: 'Acknowledge', icon: 'done_all', hint: 'A', onselect: () => actions.ack(id) }] as MenuEntry[])
      : []),
    { kind: 'item', label: 'Duplicate', icon: 'content_copy', onselect: () => actions.duplicate(id) },
    { kind: 'item', label: 'Save as template', icon: 'bookmark_add', onselect: () => actions.saveAsTemplate(id) },
    { kind: 'separator' },
    { kind: 'item', label: 'Move to trash', icon: 'delete', hint: 'Del', danger: true, onselect: () => actions.trash(id) },
  ];
}

/**
 * Run a key shortcut on a task, by the same rules as its menu item (Land and
 * Hold not on a landed task, Pin only on the board, Acknowledge only while it
 * pulses). The menu key is the caller's. Returns whether anything was done.
 */
export function taskKey(
  shortcut: Exclude<TaskShortcut, { kind: 'menu' }>,
  task: Task,
  state: AppState,
  env: Pick<TaskMenuEnv, 'now' | 'actions'>
): boolean {
  const { now, actions } = env;
  const place = stripPlace(task, now);
  switch (shortcut.kind) {
    case 'land':
      if (place === 'landed') return false;
      void actions.land(task.id);
      return true;
    case 'hold':
      if (place === 'landed') return false;
      void actions.hold(task.id, now + HOUR);
      return true;
    case 'pin':
      if (place !== 'active') return false;
      void actions.pin(task.id, !task.pinned);
      return true;
    case 'ack':
      if (!state.attentionOf(task, now).pulsing) return false;
      void actions.ack(task.id);
      return true;
    case 'trash':
      void actions.trash(task.id);
      return true;
    case 'priority':
      if (task.priority === shortcut.priority) return false;
      void actions.priority(task.id, shortcut.priority);
      return true;
  }
}
