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
}

export function createNotificationService(deps: NotificationServiceDeps) {
  const { db, bus, clock } = deps;
  const tasks = createTaskService(deps);

  /** Marks notifications without a task as acknowledged, in one transaction. */
  function ackLoose(notifications: Notification[]): void {
    const now = new Date(clock.now()).toISOString();
    const updated = tx(db, () =>
      notifications.map((n) =>
        notificationsRepo.update(db, n.id, { acknowledgedAt: now }, n.version, now)
      )
    );
    for (const n of updated) {
      bus.emit({ type: 'upsert', entity: 'notification', data: n });
    }
  }

  function ack(id: Id): Notification {
    const notification = notificationsRepo.get(db, id);
    if (notification.acknowledgedAt) return notification;
    if (notification.taskId) {
      tasks.ack(notification.taskId);
    } else {
      ackLoose([notification]);
    }
    return notificationsRepo.get(db, id);
  }

  function ackAll(): { acknowledged: number } {
    const open = notificationsRepo.listUnacknowledged(db);
    const taskIds = new Set(open.flatMap((n) => (n.taskId ? [n.taskId] : [])));
    for (const taskId of taskIds) {
      tasks.ack(taskId);
    }
    const loose = open.filter((n) => !n.taskId);
    if (loose.length > 0) ackLoose(loose);
    return { acknowledged: open.length };
  }

  return { ack, ackAll };
}
