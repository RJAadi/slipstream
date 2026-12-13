import type { Task, Alarm, Board, Settings, Level } from './types.ts';

/**
 * Compute the effective settings for a task.
 * Per-key precedence: task → board → settings.
 * Note: landedLingerMs has no task level.
 */
export function effective(
  task: Task,
  board: Board,
  settings: Settings
): {
  dueSoonWindowMs: number;
  notifyAtEta: boolean;
  landedLingerMs: number;
} {
  return {
    dueSoonWindowMs:
      task.dueSoonWindowMs ?? board.dueSoonWindowMs ?? settings.attention.dueSoonWindowMs,
    notifyAtEta: task.notifyAtEta ?? board.notifyAtEta ?? settings.attention.notifyAtEta,
    landedLingerMs: board.landedLingerMs ?? settings.cleanup.landedLingerMs,
  };
}

/**
 * Compute when an alarm should fire.
 * - before_eta: eta - offsetMs, or null if no ETA
 * - at: the at timestamp
 */
export function alarmFireAt(alarm: Alarm, task: Task): number | null {
  if (alarm.kind === 'before_eta') {
    if (!task.eta) return null;
    return Date.parse(task.eta) - (alarm.offsetMs ?? 0);
  } else {
    // kind === 'at'
    return alarm.at ? Date.parse(alarm.at) : null;
  }
}

/**
 * Compute the raw attention level for a task.
 * Rules (in order):
 * 1. landed, archived, trashed or holding → 0
 * 2. ETA passed → 3
 * 3. any alarm fired and not acknowledged → 2
 * 4. inside the due-soon window before ETA → 1
 * 5. an unfired alarm whose fire time is within alarmLeadMs → 1
 * 6. otherwise 0
 *
 * For timer tasks, the window is min(dueSoonWindowMs, 25% of timerDurationMs).
 */
export function rawAttention(
  task: Task,
  alarms: Alarm[],
  ctx: { now: number; dueSoonWindowMs: number; alarmLeadMs: number }
): Level {
  const { now, dueSoonWindowMs, alarmLeadMs } = ctx;

  // Rule 1: landed, archived, trashed, or holding → 0
  if (task.landedAt || task.archivedAt || task.trashedAt) return 0;
  if (task.holdUntil && Date.parse(task.holdUntil) > now) return 0;

  // Rule 2: ETA passed → 3
  if (task.eta) {
    const etaMs = Date.parse(task.eta);
    if (etaMs < now) return 3;
  }

  // Rule 3: any alarm fired and not acknowledged → 2
  for (const alarm of alarms) {
    if (alarm.firedAt && !alarm.acknowledgedAt) {
      return 2;
    }
  }

  // Rule 4: inside the due-soon window before ETA → 1
  if (task.eta) {
    const etaMs = Date.parse(task.eta);
    let window = dueSoonWindowMs;

    // For timer tasks, window = min(dueSoonWindowMs, 25% of timerDurationMs)
    if (task.etaMode === 'timer' && task.timerDurationMs) {
      const timerWindow = task.timerDurationMs * 0.25;
      window = Math.min(dueSoonWindowMs, timerWindow);
    }

    if (etaMs - now <= window) {
      return 1;
    }
  }

  // Rule 5: an unfired alarm whose fire time is within alarmLeadMs → 1
  for (const alarm of alarms) {
    if (!alarm.firedAt) {
      const fireAt = alarmFireAt(alarm, task);
      if (fireAt !== null && fireAt - now <= alarmLeadMs && fireAt > now) {
        return 1;
      }
    }
  }

  // Rule 6: otherwise 0
  return 0;
}

/**
 * Compute the display attention for a task.
 * pulsing = raw > task.ackLevel
 */
export function displayAttention(
  task: Task,
  raw: Level
): { level: Level; pulsing: boolean } {
  return {
    level: raw,
    pulsing: raw > task.ackLevel,
  };
}
