/**
 * What a notification does when it arrives, and acknowledging notifications.
 *
 * In-app, every tab shows the snackbar (with Acknowledge) and counts it on the
 * badge. The chime sounds in one tab: one that can be seen, else the leader
 * when no other tab can. The leader puts up the system notification; a click
 * on it opens the task. Inside quiet hours (the event's `quiet`) there is no
 * system notification and no chime.
 *
 * What went off while a tab was cut off (a reload or reconnect brings it) is
 * said once, the same way: one snackbar for the newest, "+N more", one chime
 * and one system notification.
 *
 * Acknowledging a notification of a task goes through the task's edit queue
 * and shows what the task's own ack shows (the server acks the task for it).
 */

import { notificationQuiet, type Id, type Notification, type Task } from '@slipstream/shared';
import { api } from '../lib/api.ts';
import { richParts, type Rich } from '../lib/rich.ts';
import type { AppState } from '../lib/state.svelte.ts';
import { acknowledge, errorWords } from '../card/edits.ts';
import type { LeaderElection } from './browser.ts';
import { browserZone } from '../board/when.ts';

/** Alert: an alarm went off. The bell rings while one is waiting. */
export const ALERT_LEVEL = 2;
/** The level of the notice the server sends when a task's ETA passes (no alarm behind it). */
export const OVERDUE_LEVEL = 3;

/**
 * Since when the task of an overdue notice has been overdue: its ETA. That is
 * the task's ETA as long as it was already past when the notice came (a notice
 * can come after it: told late, the task added already overdue, notify at ETA
 * turned on later). An ETA pushed on since is no longer the one the notice was
 * about; the notice came when that one passed.
 */
export function overdueSince(n: Pick<Notification, 'createdAt'>, task: Pick<Task, 'eta'> | undefined): number {
  const told = Date.parse(n.createdAt);
  const eta = task?.eta ? Date.parse(task.eta) : NaN;
  return eta <= told ? eta : told;
}
/** A notification's snackbar stays up longer than a plain message. */
export const NOTIFY_SNACK_MS = 8000;
/** The panel shows the newest this many: the server's own page size. */
export const PANEL_LIMIT = 50;

/** Newest first: by when it was made, then by id (ids sort by time too). */
export function newestFirst(list: readonly Notification[]): Notification[] {
  return [...list].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
}

/** Whether the bell rings: an Alert-level notification is waiting. */
export function bellRings(list: readonly Notification[]): boolean {
  return list.some((n) => !n.acknowledgedAt && n.level === ALERT_LEVEL);
}

/**
 * A notification's words, for the snackbar and the panel: its message, with
 * its task's title in bold. A task renamed since leads with its title now.
 */
export function notificationText(n: Notification, task: Task | undefined): Rich {
  const title = task?.title;
  if (!title) return [n.message];
  const at = n.message.indexOf(title);
  if (at < 0) return [{ strong: title }, ` — ${n.message}`];
  const parts: Rich = [];
  if (at > 0) parts.push(n.message.slice(0, at));
  parts.push({ strong: title });
  if (at + title.length < n.message.length) parts.push(n.message.slice(at + title.length));
  return parts;
}

export interface NotifierDeps {
  app: AppState;
  now: () => number;
  /** This tab's place among the browser's tabs. */
  election: Pick<LeaderElection, 'isLeader' | 'otherVisible'>;
  /** Whether this tab can be seen now. */
  visible: () => boolean;
  chime: (volume: number) => void;
  /** Put up a system notification, if the browser allows it; `onclick` runs when it is clicked. */
  systemNotify: (title: string, options: { body: string; tag: string }, onclick: () => void) => void;
  openTask: (id: Id) => void;
}

export interface Notifier {
  announce(event: { data: Notification; quiet: boolean }): void;
  /** The notifications a reload or reconnect brought that this tab never had, said once. */
  announceMissed(list: readonly Notification[]): void;
  ack(id: Id): Promise<void>;
  ackAll(): Promise<void>;
  openTask(id: Id): void;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function createNotifier(deps: NotifierDeps): Notifier {
  const { app } = deps;
  const taskOf = (n: Notification) => (n.taskId ? app.tasksById.get(n.taskId) : undefined);
  const levelOf = (task: Task, now: number) => app.attentionOf(task, now).level;

  /** One tab sounds the chime: a visible one, else the leader when no tab is on screen. */
  const chimeHere = () => deps.visible() || (deps.election.isLeader() && !deps.election.otherVisible());

  function announce({ data: n, quiet }: { data: Notification; quiet: boolean }) {
    // Acknowledged elsewhere before it reached this tab: nothing to say
    if (app.notifications.find((x) => x.id === n.id)?.acknowledgedAt) return;
    const task = taskOf(n);
    app.toast(notificationText(n, task), { action: { label: 'Acknowledge', run: () => void ack(n.id) }, ms: NOTIFY_SNACK_MS });
    if (quiet) return;

    const { chime, volume } = app.settings.attention;
    if (chime && chimeHere()) deps.chime(volume);
    if (deps.election.isLeader()) {
      deps.systemNotify(task?.title ?? 'Slipstream', { body: n.message, tag: n.id }, () => {
        if (n.taskId) deps.openTask(n.taskId);
      });
    }
  }

  function announceMissed(list: readonly Notification[]) {
    const open = newestFirst(list.filter((n) => !n.acknowledgedAt));
    if (!open.length) return;
    const [newest] = open;
    const more = open.length > 1 ? ` +${open.length - 1} more` : '';
    const text = richParts(notificationText(newest, taskOf(newest)));
    app.toast(more ? [...text, more] : text, { action: { label: 'Acknowledge', run: () => void ack(newest.id) }, ms: NOTIFY_SNACK_MS });

    // Sound and the system notification come for the newest that quiet hours let through, if any
    const { attention, quietHours, display } = app.settings;
    const now = deps.now();
    const zone = display.timeZone ?? browserZone();
    const loud = open.find((n) => !notificationQuiet(now, quietHours, zone, taskOf(n)?.priority));
    if (!loud) return;
    if (attention.chime && chimeHere()) deps.chime(attention.volume);
    if (deps.election.isLeader()) {
      deps.systemNotify(taskOf(loud)?.title ?? 'Slipstream', { body: loud.message + more, tag: loud.id }, () => {
        if (loud.taskId) deps.openTask(loud.taskId);
      });
    }
  }

  async function ack(id: Id) {
    const n = app.notifications.find((x) => x.id === id);
    if (!n || n.acknowledgedAt) return;
    const now = deps.now();
    const task = taskOf(n);
    // The acknowledged copy comes back (and over SSE); either way it is taken in
    const send = () =>
      api.notifications.ack(id).then((acked) => {
        app.apply({ type: 'upsert', entity: 'notification', data: acked });
        return acked;
      });
    try {
      if (task) {
        await acknowledge(app, task.id, { now, level: levelOf(task, now) }, send);
      } else {
        const unmark = app.markNotificationsAcked((x) => x.id === id, iso(now));
        await send().catch((error) => {
          unmark();
          throw error;
        });
      }
    } catch (error) {
      app.toast(errorWords(error));
    }
  }

  async function ackAll() {
    const open = app.unacknowledged.map((n) => n.id);
    if (!open.length) return;
    const now = deps.now();
    // One request for them all, made when the first task's queue gets to it
    let request: Promise<{ acknowledged: number }> | null = null;
    const send = () => (request ??= api.notifications.ackAll());
    const tasks = [...new Set(app.unacknowledged.flatMap((n) => (taskOf(n) ? [n.taskId!] : [])))];
    const unmark = app.markNotificationsAcked((n) => open.includes(n.id), iso(now));
    const edits = tasks.map((id) => acknowledge(app, id, { now, level: levelOf(app.tasksById.get(id)!, now) }, send));
    try {
      await Promise.all(edits);
      const { acknowledged } = await send();
      app.toast(`Acknowledged ${acknowledged} ${acknowledged === 1 ? 'notification' : 'notifications'}`);
    } catch (error) {
      unmark();
      app.toast(errorWords(error, 'Couldn’t acknowledge them'));
    }
  }

  return { announce, announceMissed, ack, ackAll, openTask: deps.openTask };
}
