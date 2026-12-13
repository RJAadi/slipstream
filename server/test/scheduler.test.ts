import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestDb } from './helpers.ts';
import { seed } from '../src/seed.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock, serverTimeZone } from '../src/scheduler/clock.ts';
import { createScheduler } from '../src/scheduler/scheduler.ts';
import { createDispatcher } from '../src/notify/dispatcher.ts';
import { createTaskService } from '../src/services/tasks.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as alarmsRepo from '../src/repo/alarms.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import { buildApp } from '../src/http/app.ts';
import { loadConfig } from '../src/config.ts';
import { exportAll, restoreAll } from '../src/backup/backup.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { Alarm, Board, ServerEvent, Task } from '../../shared/src/types.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 14, 9, 0, 0); // 09:00 UTC
const iso = (ms: number) => new Date(ms).toISOString();
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('scheduler', () => {
  let db: DatabaseSync;
  let bus: EventBus;
  let events: ServerEvent[];
  let clock: ReturnType<typeof fakeClock>;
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

  function makeScheduler(tz = 'UTC') {
    const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz });
    return createScheduler({ db, bus, clock, dispatcher, tz });
  }

  function addTask(draft: Partial<Task>): Task {
    return tasksRepo.insert(db, { boardId: board.id, ...draft }, iso(clock.now()));
  }

  function addAlarm(task: Task, draft: Partial<Alarm>): Alarm {
    return alarmsRepo.insert(db, { taskId: task.id, ...draft }, iso(clock.now()));
  }

  async function runAt(scheduler: ReturnType<typeof makeScheduler>, ms: number) {
    clock.set(ms);
    return scheduler.runDue(ms);
  }

  const rowsFor = (taskId: string) => notificationsRepo.list(db).filter((n) => n.taskId === taskId);

  it('fires before_eta alarm at eta − offset and sets firedAt', async () => {
    const task = addTask({ title: 'Write report', eta: iso(T0 + HOUR) });
    const alarm = addAlarm(task, { kind: 'before_eta', offsetMs: 10 * MIN });
    const scheduler = makeScheduler();

    expect((await runAt(scheduler, T0 + 49 * MIN)).fired).toBe(0);
    expect(alarmsRepo.get(db, alarm.id).firedAt).toBeNull();

    const report = await runAt(scheduler, T0 + 50 * MIN);
    expect(report.fired).toBe(1);
    expect(alarmsRepo.get(db, alarm.id).firedAt).toBe(iso(T0 + 50 * MIN));

    const rows = rowsFor(task.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      alarmId: alarm.id,
      level: 2,
      late: false,
      message: 'Write report — ETA 10:00',
    });

    expect(events).toContainEqual({
      type: 'upsert',
      entity: 'alarm',
      data: expect.objectContaining({ id: alarm.id, firedAt: iso(T0 + 50 * MIN) }),
    });
    expect(events).toContainEqual({
      type: 'notification',
      data: expect.objectContaining({ id: rows[0].id }),
      quiet: false,
    });

    expect((await runAt(scheduler, T0 + 51 * MIN)).fired).toBe(0);
    expect(rowsFor(task.id)).toHaveLength(1);
  });

  it('at-ETA notification once', async () => {
    const task = addTask({ title: 'Call dentist', eta: iso(T0 + 30 * MIN) });
    const scheduler = makeScheduler();

    expect((await runAt(scheduler, T0 + 30 * MIN + 20_000)).fired).toBe(1);
    expect((await runAt(scheduler, T0 + 31 * MIN)).fired).toBe(0);

    const rows = rowsFor(task.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      alarmId: null,
      level: 3,
      late: false,
      message: 'Call dentist is overdue (ETA 09:30)',
    });
  });

  it('a repeat’s fixed-time alarm sends nothing at the landing and goes off on the next occurrence', async () => {
    const DAY = 24 * HOUR;
    const service = createTaskService({ db, bus, clock, tz: 'UTC' });
    const task = service.create({
      boardId: board.id,
      title: 'Weekly report',
      eta: iso(T0 + HOUR),
      repeat: { freq: 'week', interval: 1, anchor: 'eta' },
      alarms: [{ kind: 'at', at: iso(T0 + 30 * MIN) }],
    });
    const scheduler = makeScheduler();
    expect((await runAt(scheduler, T0 + 30 * MIN)).fired).toBe(1);

    clock.set(T0 + 45 * MIN);
    const { next } = service.land(task.id);

    expect((await runAt(scheduler, T0 + 46 * MIN)).fired).toBe(0);
    expect(rowsFor(next!.id)).toEqual([]);
    expect((await runAt(scheduler, T0 + 7 * DAY + 29 * MIN)).fired).toBe(0);

    expect((await runAt(scheduler, T0 + 7 * DAY + 30 * MIN)).fired).toBe(1);
    expect(rowsFor(next!.id)).toMatchObject([{ level: 2, late: false, message: 'Weekly report — ETA 10:00' }]);
  });

  describe('an alarm whose time has passed on the next occurrence', () => {
    // A daily task due at 14:00 with an alarm at 12:00, landed the day after at 13:00: the next
    // occurrence is due at 14:00 that day, so its alarm time, 12:00, has already passed.
    const DAY = 24 * HOUR;
    const ETA = T0 + 5 * HOUR; // 14:00
    const LANDED = ETA + DAY - HOUR; // 13:00 the next day

    async function landTwice(alarm: { kind: 'at'; at: string } | { kind: 'before_eta'; offsetMs: number }) {
      const service = createTaskService({ db, bus, clock, tz: 'UTC' });
      const task = service.create({
        boardId: board.id,
        title: 'Daily check',
        eta: iso(ETA),
        repeat: { freq: 'day', interval: 1, anchor: 'eta' },
        alarms: [alarm],
      });
      const scheduler = makeScheduler();

      clock.set(LANDED);
      const { next } = service.land(task.id);
      expect(next!.eta).toBe(iso(ETA + DAY));
      return { service, scheduler, next: next! };
    }

    it.each([
      ['a fixed-time alarm', { kind: 'at' as const, at: iso(ETA - 2 * HOUR) }],
      ['an alarm before the ETA', { kind: 'before_eta' as const, offsetMs: 2 * HOUR }],
    ])('%s comes over gone off and acknowledged, sends nothing at the landing, and goes off on the occurrence after', async (_name, alarm) => {
      const { service, scheduler, next } = await landTwice(alarm);

      // Carried over, not dropped, and already gone off
      const [carried] = alarmsRepo.list(db).filter((a) => a.taskId === next.id);
      expect(carried).toMatchObject({ kind: alarm.kind, firedAt: iso(LANDED), acknowledgedAt: iso(LANDED) });
      if (alarm.kind === 'at') expect(carried.at).toBe(iso(ETA + DAY - 2 * HOUR));

      // Nothing at the landing
      expect((await runAt(scheduler, LANDED + 30_000)).fired).toBe(0);
      expect(rowsFor(next.id)).toEqual([]);

      // The occurrence after that keeps the alarm, armed, and it goes off at 12:00
      clock.set(LANDED + 2 * HOUR); // 15:00
      const { next: after } = service.land(next.id);
      expect(after!.eta).toBe(iso(ETA + 2 * DAY));
      expect(alarmsRepo.list(db).filter((a) => a.taskId === after!.id)).toMatchObject([{ kind: alarm.kind, firedAt: null, acknowledgedAt: null }]);
      expect((await runAt(scheduler, ETA + 2 * DAY - 2 * HOUR - MIN)).fired).toBe(0);
      expect((await runAt(scheduler, ETA + 2 * DAY - 2 * HOUR)).fired).toBe(1);
      expect(rowsFor(after!.id)).toMatchObject([{ level: 2, late: false, message: 'Daily check — ETA 14:00' }]);
    });
  });

  it('a duplicate of a held task keeps its passed alarms pending, so they go off when the hold ends', async () => {
    const service = createTaskService({ db, bus, clock, tz: 'UTC' });
    const task = service.create({
      boardId: board.id,
      title: 'Call the bank',
      eta: iso(T0 + 3 * HOUR),
      alarms: [{ kind: 'at', at: iso(T0 + 30 * MIN) }],
    });
    service.hold(task.id, iso(T0 + 2 * HOUR));
    const scheduler = makeScheduler();
    // Held, so the alarm waits
    expect((await runAt(scheduler, T0 + HOUR)).fired).toBe(0);

    const copy = service.duplicate(task.id);

    expect(copy.holdUntil).toBe(iso(T0 + 2 * HOUR));
    expect(alarmsRepo.list(db).filter((a) => a.taskId === copy.id)).toMatchObject([{ kind: 'at', firedAt: null, acknowledgedAt: null }]);
    expect((await runAt(scheduler, T0 + HOUR + 30_000)).fired).toBe(0);

    // The hold ends: the original's alarm and the copy's go off
    expect((await runAt(scheduler, T0 + 2 * HOUR)).fired).toBe(2);
    expect(rowsFor(copy.id)).toMatchObject([{ level: 2, late: false, message: 'Call the bank (copy) — ETA 12:00' }]);
  });

  it('a duplicate of a held task keeps an alarm that already went off gone off', async () => {
    const service = createTaskService({ db, bus, clock, tz: 'UTC' });
    const task = service.create({
      boardId: board.id,
      title: 'Call the bank',
      eta: iso(T0 + 3 * HOUR),
      alarms: [
        { kind: 'at', at: iso(T0 + 10 * MIN) },
        { kind: 'at', at: iso(T0 + 30 * MIN) },
      ],
    });
    const scheduler = makeScheduler();
    // The first alarm goes off; then the task is held past the second one's time
    expect((await runAt(scheduler, T0 + 10 * MIN)).fired).toBe(1);
    service.hold(task.id, iso(T0 + 2 * HOUR));
    expect((await runAt(scheduler, T0 + HOUR)).fired).toBe(0);

    const copy = service.duplicate(task.id);

    const copied = alarmsRepo.list(db).filter((a) => a.taskId === copy.id);
    const wentOff = copied.find((a) => a.at === iso(T0 + 10 * MIN))!;
    const pending = copied.find((a) => a.at === iso(T0 + 30 * MIN))!;
    expect(wentOff.firedAt).not.toBeNull();
    expect(wentOff.acknowledgedAt).not.toBeNull();
    expect(pending).toMatchObject({ firedAt: null, acknowledgedAt: null });

    // The hold ends: the original's pending alarm and the copy's go off, and nothing else
    expect((await runAt(scheduler, T0 + 2 * HOUR)).fired).toBe(2);
    expect(rowsFor(copy.id)).toMatchObject([{ alarmId: pending.id, level: 2, late: false }]);
  });

  it('an alarm whose time does not parse never goes off', async () => {
    const task = addTask({ title: 'Restored row', eta: iso(T0 + HOUR) });
    const alarm = addAlarm(task, { kind: 'at', at: 'x' });
    const scheduler = makeScheduler();

    expect((await runAt(scheduler, T0 + 5 * MIN)).fired).toBe(0);
    expect(alarmsRepo.get(db, alarm.id).firedAt).toBeNull();
    expect(rowsFor(task.id)).toEqual([]);
  });

  it('notifyAtEta false on board suppresses', async () => {
    boardsRepo.update(db, board.id, { notifyAtEta: false }, board.version, iso(T0));
    const muted = addTask({ title: 'Muted', eta: iso(T0 + 5 * MIN) });
    const override = addTask({ title: 'Override', eta: iso(T0 + 5 * MIN), notifyAtEta: true });
    const scheduler = makeScheduler();

    await runAt(scheduler, T0 + 6 * MIN);

    expect(rowsFor(muted.id)).toHaveLength(0);
    expect(rowsFor(override.id)).toHaveLength(1);
  });

  it('holding suppresses then wakes at holdUntil and resets ackLevel', async () => {
    const task = addTask({
      title: 'Pay rent',
      eta: iso(T0 + 10 * MIN),
      holdUntil: iso(T0 + 30 * MIN),
      ackLevel: 1,
    });
    addAlarm(task, { kind: 'at', at: iso(T0 + 5 * MIN) });
    const scheduler = makeScheduler();

    const during = await runAt(scheduler, T0 + 15 * MIN);
    expect(during).toMatchObject({ fired: 0, woke: 0 });
    expect(rowsFor(task.id)).toHaveLength(0);

    const wake = await runAt(scheduler, T0 + 30 * MIN);
    expect(wake).toMatchObject({ fired: 2, woke: 1 });

    const woken = tasksRepo.get(db, task.id);
    expect(woken.holdUntil).toBeNull();
    expect(woken.ackLevel).toBe(0);
    expect(events).toContainEqual({
      type: 'upsert',
      entity: 'task',
      data: expect.objectContaining({ id: task.id, holdUntil: null, ackLevel: 0 }),
    });

    // Deferred by the hold, not missed while offline.
    const rows = rowsFor(task.id);
    expect(rows.map((n) => n.message).sort()).toEqual([
      'Pay rent is overdue (ETA 09:10)',
      'Pay rent — ETA 09:10',
    ]);
    expect(rows.every((n) => !n.late)).toBe(true);
  });

  it('landed archived after 2h linger', async () => {
    const task = addTask({
      title: 'Ship it',
      status: 'landed',
      landedAt: iso(T0),
      eta: iso(T0 + 10 * MIN),
    });
    const scheduler = makeScheduler();

    expect((await runAt(scheduler, T0 + 2 * HOUR - 1000)).archived).toBe(0);
    expect(tasksRepo.get(db, task.id).archivedAt).toBeNull();

    expect((await runAt(scheduler, T0 + 2 * HOUR)).archived).toBe(1);
    expect(tasksRepo.get(db, task.id).archivedAt).toBe(iso(T0 + 2 * HOUR));
    expect(events).toContainEqual({
      type: 'upsert',
      entity: 'task',
      data: expect.objectContaining({ id: task.id, archivedAt: iso(T0 + 2 * HOUR) }),
    });

    // A landed task never raises an ETA notification.
    expect(notificationsRepo.list(db)).toHaveLength(0);
  });

  it('catch-up fires missed alarms once across restarts', async () => {
    const standup = addTask({ title: 'Standup' });
    addAlarm(standup, { kind: 'at', at: iso(T0 + 30 * MIN) });
    addTask({ title: 'Deploy', eta: iso(T0 + HOUR) });
    const review = addTask({ title: 'Review', eta: iso(T0 + 2 * HOUR) });
    addAlarm(review, { kind: 'before_eta', offsetMs: 15 * MIN });

    const first = makeScheduler();
    await first.start();
    clock.advance(MIN);
    await first.stop();
    expect(notificationsRepo.list(db)).toHaveLength(0);

    clock.advance(3 * HOUR);
    await flush();
    expect(notificationsRepo.list(db)).toHaveLength(0);

    const second = makeScheduler();
    await second.start();
    await second.stop();

    const rows = notificationsRepo.list(db);
    expect(rows.map((n) => n.message).sort()).toEqual([
      'Missed while offline: Deploy is overdue (ETA 10:00)',
      'Missed while offline: Review is overdue (ETA 11:00)',
      'Missed while offline: Review — ETA 11:00',
      'Missed while offline: Standup — alarm',
    ]);
    expect(rows.every((n) => n.late)).toBe(true);
    expect(alarmsRepo.list(db).every((a) => a.firedAt === iso(T0 + 3 * HOUR + MIN))).toBe(true);

    const third = makeScheduler();
    await third.start();
    await third.stop();
    expect(notificationsRepo.list(db)).toHaveLength(4);
  });

  it('repeat re-notify every 10 min until ack', async () => {
    const settings = settingsRepo.get(db);
    settingsRepo.put(db, {
      ...settings,
      attention: { ...settings.attention, alarmRepeatMs: 10 * MIN },
    });
    const task = addTask({ title: 'Take meds' });
    const alarm = addAlarm(task, { kind: 'at', at: iso(T0 + 5 * MIN) });
    const scheduler = makeScheduler();

    expect((await runAt(scheduler, T0 + 5 * MIN)).fired).toBe(1);
    expect((await runAt(scheduler, T0 + 14 * MIN)).reNotified).toBe(0);
    expect((await runAt(scheduler, T0 + 15 * MIN)).reNotified).toBe(1);
    expect((await runAt(scheduler, T0 + 15 * MIN + 15_000)).reNotified).toBe(0);
    expect((await runAt(scheduler, T0 + 25 * MIN)).reNotified).toBe(1);

    createTaskService({ db, bus, clock, tz: 'UTC' }).ack(task.id);

    expect((await runAt(scheduler, T0 + 35 * MIN)).reNotified).toBe(0);
    expect((await runAt(scheduler, T0 + 45 * MIN)).reNotified).toBe(0);

    const rows = notificationsRepo.list(db).filter((n) => n.alarmId === alarm.id);
    expect(rows).toHaveLength(3);
    expect(rows.every((n) => n.level === 2 && n.message === 'Take meds — alarm' && !n.late)).toBe(true);
  });

  it('a per-alarm repeat interval overrides the setting, and repeats restart after re-arm', async () => {
    const task = addTask({ title: 'Stretch', eta: iso(T0 + 30 * MIN), notifyAtEta: false });
    const alarm = addAlarm(task, { kind: 'before_eta', offsetMs: 25 * MIN, repeatEveryMs: 5 * MIN });
    const scheduler = makeScheduler();

    await runAt(scheduler, T0 + 5 * MIN);
    expect((await runAt(scheduler, T0 + 10 * MIN)).reNotified).toBe(1);

    // Moving the ETA re-arms the alarm; its repeats count again from the new firing.
    clock.set(T0 + 11 * MIN);
    createTaskService({ db, bus, clock, tz: 'UTC' }).patch(task.id, { eta: iso(T0 + 60 * MIN) });
    expect(alarmsRepo.get(db, alarm.id).firedAt).toBeNull();

    expect((await runAt(scheduler, T0 + 35 * MIN)).fired).toBe(1);
    expect((await runAt(scheduler, T0 + 40 * MIN)).reNotified).toBe(1);
  });

  it('changing the repeat interval mid-ring keeps repeating', async () => {
    const setRepeat = (ms: number) => {
      const settings = settingsRepo.get(db);
      settingsRepo.put(db, { ...settings, attention: { ...settings.attention, alarmRepeatMs: ms } });
    };
    setRepeat(5 * MIN);
    const task = addTask({ title: 'Take meds' });
    addAlarm(task, { kind: 'at', at: iso(T0 + 5 * MIN) });
    const scheduler = makeScheduler();

    await runAt(scheduler, T0 + 5 * MIN);
    for (const at of [10, 15, 20]) {
      expect((await runAt(scheduler, T0 + at * MIN)).reNotified).toBe(1);
    }

    // Repeat 2 of the 10 min cadence is not repeat 2 of the 5 min one.
    setRepeat(10 * MIN);
    expect((await runAt(scheduler, T0 + 25 * MIN)).reNotified).toBe(1);
    expect((await runAt(scheduler, T0 + 30 * MIN)).reNotified).toBe(0);
    expect((await runAt(scheduler, T0 + 35 * MIN)).reNotified).toBe(1);
  });

  it('a failing trigger is logged and skipped; later steps run and committed notifications are delivered', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ring = addTask({ title: 'Ring' });
    addAlarm(ring, { kind: 'at', at: iso(T0 + MIN) });
    // A malformed row: formatting its ETA throws in steps 1 and 2.
    const broken = addTask({ title: 'Broken', eta: 'not-a-date' });
    addAlarm(broken, { kind: 'before_eta', offsetMs: MIN });
    const stuck = addTask({ title: 'Stuck', holdUntil: iso(T0 + MIN) });
    const wakes = addTask({ title: 'Wakes', holdUntil: iso(T0 + MIN) });
    const done = addTask({ title: 'Done', status: 'landed', landedAt: iso(T0 - 3 * HOUR) });
    // An injected storage failure for one row in step 4.
    db.exec(`CREATE TRIGGER fail_wake BEFORE UPDATE OF hold_until ON task
      WHEN OLD.id = '${stuck.id}' BEGIN SELECT RAISE(ABORT, 'injected failure'); END`);

    try {
      const report = await runAt(makeScheduler(), T0 + 2 * MIN);

      expect(report).toMatchObject({ fired: 1, woke: 1, archived: 1 });
      const [note] = rowsFor(ring.id);
      expect(events).toContainEqual({
        type: 'notification',
        data: expect.objectContaining({ id: note.id }),
        quiet: false,
      });
      expect(rowsFor(broken.id)).toHaveLength(0);
      expect(tasksRepo.get(db, stuck.id).holdUntil).toBe(iso(T0 + MIN));
      expect(tasksRepo.get(db, wakes.id).holdUntil).toBeNull();
      expect(tasksRepo.get(db, done.id).archivedAt).toBe(iso(T0 + 2 * MIN));
      expect(errors).toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });

  it('a failing scheduled backup is logged; the cleanup still runs and notifications are delivered', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tmp = mkdtempSync(join(tmpdir(), 'slipstream-scheduler-'));
    const backupDir = join(tmp, 'backups');
    writeFileSync(backupDir, 'a file where the backups directory should be');
    const s = settingsRepo.get(db);
    settingsRepo.put(db, { ...s, backup: { ...s.backup, schedule: 'daily' } });
    const ring = addTask({ title: 'Ring' });
    addAlarm(ring, { kind: 'at', at: iso(T0 + MIN) });
    const old = addTask({ title: 'Old', archivedAt: iso(T0 - 91 * 24 * HOUR) });
    const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz: 'UTC' });
    const scheduler = createScheduler({ db, bus, clock, dispatcher, tz: 'UTC', backupDir });

    try {
      const report = await runAt(scheduler, T0 + 2 * MIN);

      expect(report).toMatchObject({ fired: 1, backedUp: false, cleanedUp: true });
      expect(tasksRepo.get(db, old.id).trashedAt).toBe(iso(T0 + 2 * MIN));
      const [note] = rowsFor(ring.id);
      expect(events).toContainEqual({
        type: 'notification',
        data: expect.objectContaining({ id: note.id }),
        quiet: false,
      });
      expect(errors).toHaveBeenCalledWith('Scheduler step scheduledBackup failed:', expect.any(Error));

      // The failed run counts as today's: it waits for the next slot instead of failing every tick.
      errors.mockClear();
      expect((await runAt(scheduler, T0 + 3 * MIN)).backedUp).toBe(false);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('fires normally when the server zone is not a valid IANA name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const task = addTask({ title: 'Call home', eta: iso(T0 + 30 * MIN) });
    addAlarm(task, { kind: 'before_eta', offsetMs: 0 });

    try {
      const report = await runAt(makeScheduler(':/etc/localtime'), T0 + 30 * MIN + 10_000);

      expect(report.fired).toBe(2);
      expect(rowsFor(task.id).map((n) => n.message).sort()).toEqual([
        expect.stringMatching(/^Call home is overdue \(ETA \d{1,2}:\d{2}( [AP]M)?\)$/),
        expect.stringMatching(/^Call home — ETA \d{1,2}:\d{2}( [AP]M)?$/),
      ]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(':/etc/localtime'));
    } finally {
      warn.mockRestore();
    }
  });

  it('start arms a precise timeout to the next due instant, and poke runs promptly', async () => {
    const tea = addTask({ title: 'Tea', eta: iso(T0 + 5 * MIN + 3000) });
    const scheduler = makeScheduler();
    await scheduler.start();

    for (let i = 0; i < 20; i++) {
      clock.advance(15_000);
      await flush();
    }
    expect(rowsFor(tea.id)).toHaveLength(0);

    clock.advance(3000);
    await flush();
    expect(rowsFor(tea.id)).toHaveLength(1);
    expect(rowsFor(tea.id)[0].createdAt).toBe(iso(T0 + 5 * MIN + 3000));

    const late = addTask({ title: 'Already overdue', eta: iso(clock.now() - 1000) });
    scheduler.poke();
    clock.advance(0);
    await flush();
    expect(rowsFor(late.id)).toHaveLength(1);

    await scheduler.stop();
  });

  describe('a change of the ETA rules announces no task that was already overdue', () => {
    const DAY = 24 * HOUR;
    async function api() {
      const app = buildApp({ db, bus, config: loadConfig({ HOST: '127.0.0.1' }), clock, tz: 'UTC' });
      await app.ready();
      const send = async (method: 'PATCH', url: string, payload: object) => {
        const res = await app.inject({ method, url, payload, headers: { 'content-type': 'application/json' } });
        expect(res.statusCode, res.payload).toBe(200);
        return res.json();
      };
      return { app, send };
    }

    it('turning Notify at ETA on, globally or per board', async () => {
      const { app, send } = await api();
      const scheduler = makeScheduler();
      clock.set(T0);
      await send('PATCH', '/api/settings', { attention: { notifyAtEta: false } });
      const before = addTask({ title: 'Overdue before', eta: iso(T0 + 5 * MIN) });
      expect((await runAt(scheduler, T0 + 10 * MIN)).fired).toBe(0);

      clock.set(T0 + 20 * MIN);
      await send('PATCH', '/api/settings', { attention: { notifyAtEta: true } });
      expect((await runAt(scheduler, T0 + 21 * MIN)).fired).toBe(0);
      expect(rowsFor(before.id)).toEqual([]);

      // A task that goes overdue after the change is announced, on time
      const after = addTask({ title: 'Overdue after', eta: iso(T0 + 30 * MIN) });
      expect((await runAt(scheduler, T0 + 30 * MIN)).fired).toBe(1);
      expect(rowsFor(after.id)).toMatchObject([{ level: 3, late: false }]);

      // The same per board
      const muted = boardsRepo.get(db, board.id);
      clock.set(T0 + 31 * MIN);
      await send('PATCH', `/api/boards/${board.id}`, { version: muted.version, notifyAtEta: false });
      const quiet = addTask({ title: 'On a quiet board', eta: iso(T0 + 35 * MIN) });
      expect((await runAt(scheduler, T0 + 40 * MIN)).fired).toBe(0);
      clock.set(T0 + 45 * MIN);
      await send('PATCH', `/api/boards/${board.id}`, { version: muted.version + 1, notifyAtEta: null });
      expect((await runAt(scheduler, T0 + 46 * MIN)).fired).toBe(0);
      expect(rowsFor(quiet.id)).toEqual([]);
      await app.close();
    });

    it('keeping notifications longer', async () => {
      const { app, send } = await api();
      const scheduler = makeScheduler();
      // Overdue for 40 days: past the 30-day log, so not announced
      const old = addTask({ title: 'Long overdue', eta: iso(T0 - 40 * DAY) });
      expect((await runAt(scheduler, T0)).fired).toBe(0);

      clock.set(T0 + MIN);
      await send('PATCH', '/api/settings', { cleanup: { notificationRetentionMs: 60 * DAY } });
      expect((await runAt(scheduler, T0 + 2 * MIN)).fired).toBe(0);
      expect(rowsFor(old.id)).toEqual([]);
      await app.close();
    });

    it('restoring a backup that turns Notify at ETA on', async () => {
      const scheduler = makeScheduler();
      const settings = settingsRepo.get(db);
      settingsRepo.put(db, { ...settings, attention: { ...settings.attention, notifyAtEta: false } });
      const before = addTask({ title: 'Overdue before', eta: iso(T0 + 5 * MIN) });
      expect((await runAt(scheduler, T0 + 10 * MIN)).fired).toBe(0);

      // A backup of this data, with Notify at ETA on
      const file = JSON.parse(JSON.stringify(exportAll(db, { includeSecrets: false, now: T0 + 15 * MIN })));
      file.data.settings.attention.notifyAtEta = true;
      const dir = mkdtempSync(join(tmpdir(), 'slipstream-restore-'));
      try {
        clock.set(T0 + 20 * MIN);
        restoreAll(db, file, { dir, now: clock.now() });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      expect(settingsRepo.get(db).attention.notifyAtEta).toBe(true);

      expect((await runAt(scheduler, T0 + 21 * MIN)).fired).toBe(0);
      expect(rowsFor(before.id)).toEqual([]);
      const after = addTask({ title: 'Overdue after', eta: iso(T0 + 30 * MIN) });
      expect((await runAt(scheduler, T0 + 30 * MIN)).fired).toBe(1);
      expect(rowsFor(after.id)).toMatchObject([{ level: 3, late: false }]);
    });

    it('a task added after the change with an ETA already past is announced', async () => {
      const scheduler = makeScheduler();
      const file = JSON.parse(JSON.stringify(exportAll(db, { includeSecrets: false, now: T0 })));
      const dir = mkdtempSync(join(tmpdir(), 'slipstream-restore-'));
      try {
        clock.set(T0 + 20 * MIN);
        restoreAll(db, file, { dir, now: clock.now() });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }

      // Added after the restore, due before it: the demo, or a task typed in late
      clock.set(T0 + 21 * MIN);
      const late = addTask({ title: 'Typed in late', eta: iso(T0 + 5 * MIN) });
      expect((await runAt(scheduler, T0 + 21 * MIN)).fired).toBe(1);
      expect(rowsFor(late.id)).toMatchObject([{ level: 3, late: false }]);
    });

    it('a hold that ends after the change still announces its task', async () => {
      const { app, send } = await api();
      const scheduler = makeScheduler();
      clock.set(T0);
      await send('PATCH', '/api/settings', { attention: { notifyAtEta: false } });
      const held = addTask({ title: 'Held', eta: iso(T0 + 5 * MIN), holdUntil: iso(T0 + 60 * MIN) });

      clock.set(T0 + 20 * MIN);
      await send('PATCH', '/api/settings', { attention: { notifyAtEta: true } });
      expect((await runAt(scheduler, T0 + 30 * MIN)).fired).toBe(0);
      expect((await runAt(scheduler, T0 + 60 * MIN)).fired).toBe(1);
      expect(rowsFor(held.id)).toMatchObject([{ level: 3, late: false }]);
      await app.close();
    });
  });
});

describe('serverTimeZone', () => {
  it('keeps a valid zone and replaces an invalid one with a valid fallback', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(serverTimeZone('Europe/Amsterdam')).toBe('Europe/Amsterdam');
      const fallback = serverTimeZone('CET-1CEST');
      expect(fallback).not.toBe('CET-1CEST');
      expect(() => new Intl.DateTimeFormat('en-US', { timeZone: fallback })).not.toThrow();
      expect(fallback.length).toBeGreaterThan(0);
    } finally {
      warn.mockRestore();
    }
  });

});
