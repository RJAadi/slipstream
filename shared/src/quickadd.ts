import { TZDate } from '@date-fns/tz';
import { addDays, addWeeks, addMonths, startOfDay } from 'date-fns';
import type { Id, ISO, Priority, Sector, Board } from './types.ts';
import { TIMER_MAX_MS } from './schemas.ts';

export interface QuickAddToken {
  kind: 'eta' | 'timer' | 'priority' | 'sector' | 'board';
  text: string;
  start: number;
  end: number;
}

export interface QuickAddResult {
  title: string;
  eta: ISO | null;
  etaMode: 'eta' | 'timer';
  timerDurationMs: number | null;
  priority: Priority | null;
  sectorId: Id | null;
  boardId: Id | null;
  tokens: QuickAddToken[];
}

interface ParseContext {
  now: number;
  tz: string;
  sectors: Pick<Sector, 'id' | 'name'>[];
  boards: Pick<Board, 'id' | 'name' | 'code'>[];
}

const WEEKDAY_NAMES: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

export function parseQuickAdd(input: string, ctx: ParseContext): QuickAddResult {
  let priority: Priority | null = null;
  let sectorId: Id | null = null;
  let boardId: Id | null = null;

  // Track all matches with their positions
  interface Match {
    kind: 'eta' | 'timer' | 'priority' | 'sector' | 'board';
    text: string;
    start: number;
    end: number;
    etaValue?: ISO;
    timerValue?: { eta: ISO; durationMs: number };
  }
  const matches: Match[] = [];

  // Priority patterns (must come before weekday to avoid matching !!)
  {
    const regex = /(?:!!!|!!|!low|!)(?!\w)/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const text = match[0].toLowerCase();
      if (text === '!low') {
        priority = 0;
      } else if (text === '!') {
        priority = 2; // High
      } else if (text === '!!' || text === '!!!') {
        priority = 3; // Urgent
      }
      matches.push({
        kind: 'priority',
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  // ETA: @HH:MM
  {
    const regex = /@(\d{1,2}):(\d{2})\b/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const hour = parseInt(match[1], 10);
      const minute = parseInt(match[2], 10);
      if (!isValidTime(hour, minute)) continue;
      const etaValue = resolveTime(ctx.now, ctx.tz, hour, minute);
      matches.push({
        kind: 'eta',
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
        etaValue,
      });
    }
  }

  // ETA: @tomorrow [HH:MM]
  {
    const regex = /@tomorrow(?:\s+(\d{1,2}):(\d{2}))?\b/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const hour = match[1] ? parseInt(match[1], 10) : 9;
      const minute = match[2] ? parseInt(match[2], 10) : 0;
      if (!isValidTime(hour, minute)) continue;
      const nowDate = new TZDate(ctx.now, ctx.tz);
      const tomorrow = addDays(nowDate, 1);
      const result = new TZDate(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), hour, minute, 0, 0, ctx.tz);
      const etaValue = toUTCISO(result);
      matches.push({
        kind: 'eta',
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
        etaValue,
      });
    }
  }

  // ETA: @weekday [HH:MM] or @YYYY-MM-DD [HH:MM]
  {
    const regex = /@([a-z0-9-]+)(?:\s+(\d{1,2}):(\d{2}))?\b/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const first = match[1].toLowerCase();
      const hour = match[2] ? parseInt(match[2], 10) : 9;
      const minute = match[3] ? parseInt(match[3], 10) : 0;
      if (!isValidTime(hour, minute)) continue;

      // Try date format YYYY-MM-DD
      if (/^\d{4}-\d{2}-\d{2}$/.test(match[1])) {
        const [year, month, day] = match[1].split('-').map((n) => parseInt(n, 10));
        if (!isValidDate(year, month, day)) continue;
        const result = new TZDate(year, month - 1, day, hour, minute, 0, 0, ctx.tz);
        const etaValue = toUTCISO(result);
        matches.push({
          kind: 'eta',
          text: match[0],
          start: match.index,
          end: match.index + match[0].length,
          etaValue,
        });
        continue;
      }

      // Try weekday name
      if (first in WEEKDAY_NAMES) {
        const targetDay = WEEKDAY_NAMES[first];
        const nowDate = new TZDate(ctx.now, ctx.tz);
        const currentDay = nowDate.getDay();
        let daysToAdd = targetDay - currentDay;
        if (daysToAdd <= 0) {
          daysToAdd += 7;
        }
        const targetDate = addDays(nowDate, daysToAdd);
        const result = new TZDate(
          targetDate.getFullYear(),
          targetDate.getMonth(),
          targetDate.getDate(),
          hour,
          minute,
          0,
          0,
          ctx.tz
        );
        const etaValue = toUTCISO(result);
        matches.push({
          kind: 'eta',
          text: match[0],
          start: match.index,
          end: match.index + match[0].length,
          etaValue,
        });
      }
    }
  }

  // Timer: +1h30m, +45m, +2h, +3d
  {
    const regex = /\+(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?\b/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      // Must have at least one component
      if (!match[1] && !match[2] && !match[3]) {
        continue;
      }
      const days = match[1] ? parseInt(match[1], 10) : 0;
      const hours = match[2] ? parseInt(match[2], 10) : 0;
      const minutes = match[3] ? parseInt(match[3], 10) : 0;
      const durationMs = (days * 24 * 60 + hours * 60 + minutes) * 60 * 1000;
      // Longer than the longest timer (or than a date can be) is not a token, as with times and dates
      if (durationMs > TIMER_MAX_MS) continue;
      const etaValue = new Date(ctx.now + durationMs).toISOString();

      matches.push({
        kind: 'timer',
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
        timerValue: { eta: etaValue, durationMs },
      });
    }
  }

  // Sector: #name
  {
    const regex = /#([\w-]+)/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const searchTerm = match[1].toLowerCase().replace(/-/g, ' ');
      const matchedSector = ctx.sectors.find((s) =>
        s.name.toLowerCase().startsWith(searchTerm)
      );
      if (matchedSector) {
        sectorId = matchedSector.id;
        matches.push({
          kind: 'sector',
          text: match[0],
          start: match.index,
          end: match.index + match[0].length,
        });
      }
    }
  }

  // Board: >code or >name
  {
    const regex = />([\w-]+)/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) !== null) {
      const searchTerm = match[1].toLowerCase();
      // Try exact code match first
      let matchedBoard = ctx.boards.find(
        (b) => b.code && b.code.toLowerCase() === searchTerm
      );
      // Then try name prefix match
      if (!matchedBoard) {
        matchedBoard = ctx.boards.find((b) =>
          b.name.toLowerCase().startsWith(searchTerm)
        );
      }
      if (matchedBoard) {
        boardId = matchedBoard.id;
        matches.push({
          kind: 'board',
          text: match[0],
          start: match.index,
          end: match.index + match[0].length,
        });
      }
    }
  }

  // Determine which eta/timer token wins (last one by position)
  let eta: ISO | null = null;
  let etaMode: 'eta' | 'timer' = 'eta';
  let timerDurationMs: number | null = null;

  const etaTimerMatches = matches.filter((m) => m.kind === 'eta' || m.kind === 'timer');
  if (etaTimerMatches.length > 0) {
    // Sort by position to find the last one
    etaTimerMatches.sort((a, b) => a.start - b.start);
    const lastEtaTimer = etaTimerMatches[etaTimerMatches.length - 1];

    // The earlier ones are not tokens: they stay in the title as typed, so nothing typed is dropped unseen
    for (const earlier of etaTimerMatches.slice(0, -1)) matches.splice(matches.indexOf(earlier), 1);

    if (lastEtaTimer.kind === 'eta' && lastEtaTimer.etaValue) {
      eta = lastEtaTimer.etaValue;
      etaMode = 'eta';
    } else if (lastEtaTimer.kind === 'timer' && lastEtaTimer.timerValue) {
      eta = lastEtaTimer.timerValue.eta;
      timerDurationMs = lastEtaTimer.timerValue.durationMs;
      etaMode = 'timer';
    }
  }

  // Sort matches by position (reverse order for removal)
  matches.sort((a, b) => b.start - a.start);

  // Remove tokens from title (in reverse order to preserve indices)
  let title = input;
  for (const match of matches) {
    title = title.slice(0, match.start) + title.slice(match.end);
  }

  // Collapse whitespace and trim
  title = title.replace(/\s+/g, ' ').trim();

  // Sort matches back to original order for tokens array
  matches.sort((a, b) => a.start - b.start);

  // Convert matches to tokens
  const tokens: QuickAddToken[] = matches.map((m) => ({
    kind: m.kind,
    text: m.text,
    start: m.start,
    end: m.end,
  }));

  return {
    title,
    eta,
    etaMode,
    timerDurationMs,
    priority,
    sectorId,
    boardId,
    tokens,
  };
}

/**
 * A 24-hour time of day: hour 0 to 23, minute 0 to 59. Anything else would
 * roll over (25:70 to 02:10 the next day), so the text isn't a token.
 */
function isValidTime(hour: number, minute: number): boolean {
  return hour <= 23 && minute <= 59;
}

/** A date that exists: month 1 to 12 and a day in that month (29 February in leap years only). */
function isValidDate(year: number, month: number, day: number): boolean {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth;
}

function resolveTime(now: number, tz: string, hour: number, minute: number): ISO {
  const nowDate = new TZDate(now, tz);
  const todayAtTime = new TZDate(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    hour,
    minute,
    0,
    0,
    tz
  );

  // If the time is in the past today, roll to tomorrow
  if (todayAtTime.getTime() <= now) {
    const tomorrow = addDays(todayAtTime, 1);
    return toUTCISO(tomorrow);
  }

  return toUTCISO(todayAtTime);
}

function toUTCISO(date: TZDate): ISO {
  // Convert to UTC ISO string
  return new Date(date.getTime()).toISOString();
}
