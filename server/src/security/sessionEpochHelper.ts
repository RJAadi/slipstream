/**
 * Helper for bumping session epoch and invalidating streams
 */

import type { DatabaseSync } from '../db/db.ts';
import type { EventStreamRegistry } from '../http/eventStreamRegistry.ts';
import * as secretsRepo from '../repo/secrets.ts';

/**
 * Bump session epoch and revalidate all open streams
 */
export function bumpSessionEpoch(db: DatabaseSync, eventStreamRegistry: EventStreamRegistry): number {
  const currentEpochStr = secretsRepo.get(db, 'session_epoch') || '0';
  const currentEpoch = parseInt(currentEpochStr, 10);
  const newEpoch = currentEpoch + 1;
  secretsRepo.put(db, 'session_epoch', newEpoch.toString());

  // Revalidate all streams against new epoch
  eventStreamRegistry.revalidateStreams();

  return newEpoch;
}
