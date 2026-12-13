/**
 * Dispatcher: delivers a stored notification on every channel.
 *
 * In-app delivery is the SSE `notification` event and always happens. Its
 * `quiet` flag is the single source of truth for push-style channels: it is
 * true inside quiet hours, except for Urgent tasks when quiet hours allow
 * them. Clients hold back browser notifications when it is set, and ntfy is
 * sent only when the channel is enabled and it is not set. Each ntfy attempt
 * is recorded in `deliveries`.
 */

import type { DatabaseSync } from '../db/db.ts';
import type { EventBus } from '../events.ts';
import type { Notification, Task } from '../../../shared/src/types.ts';
import { effectiveTimeZone, type Clock } from '../scheduler/clock.ts';
import { NotFoundError } from '../repo/rows.ts';
import * as channelsRepo from '../repo/channels.ts';
import * as notificationsRepo from '../repo/notifications.ts';
import * as settingsRepo from '../repo/settings.ts';
import * as secretsRepo from '../repo/secrets.ts';
import { isQuiet } from './quiet.ts';
import { sendNtfy, type FetchFn, type NtfyMessage, type NtfyResult } from './ntfy.ts';
import { signAck } from './acktoken.ts';

export interface Dispatcher {
  deliver(n: Notification, task: Task | null): Promise<void>;
}

export interface DispatcherDeps {
  db: DatabaseSync;
  bus: EventBus;
  clock: Clock;
  fetch?: FetchFn;
  publicUrl: string | null;
  /** Server time zone, used when settings.display.timeZone is unset. */
  tz: string;
}

const URGENT = 3;
const NORMAL = 1;
const NOTES_EXCERPT_CHARS = 140;

function notesExcerpt(notes: string | null): string | null {
  const text = notes?.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > NOTES_EXCERPT_CHARS ? `${text.slice(0, NOTES_EXCERPT_CHARS - 1)}…` : text;
}

export function createDispatcher(deps: DispatcherDeps): Dispatcher {
  const { db, bus, clock } = deps;
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const baseUrl = deps.publicUrl ? deps.publicUrl.replace(/\/+$/, '') : null;

  function ntfyMessage(n: Notification, task: Task | null, priorityMap: number[]): NtfyMessage {
    const excerpt = notesExcerpt(task?.notes ?? null);
    const secret = baseUrl ? secretsRepo.get(db, 'server_secret') : null;
    return {
      title: task?.title ?? 'Slipstream',
      body: excerpt ? `${n.message}\n${excerpt}` : n.message,
      priority: priorityMap[task?.priority ?? NORMAL],
      clickUrl: baseUrl && task ? `${baseUrl}/#/task/${task.id}` : undefined,
      ackUrl: baseUrl && secret ? `${baseUrl}/api/ack/${signAck(n.id, secret)}` : undefined,
    };
  }

  function recordDelivery(id: string, channel: string, result: NtfyResult): void {
    let current: Notification;
    try {
      current = notificationsRepo.get(db, id);
    } catch (error) {
      if (error instanceof NotFoundError) return; // deleted while sending
      throw error;
    }

    const at = new Date(clock.now()).toISOString();
    const entry = result.ok ? { ok: true, at } : { ok: false, at, error: result.error };
    const updated = notificationsRepo.update(
      db,
      id,
      { deliveries: { ...current.deliveries, [channel]: entry } },
      current.version,
      at
    );
    bus.emit({ type: 'upsert', entity: 'notification', data: updated });
  }

  async function deliver(n: Notification, task: Task | null): Promise<void> {
    const settings = settingsRepo.get(db);
    const tz = effectiveTimeZone(settings, deps.tz);
    const urgentAllowed = settings.quietHours.allowUrgent && task?.priority === URGENT;
    const quiet = isQuiet(clock.now(), settings.quietHours, tz) && !urgentAllowed;

    bus.emit({ type: 'notification', data: n, quiet });

    const channel = channelsRepo.findByType(db, 'ntfy');
    if (!channel?.enabled || quiet) return;

    const result = await sendNtfy(
      channel.config,
      ntfyMessage(n, task, channel.config.priorityMap),
      fetchFn
    );
    recordDelivery(n.id, 'ntfy', result);
  }

  return { deliver };
}
