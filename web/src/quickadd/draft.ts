/**
 * The task quick add makes from its one line: the parsed tokens over the chosen
 * template's defaults, on the board they name, and the chips that show it.
 *
 * - The board: a `>board` token, else the template's board, else the board it
 *   was opened from, else the default board (Settings → Behaviour), else the
 *   first main board.
 * - The title: the typed words, else the template's title pattern, else its name.
 * - Typed tokens win over the template's values.
 */

import { formatClock, parseQuickAdd, type Board, type Id, type Priority, type Sector, type Settings, type Template } from '@slipstream/shared';
import type { AlarmInput } from '../lib/api.ts';
import { sectorLook } from '../board/sector.ts';
import { whenShort, type ClockOpts } from '../board/when.ts';
import { newTaskBoard } from '../card/edits.ts';
import { dayDiff, shortDate } from '../card/format.ts';
import type { NewTaskDraft } from '../card/open.svelte.ts';

export type ChipKind = 'eta' | 'timer' | 'priority' | 'sector' | 'alarms' | 'checklist' | 'board';

export interface QuickChip {
  kind: ChipKind;
  label: string;
  icon: string;
  /** Typed in the line, taken from the template, or (the board) where it was opened or the default. */
  from: 'typed' | 'template' | 'default';
  /** A priority chip's priority, for its colour. */
  priority?: Priority;
  /** A sector chip's colour set. */
  colorSet?: string;
}

export interface QuickContext {
  now: number;
  clock: ClockOpts;
  boards: Board[];
  sectors: Sector[];
  settings: Settings;
  template: Template | null;
  /** The board quick add was opened from (the focused strip's), if any. */
  boardId: Id | null;
}

export interface Quick {
  title: string;
  /** The new task as the full form takes it; `boardId` is null only when there are no boards. */
  draft: Omit<NewTaskDraft, 'boardId' | 'alarms'> & { boardId: Id | null; alarms: AlarmInput[] };
  chips: QuickChip[];
}

const PRIORITY_NAMES = ['Low', 'Normal', 'High', 'Urgent'] as const;
const PRIORITY_ICONS = ['arrow_downward', '', 'keyboard_double_arrow_up', 'priority_high'] as const;

/** What a screen reader hears before each chip's words. */
export const CHIP_KIND_WORDS: Record<ChipKind, string> = {
  eta: 'ETA',
  timer: 'Timer',
  priority: 'Priority',
  sector: 'Sector',
  alarms: 'Alarms',
  checklist: 'Checklist',
  board: 'Board',
};

/** An ETA as its chip shows it: "Today 16:00", "Fri 15:30" within the week, else "Fri 25 Dec 09:00". */
export function etaLabel(eta: number, now: number, clock: ClockOpts): string {
  const days = dayDiff(eta, now, clock.tz);
  if (days === 0) return `Today ${formatClock(eta, clock)}`;
  if (days > 0 && days < 7) return whenShort(eta, now, clock);
  return `${shortDate(eta, clock.tz)} ${formatClock(eta, clock)}`;
}

/** A timer as its chip shows it, the way it is typed: "45m", "1h 30m", "3d 2h". */
export function timerLabel(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const parts = [
    [Math.floor(minutes / 1440), 'd'],
    [Math.floor((minutes % 1440) / 60), 'h'],
    [minutes % 60, 'm'],
  ] as const;
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n}${unit}`).join(' ') || '0m';
}

/**
 * What a new task starts with from a template. An absolute ETA, a hold, and the
 * landed, archived, acknowledged and ranking state are never copied; a timer is.
 */
export function templateDraft(t: Template): Partial<NewTaskDraft> & { alarms: AlarmInput[] } {
  const d = t.defaults;
  const out: Partial<NewTaskDraft> = {};
  if (d.sectorId !== undefined) out.sectorId = d.sectorId;
  if (d.link !== undefined) out.link = d.link;
  if (d.notes !== undefined) out.notes = d.notes;
  if (d.priority !== undefined) out.priority = d.priority;
  if (d.pinned !== undefined) out.pinned = d.pinned;
  if (d.dueSoonWindowMs !== undefined) out.dueSoonWindowMs = d.dueSoonWindowMs;
  if (d.notifyAtEta !== undefined) out.notifyAtEta = d.notifyAtEta;
  if (d.values) out.values = { ...d.values };
  if (d.checklist) out.checklist = d.checklist.map((c) => ({ ...c }));
  if (d.repeat !== undefined) out.repeat = d.repeat;
  if (d.etaMode === 'timer' && d.timerDurationMs) {
    out.etaMode = 'timer';
    out.timerDurationMs = d.timerDurationMs;
  }
  const alarms = (d.alarms ?? []).flatMap((a): AlarmInput[] => {
    if (a.kind === 'before_eta' && typeof a.offsetMs === 'number') {
      return [{ kind: 'before_eta', offsetMs: a.offsetMs, repeatEveryMs: a.repeatEveryMs ?? null }];
    }
    if (a.kind === 'at' && a.at) return [{ kind: 'at', at: a.at, repeatEveryMs: a.repeatEveryMs ?? null }];
    return [];
  });
  return { ...out, alarms };
}

export function quickDraft(text: string, ctx: QuickContext): Quick {
  const { template } = ctx;
  const parsed = parseQuickAdd(text, { now: ctx.now, tz: ctx.clock.tz, sectors: ctx.sectors, boards: ctx.boards });
  const typed = new Set(parsed.tokens.map((t) => t.kind));
  const base = template ? templateDraft(template) : { alarms: [] as AlarmInput[] };

  const exists = (id: Id | null | undefined): id is Id => !!id && ctx.boards.some((b) => b.id === id);
  const fromTemplate = [template?.boardId, template?.defaults.boardId].find(exists);
  const chosen = exists(parsed.boardId) ? parsed.boardId : (fromTemplate ?? (exists(ctx.boardId) ? ctx.boardId : undefined));
  const boardId = newTaskBoard(chosen, ctx.boards, ctx.settings);

  const title = parsed.title || template?.titlePattern?.trim() || template?.name || '';
  const draft: Quick['draft'] = { ...base, title, boardId };
  if (typed.has('eta') || typed.has('timer')) {
    draft.eta = parsed.eta;
    draft.etaMode = parsed.etaMode;
    draft.timerDurationMs = parsed.timerDurationMs;
  }
  if (parsed.priority !== null) draft.priority = parsed.priority;
  if (parsed.sectorId) draft.sectorId = parsed.sectorId;

  const source = (kind: 'eta' | 'timer' | 'priority' | 'sector' | 'board') => (typed.has(kind) ? 'typed' : 'template');
  const chips: QuickChip[] = [];
  if (draft.etaMode === 'timer' && draft.timerDurationMs) {
    chips.push({ kind: 'timer', label: timerLabel(draft.timerDurationMs), icon: 'timer', from: source('timer') });
  } else if (draft.eta) {
    chips.push({ kind: 'eta', label: etaLabel(Date.parse(draft.eta), ctx.now, ctx.clock), icon: 'schedule', from: 'typed' });
  }
  // Normal shows nothing, as on a strip
  if (draft.priority !== undefined && draft.priority !== 1) {
    const p = draft.priority;
    chips.push({ kind: 'priority', label: PRIORITY_NAMES[p], icon: PRIORITY_ICONS[p], from: source('priority'), priority: p });
  }
  const sector = draft.sectorId ? ctx.sectors.find((s) => s.id === draft.sectorId) : undefined;
  if (sector) {
    const look = sectorLook(sector);
    chips.push({ kind: 'sector', label: sector.name, icon: look.icon, from: source('sector'), colorSet: look.colorSet });
  }
  if (draft.alarms.length) {
    const n = draft.alarms.length;
    chips.push({ kind: 'alarms', label: n === 1 ? '1 alarm' : `${n} alarms`, icon: 'alarm', from: 'template' });
  }
  if (draft.checklist?.length) {
    const list = draft.checklist;
    chips.push({ kind: 'checklist', label: `${list.filter((c) => c.done).length}/${list.length}`, icon: 'checklist', from: 'template' });
  }
  const board = ctx.boards.find((b) => b.id === boardId);
  if (board) {
    const from = typed.has('board') ? 'typed' : fromTemplate && chosen === fromTemplate ? 'template' : 'default';
    chips.push({ kind: 'board', label: board.name, icon: 'dns', from });
  }

  return { title, draft, chips };
}
