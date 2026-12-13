/**
 * Cleanup rules (Settings → Cleanup rules): archived tasks move to the trash,
 * trashed tasks are deleted, and old notifications are dropped. Each rule acts
 * on rows strictly older than its setting. The landed → archive linger is the
 * scheduler's (archiveLanded), not cleanup's.
 *
 * Deleting a task also deletes its alarms and notifications. Notifications go
 * by created_at; the scheduler skips at-ETA notifications older than the
 * retention for the same reason (their dedupe rows are gone).
 */

import type { DatabaseSync } from '../db/db.ts';
import { tx } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { CleanupCounts, ISO, Settings } from '../../../shared/src/types.ts';
import * as tasksRepo from '../repo/tasks.ts';
import * as alarmsRepo from '../repo/alarms.ts';
import * as notificationsRepo from '../repo/notifications.ts';

export interface CleanupOptions {
  /** Count what would change, without writing or emitting. */
  dryRun: boolean;
  /** Receives the upserts and deletes after commit. */
  bus?: EventBus;
}

export function runCleanup(
  db: DatabaseSync,
  settings: Settings,
  now: number,
  { dryRun, bus }: CleanupOptions
): CleanupCounts {
  const { archiveToTrashMs, trashDeleteMs, notificationRetentionMs } = settings.cleanup;
  // An unparsable time is never "older", so a malformed row is kept.
  const olderThan = (at: ISO | null, ms: number | null) => at !== null && ms !== null && now - Date.parse(at) > ms;

  const toTrash =
    archiveToTrashMs === null
      ? []
      : tasksRepo.list(db, { scope: 'archive' }).filter((t) => olderThan(t.archivedAt, archiveToTrashMs));
  const toDelete = tasksRepo.list(db, { scope: 'trash' }).filter((t) => olderThan(t.trashedAt, trashDeleteMs));
  const deletedIds = new Set(toDelete.map((t) => t.id));
  const alarms = alarmsRepo.list(db).filter((a) => deletedIds.has(a.taskId));
  const notifications = notificationsRepo
    .list(db)
    .filter(
      (n) => (n.taskId !== null && deletedIds.has(n.taskId)) || olderThan(n.createdAt, notificationRetentionMs)
    );

  const counts: CleanupCounts = {
    archivedToTrash: toTrash.length,
    deleted: toDelete.length,
    notificationsDeleted: notifications.length,
  };
  if (dryRun) return counts;

  const iso = new Date(now).toISOString();
  const trashed = tx(db, () => {
    const updated = toTrash.map((t) => tasksRepo.update(db, t.id, { trashedAt: iso }, t.version, iso));
    for (const n of notifications) notificationsRepo.remove(db, n.id);
    for (const a of alarms) alarmsRepo.remove(db, a.id);
    for (const t of toDelete) tasksRepo.remove(db, t.id);
    return updated;
  });

  if (bus) {
    for (const task of trashed) bus.emit({ type: 'upsert', entity: 'task', data: task });
    for (const n of notifications) bus.emit({ type: 'delete', entity: 'notification', id: n.id });
    for (const a of alarms) bus.emit({ type: 'delete', entity: 'alarm', id: a.id });
    for (const t of toDelete) bus.emit({ type: 'delete', entity: 'task', id: t.id });
  }
  return counts;
}
