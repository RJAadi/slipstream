import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './helpers.ts';
import { seed } from '../src/seed.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import { buildApp } from '../src/http/app.ts';
import { loadConfig } from '../src/config.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { createScheduler } from '../src/scheduler/scheduler.ts';
import { createDispatcher } from '../src/notify/dispatcher.ts';
import { runCleanup } from '../src/backup/cleanup.ts';
import { exportAll } from '../src/backup/backup.ts';
import { createTaskService } from '../src/services/tasks.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as alarmsRepo from '../src/repo/alarms.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import type { Board, ServerEvent, Settings, Task } from '../../shared/src/types.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 14, 9, 0, 0); // 09:00 UTC, 10:00 in Amsterdam
const iso = (ms: number) => new Date(ms).toISOString();
const JSON_HEADERS = { 'content-type': 'application/json' };

describe('cleanup', () => {
  let db: DatabaseSync;
  let clock: ReturnType<typeof fakeClock>;
  let bus: EventBus;
  let events: ServerEvent[];
  let board: Board;

  beforeEach(async () => {
    db = createTestDb();
    clock = fakeClock(T0);
    await seed(db, clock);
    bus = new EventBus();
    events = [];
    bus.subscribe((e) => events.push(e));
    board = boardsRepo.list(db).find((b) => b.placement === 'main')!;
  });

  afterEach(() => {
    db.close();
  });

  const settings = () => settingsRepo.get(db);
  const cleanup = (now: number, overrides: Partial<Settings['cleanup']> = {}, dryRun = false) =>
    runCleanup(db, { ...settings(), cleanup: { ...settings().cleanup, ...overrides } }, now, { dryRun, bus });

  function addTask(draft: Partial<Task>): Task {
    return tasksRepo.insert(db, { boardId: board.id, title: 'Task', ...draft }, iso(T0 - 400 * DAY));
  }

  function addNotification(task: Task | null, createdAt: number) {
    return notificationsRepo.insert(db, { taskId: task?.id ?? null, level: 2, message: 'Ring' }, iso(createdAt));
  }

  /** One of each: an old archived task, an old trashed task with an alarm and a notification, a stale notification. */
  function addExpired() {
    const archived = addTask({ title: 'Archived', archivedAt: iso(T0 - 91 * DAY) });
    const trashed = addTask({ title: 'Trashed', trashedAt: iso(T0 - 31 * DAY) });
    alarmsRepo.insert(db, { taskId: trashed.id, kind: 'at', at: iso(T0 - 40 * DAY) }, iso(T0 - 40 * DAY));
    addNotification(trashed, T0 - DAY);
    addNotification(addTask({ title: 'Active' }), T0 - 31 * DAY);
    return { archived, trashed };
  }

  it('› archive older than 90d → trash', () => {
    const old = addTask({ title: 'Old', status: 'landed', landedAt: iso(T0 - 92 * DAY), archivedAt: iso(T0 - 91 * DAY) });
    const recent = addTask({ title: 'Recent', archivedAt: iso(T0 - 89 * DAY) });
    const active = addTask({ title: 'Active' });

    expect(cleanup(T0)).toEqual({ archivedToTrash: 1, deleted: 0, notificationsDeleted: 0 });

    const moved = tasksRepo.get(db, old.id);
    expect(moved).toMatchObject({ trashedAt: iso(T0), archivedAt: iso(T0 - 91 * DAY), version: old.version + 1 });
    expect(tasksRepo.get(db, recent.id).trashedAt).toBeNull();
    expect(tasksRepo.get(db, active.id).trashedAt).toBeNull();
    expect(events).toEqual([{ type: 'upsert', entity: 'task', data: moved }]);

    // Its time in the trash starts now, so the next run leaves it alone.
    expect(cleanup(T0 + HOUR)).toEqual({ archivedToTrash: 0, deleted: 0, notificationsDeleted: 0 });
  });

  it('› a task restored from the trash into the Archive starts its archive time over', () => {
    const old = addTask({ title: 'Old', status: 'landed', landedAt: iso(T0 - 92 * DAY), archivedAt: iso(T0 - 91 * DAY) });
    expect(cleanup(T0).archivedToTrash).toBe(1);

    const RESTORED = T0 + HOUR;
    clock.set(RESTORED);
    const restored = createTaskService({ db, bus, clock, tz: 'UTC' }).restore(old.id);
    expect(restored).toMatchObject({ trashedAt: null, archivedAt: iso(RESTORED), status: 'landed' });

    // The next daily run, when its old archive time had long run out, leaves it in the Archive
    expect(cleanup(T0 + DAY)).toEqual({ archivedToTrash: 0, deleted: 0, notificationsDeleted: 0 });
    expect(tasksRepo.get(db, old.id)).toMatchObject({ trashedAt: null, archivedAt: iso(RESTORED) });
    // It goes again once its new 90 days are up
    expect(cleanup(RESTORED + 90 * DAY + MIN).archivedToTrash).toBe(1);
  });

  it('› trash older than 30d deleted', () => {
    const old = addTask({ title: 'Old', trashedAt: iso(T0 - 31 * DAY) });
    const alarm = alarmsRepo.insert(db, { taskId: old.id, kind: 'at', at: iso(T0 - 40 * DAY) }, iso(T0 - 40 * DAY));
    const withTask = addNotification(old, T0 - DAY); // recent, but goes with its task
    const recent = addTask({ title: 'Recent', trashedAt: iso(T0 - 29 * DAY) });
    const kept = addNotification(recent, T0 - DAY);
    const active = addTask({ title: 'Active' });
    const stale = addNotification(active, T0 - 31 * DAY);
    const orphan = addNotification(null, T0 - 31 * DAY);
    const fresh = addNotification(active, T0 - 29 * DAY);

    expect(cleanup(T0)).toEqual({ archivedToTrash: 0, deleted: 1, notificationsDeleted: 3 });

    expect(tasksRepo.list(db, { scope: 'all' }).map((t) => t.id).sort()).toEqual([recent.id, active.id].sort());
    expect(alarmsRepo.list(db)).toEqual([]);
    expect(notificationsRepo.list(db).map((n) => n.id).sort()).toEqual([kept.id, fresh.id].sort());
    expect(events).toEqual(
      expect.arrayContaining([
        { type: 'delete', entity: 'task', id: old.id },
        { type: 'delete', entity: 'alarm', id: alarm.id },
        ...[withTask, stale, orphan].map((n) => ({ type: 'delete', entity: 'notification', id: n.id })),
      ])
    );
    expect(events).toHaveLength(5);
  });

  it('› archiveToTrashMs null keeps archive', () => {
    const kept = addTask({ title: 'Kept', archivedAt: iso(T0 - 400 * DAY) });

    expect(cleanup(T0, { archiveToTrashMs: null })).toEqual({ archivedToTrash: 0, deleted: 0, notificationsDeleted: 0 });
    expect(tasksRepo.get(db, kept.id)).toMatchObject({ archivedAt: iso(T0 - 400 * DAY), trashedAt: null });
  });

  it('› dryRun counts without writing', async () => {
    addExpired();
    const before = exportAll(db, { includeSecrets: true, now: T0 }).data;
    const expected = { archivedToTrash: 1, deleted: 1, notificationsDeleted: 2 };

    expect(cleanup(T0, {}, true)).toEqual(expected);
    expect(exportAll(db, { includeSecrets: true, now: T0 }).data).toEqual(before);
    expect(events).toEqual([]);

    // The route previews the same way, and needs an explicit dryRun.
    const app = buildApp({ db, bus, clock, config: loadConfig({}) });
    try {
      await app.ready();
      const post = (payload: object) => app.inject({ method: 'POST', url: '/api/cleanup', headers: JSON_HEADERS, payload });

      const preview = await post({ dryRun: true });
      expect(preview.statusCode).toBe(200);
      expect(preview.json()).toEqual(expected);
      expect(exportAll(db, { includeSecrets: true, now: T0 }).data).toEqual(before);
      expect((await post({})).statusCode).toBe(400);

      const applied = await post({ dryRun: false });
      expect(applied.json()).toEqual(expected);
      expect(cleanup(T0, {}, true)).toEqual({ archivedToTrash: 0, deleted: 0, notificationsDeleted: 0 });
    } finally {
      await app.close();
    }
  });

  it('› scheduler runs cleanup once per day at dailyAt', async () => {
    // dailyAt is wall-clock time in the display zone (Amsterdam, UTC+1), not the server zone (UTC).
    const s = settings();
    settingsRepo.put(db, { ...s, display: { ...s.display, timeZone: 'Europe/Amsterdam' } });
    const DUE = Date.UTC(2026, 11, 15, 2, 0); // 03:00 in Amsterdam
    const task = addTask({ title: 'Archived', archivedAt: iso(T0 - 90 * DAY + HOUR) }); // 90 d old at T0 + 1 h

    const makeScheduler = () => {
      const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz: 'UTC' });
      return createScheduler({ db, bus, clock, dispatcher, tz: 'UTC' });
    };
    let scheduler = makeScheduler();
    const cleanedAt = async (ms: number) => {
      clock.set(ms);
      return (await scheduler.runDue(ms)).cleanedUp;
    };

    expect(await cleanedAt(T0)).toBe(true); // the first run catches up once
    expect(await cleanedAt(T0 + 15_000)).toBe(false);
    expect(await cleanedAt(DUE - MIN)).toBe(false); // the task is old enough by now, but cleanup waits for 03:00
    expect(tasksRepo.get(db, task.id).trashedAt).toBeNull();
    expect(await cleanedAt(DUE)).toBe(true);
    expect(tasksRepo.get(db, task.id).trashedAt).toBe(iso(DUE));
    expect(await cleanedAt(DUE + 15_000)).toBe(false);

    // A restart the same day doesn't run it again; after downtime it runs once.
    scheduler = makeScheduler();
    expect(await cleanedAt(DUE + 2 * HOUR)).toBe(false);
    const LATER = DUE + 3 * DAY + 8 * HOUR;
    expect(await cleanedAt(LATER)).toBe(true);
    expect(await cleanedAt(LATER + 15_000)).toBe(false);
  });
});
