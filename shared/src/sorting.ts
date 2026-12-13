import type { Task, Board, Level } from './types.ts';

/**
 * Partition tasks into holding, active, and landed.
 * Excludes archived and trashed tasks.
 * - holding: holdUntil > now and not landed
 * - active: not holding, not landed
 * - landed: landedAt is set
 *
 * Holding tasks are sorted by holdUntil ascending.
 */
export function partitionBoard(
  tasks: Task[],
  now: number
): {
  holding: Task[];
  active: Task[];
  landed: Task[];
} {
  const holding: Task[] = [];
  const active: Task[] = [];
  const landed: Task[] = [];

  for (const task of tasks) {
    // Exclude archived and trashed
    if (task.archivedAt || task.trashedAt) continue;

    // Landed
    if (task.landedAt) {
      landed.push(task);
      continue;
    }

    // Holding
    if (task.holdUntil && Date.parse(task.holdUntil) > now) {
      holding.push(task);
      continue;
    }

    // Active
    active.push(task);
  }

  // Sort holding by holdUntil ascending
  holding.sort((a, b) => {
    const aHold = a.holdUntil ? Date.parse(a.holdUntil) : 0;
    const bHold = b.holdUntil ? Date.parse(b.holdUntil) : 0;
    return aHold - bHold;
  });

  return { holding, active, landed };
}

/**
 * Sort active tasks according to the board's sort mode.
 *
 * Sort order:
 * 1. Pinned first
 * 2. Overdue (level 3) next, if board.overdueFirst
 * 3. The mode key:
 *    - eta: ETA ascending, then priority descending
 *    - priority: priority descending, then ETA
 *    - blend: eta - priorityLeadsMs[priority]
 *    - manual: manualRank ascending (string compare)
 * 4. No-ETA tasks after ETA tasks, ordered by createdAt
 * 5. id as the final tiebreak
 */
export function sortActive(
  tasks: Task[],
  board: Board,
  ctx: {
    now: number;
    priorityLeadsMs: [number, number, number, number];
    levelOf: (t: Task) => Level;
  }
): Task[] {
  const { priorityLeadsMs, levelOf } = ctx;

  return [...tasks].sort((a, b) => {
    // 1. Pinned first
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

    // 2. Overdue (level 3) next, if overdueFirst
    if (board.overdueFirst) {
      const aLevel = levelOf(a);
      const bLevel = levelOf(b);
      const aOverdue = aLevel === 3;
      const bOverdue = bLevel === 3;
      if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;
    }

    // 3. The mode key
    if (board.sortMode === 'manual') {
      // Manual: manualRank ascending
      if (a.manualRank !== b.manualRank) {
        return a.manualRank < b.manualRank ? -1 : 1;
      }
    } else {
      // For other modes, separate ETA vs no-ETA tasks
      const aHasEta = !!a.eta;
      const bHasEta = !!b.eta;

      if (aHasEta && bHasEta) {
        const aEta = Date.parse(a.eta!);
        const bEta = Date.parse(b.eta!);

        if (board.sortMode === 'eta') {
          // ETA ascending, then priority descending
          if (aEta !== bEta) return aEta - bEta;
          if (a.priority !== b.priority) return b.priority - a.priority;
        } else if (board.sortMode === 'priority') {
          // Priority descending, then ETA ascending
          if (a.priority !== b.priority) return b.priority - a.priority;
          if (aEta !== bEta) return aEta - bEta;
        } else if (board.sortMode === 'blend') {
          // Blend: eta - priorityLeadsMs[priority]
          const aBlend = aEta - priorityLeadsMs[a.priority];
          const bBlend = bEta - priorityLeadsMs[b.priority];
          if (aBlend !== bBlend) return aBlend - bBlend;
        }
      } else if (aHasEta !== bHasEta) {
        // 4. No-ETA tasks after ETA tasks
        return aHasEta ? -1 : 1;
      } else {
        // Both have no ETA: order by createdAt
        const aCreated = Date.parse(a.createdAt);
        const bCreated = Date.parse(b.createdAt);
        if (aCreated !== bCreated) return aCreated - bCreated;
      }
    }

    // 5. id as final tiebreak
    return a.id < b.id ? -1 : 1;
  });
}
