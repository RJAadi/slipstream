/**
 * Notification service: acknowledgements.
 *
 * Acknowledging an open notification acknowledges its task (ackLevel, fired
 * alarms and all of the task's notifications), so an "Acknowledge" from any
 * device or from ntfy stops the pulse and the alarm repeats everywhere.
 * Acknowledging one that is already acknowledged changes nothing, so a repeat
 * (an ntfy double tap) doesn't bump the task's version under an open editor.
 */

import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Id, Notification } from '../../../shared/src/types.ts';
import type { Clock } from '../scheduler/clock.ts';
import { tx } from '../db/db.ts';
import * as notificationsRepo from '../repo/notifications.ts';
import { createTaskService } from './tasks.ts';

interface NotificationServiceDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
  scheduler?: { poke(): void };
  /** The server zone (TZ, else the host's), for the task operations it runs. */
  tz: string;
}

export function createNotificationService(deps: NotificationServiceDeps) {
  const { db, bus, clock } = deps;
  const tasks = createTaskService(deps);

  /** Marks notifications without a task as acknowledged; runs inside the caller's transaction. */
  function ackLooseWrites(notifications: Notification[]): Notification[] {
    const now = new Date(clock.now()).toISOString();
    return notifications.map((n) => notificationsRepo.update(db, n.id, { acknowledgedAt: now }, n.version, now));
  }

  function emitNotifications(notifications: Notification[]): void {
    for (const n of notifications) {
      bus.emit({ type: 'upsert', entity: 'notification', data: n });
    }
  }

  function ack(id: Id): Notification {
    const notification = notificationsRepo.get(db, id);
    if (notification.acknowledgedAt) return notification;
    if (notification.taskId) {
      tasks.ack(notification.taskId);
    } else {
      emitNotifications(tx(db, () => ackLooseWrites([notification])));
    }
    return notificationsRepo.get(db, id);
  }

  /** Acknowledges every open notification and its task, all in one transaction; emits after the commit. */
  function ackAll(): { acknowledged: number } {
    const { open, acks, loose } = tx(db, () => {
      const open = notificationsRepo.listUnacknowledged(db);
      const taskIds = new Set(open.flatMap((n) => (n.taskId ? [n.taskId] : [])));
      const acks = [...taskIds].map((taskId) => tasks.ackWrites(taskId));
      const loose = ackLooseWrites(open.filter((n) => !n.taskId));
      return { open, acks, loose };
    });
    for (const result of acks) {
      tasks.emitAck(result);
    }
    emitNotifications(loose);
    return { acknowledged: open.length };
  }

  return { ack, ackAll };
}
