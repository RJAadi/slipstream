import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ulid } from 'ulid';
import { openDb, migrate, type DatabaseSync } from '../src/db/db.ts';
import { seed } from '../src/seed.ts';
import { fakeClock, serverTimeZone } from '../src/scheduler/clock.ts';
import { EventBus } from '../src/events.ts';
import { createTaskService } from '../src/services/tasks.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as alarmsRepo from '../src/repo/alarms.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import type { Task } from '../../shared/src/types.ts';
import { TaskCreate } from '../../shared/src/schemas.ts';
import { failingSync } from './helpers.ts';
import { rawAttention } from '../../shared/src/attention.ts';

describe('tasks service', () => {
  let db: DatabaseSync;
  let bus: EventBus;
  const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
  let scheduler: { poke: () => void };
  let service: ReturnType<typeof createTaskService>;
  let mainBoardId: string;

  beforeEach(async () => {
    db = openDb(':memory:');
    migrate(db);
    await seed(db, clock);

    bus = new EventBus();
    scheduler = { poke: () => {} };
    service = createTaskService({ db, bus, clock, scheduler, tz: serverTimeZone(null) });

    // Get main board id
    const boards = boardsRepo.list(db);
    mainBoardId = boards.find((b) => b.placement === 'main')!.id;

    // Set timezone in settings for repeat tests
    const settings = settingsRepo.get(db);
    settings.display.timeZone = 'Europe/Amsterdam';
    settingsRepo.put(db, settings);
  });

  it('land with weekly repeat spawns next with unchecked checklist and copied alarms', () => {
    // Create a task with repeat, checklist, and alarm
    const task = service.create({
      boardId: mainBoardId,
      title: 'Weekly review',
      repeat: {
        freq: 'week',
        interval: 1,
        anchor: 'landed',
      },
      eta: '2026-12-13T14:00:00Z',
      checklist: [
        { id: ulid(), text: 'Item 1', done: false },
        { id: ulid(), text: 'Item 2', done: true },
      ],
      alarms: [
        {
          kind: 'before_eta',
          offsetMs: 15 * 60 * 1000, // 15 min before
        },
      ],
    });

    // Mark checklist items as done
    const updated = tasksRepo.update(
      db,
      task.id,
      {
        checklist: task.checklist.map((item) => ({ ...item, done: true })),
      },
      task.version,
      new Date(clock.now()).toISOString()
    );

    // Land the task
    const { task: landed, next } = service.land(task.id);

    expect(landed.status).toBe('landed');
    expect(landed.landedAt).toBe('2026-12-13T12:00:00.000Z');
    expect(next).not.toBeNull();

    // Check spawned next task
    expect(next!.title).toBe('Weekly review');
    expect(next!.status).toBe('todo');
    expect(next!.repeatParentId).toBe(task.id);
    expect(next!.checklist).toHaveLength(2);
    expect(next!.checklist[0].done).toBe(false);
    expect(next!.checklist[1].done).toBe(false);

    // Check ETA is next week (landed at 12:00, next occurrence after that with anchor='landed')
    const nextEta = Date.parse(next!.eta!);
    expect(nextEta).toBeGreaterThan(Date.parse(landed.landedAt!));

    // Check alarms are copied
    const nextAlarms = alarmsRepo
      .list(db)
      .filter((a) => a.taskId === next!.id);
    expect(nextAlarms).toHaveLength(1);
    expect(nextAlarms[0].kind).toBe('before_eta');
    expect(nextAlarms[0].offsetMs).toBe(15 * 60 * 1000);
    expect(nextAlarms[0].firedAt).toBeNull();
    expect(nextAlarms[0].acknowledgedAt).toBeNull();
  });

  it('unland deletes untouched spawned next', () => {
    // Create a repeating task
    const task = service.create({
      boardId: mainBoardId,
      title: 'Daily standup',
      repeat: {
        freq: 'day',
        interval: 1,
        anchor: 'landed',
      },
    });

    // Land it to spawn next
    const { next } = service.land(task.id);
    expect(next).not.toBeNull();
    expect(next!.version).toBe(1);

    // Unland - should delete the spawned next
    service.unland(task.id);

    // Check the original task is unlanded
    const unlanded = tasksRepo.get(db, task.id);
    expect(unlanded.status).toBe('todo');
    expect(unlanded.landedAt).toBeNull();

    // Check spawned next is deleted
    expect(() => tasksRepo.get(db, next!.id)).toThrow();
  });

  it('hold in past → 400', () => {
    const task = service.create({
      boardId: mainBoardId,
      title: 'Test task',
    });

    // Try to hold until a time in the past
    expect(() => {
      service.hold(task.id, '2026-12-13T11:00:00Z');
    }).toThrow(expect.objectContaining({ statusCode: 400, code: 'hold_in_past' }));
  });

  it('eta change resets ackLevel and re-arms future alarms', () => {
    // Create a task with an alarm
    const task = service.create({
      boardId: mainBoardId,
      title: 'Important meeting',
      eta: '2026-12-13T14:00:00Z',
      alarms: [
        {
          kind: 'before_eta',
          offsetMs: 15 * 60 * 1000, // 15 min before
        },
      ],
    });

    // Get the alarm
    let alarms = alarmsRepo.list(db).filter((a) => a.taskId === task.id);
    expect(alarms).toHaveLength(1);
    const alarmId = alarms[0].id;

    // Advance clock past the fire time
    clock.set(Date.parse('2026-12-13T13:50:00Z'));

    // Mark alarm as fired and acknowledged
    alarmsRepo.update(
      db,
      alarmId,
      {
        firedAt: new Date(clock.now()).toISOString(),
        acknowledgedAt: new Date(clock.now()).toISOString(),
      },
      alarms[0].version,
      new Date(clock.now()).toISOString()
    );

    // Acknowledge the task (set ackLevel)
    service.ack(task.id);
    let acked = tasksRepo.get(db, task.id);
    expect(acked.ackLevel).toBeGreaterThan(0);

    // Change ETA to future
    service.patch(task.id, {
      version: acked.version,
      eta: '2026-12-13T16:00:00Z',
    });

    // Check ackLevel is reset
    const updated = tasksRepo.get(db, task.id);
    expect(updated.ackLevel).toBe(0);

    // Check alarm is re-armed (firedAt and acknowledgedAt reset)
    alarms = alarmsRepo.list(db).filter((a) => a.taskId === task.id);
    expect(alarms[0].firedAt).toBeNull();
    expect(alarms[0].acknowledgedAt).toBeNull();
  });

  it('create ranks each new task after the board\'s highest rank', () => {
    const ranks: string[] = [];
    for (let i = 0; i < 4; i++) {
      ranks.push(service.create({ boardId: mainBoardId, title: `Task ${i}` }).manualRank);
      clock.advance(1000);
    }

    expect(new Set(ranks).size).toBe(4);
    expect([...ranks].sort()).toEqual(ranks);
  });

  it('create treats an empty or invalid rank on the board as absent', () => {
    const iso = new Date(clock.now()).toISOString();
    const ranked = tasksRepo.insert(db, { boardId: mainBoardId, title: 'Ranked', manualRank: 'a3' }, iso);
    tasksRepo.insert(db, { boardId: mainBoardId, title: 'Empty rank', manualRank: '' }, iso);
    tasksRepo.insert(db, { boardId: mainBoardId, title: 'Invalid rank', manualRank: 'not a rank' }, iso);

    const task = service.create({ boardId: mainBoardId, title: 'New task' });
    expect(task.manualRank > ranked.manualRank).toBe(true);

    // A board whose only rank is invalid starts over
    const otherBoardId = boardsRepo.list(db).find((b) => b.placement === 'standby')!.id;
    tasksRepo.insert(db, { boardId: otherBoardId, title: 'Empty rank', manualRank: '' }, iso);
    expect(service.create({ boardId: otherBoardId, title: 'New task' }).manualRank).toBe('a0');
  });

  it('move between manual neighbours yields rank between', () => {
    // Create three tasks with valid fractional-indexing keys
    const task1 = service.create({
      boardId: mainBoardId,
      title: 'Task 1',
      manualRank: 'a0',
    });
    const task2 = service.create({
      boardId: mainBoardId,
      title: 'Task 2',
      manualRank: 'a2',
    });
    const task3 = service.create({
      boardId: mainBoardId,
      title: 'Task 3',
      manualRank: 'a4',
    });

    // Move task3 between task1 and task2
    service.move(task3.id, {
      boardId: mainBoardId,
      afterId: task1.id,
      beforeId: task2.id,
    });

    const moved = tasksRepo.get(db, task3.id);
    // Verify rank is between task1 and task2 (string comparison works for fractional-indexing)
    expect(moved.manualRank > task1.manualRank).toBe(true);
    expect(moved.manualRank < task2.manualRank).toBe(true);
  });

  it('a move with no neighbours goes after the board’s highest rank, as a new task does', () => {
    const iso = new Date(clock.now()).toISOString();
    const target = boardsRepo.insert(db, { name: 'Target', placement: 'main', position: 9 }, iso);
    tasksRepo.insert(db, { boardId: target.id, title: 'Low', manualRank: 'a5' }, iso);
    const highest = tasksRepo.insert(db, { boardId: target.id, title: 'High', manualRank: 'a7' }, iso);
    // Trashed and archived tasks don't count, as for create
    tasksRepo.insert(db, { boardId: target.id, title: 'Trashed', manualRank: 'b5', trashedAt: iso }, iso);
    tasksRepo.insert(db, { boardId: target.id, title: 'Archived', manualRank: 'b6', archivedAt: iso }, iso);
    const first = service.create({ boardId: mainBoardId, title: 'First' });
    const second = service.create({ boardId: mainBoardId, title: 'Second' });

    const ranks = [first, second].map((t) => service.move(t.id, { boardId: target.id }).manualRank);

    expect(ranks[0] > highest.manualRank).toBe(true);
    expect(ranks[1] > ranks[0]).toBe(true);
    expect(ranks[1] < 'b5').toBe(true);
    // A task created there now goes after both
    expect(service.create({ boardId: target.id, title: 'Third' }).manualRank > ranks[1]).toBe(true);
  });

  it('restore from archive returns as todo', () => {
    // Create and land a task
    const task = service.create({
      boardId: mainBoardId,
      title: 'Completed work',
    });

    service.land(task.id);
    let landed = tasksRepo.get(db, task.id);
    expect(landed.status).toBe('landed');
    expect(landed.landedAt).not.toBeNull();

    // Archive it manually (would normally happen via cleanup)
    tasksRepo.update(
      db,
      task.id,
      { archivedAt: new Date(clock.now()).toISOString() },
      landed.version,
      new Date(clock.now()).toISOString()
    );

    // Restore from archive
    service.restore(task.id);

    const restored = tasksRepo.get(db, task.id);
    expect(restored.status).toBe('todo');
    expect(restored.archivedAt).toBeNull();
    expect(restored.landedAt).toBeNull();
  });

  it('destroy only from trash', () => {
    // Create a task
    const task = service.create({
      boardId: mainBoardId,
      title: 'Normal task',
    });

    // Try to destroy without trashing first
    expect(() => {
      service.destroy(task.id);
    }).toThrow();

    // Trash it
    service.trash(task.id);

    // Now destroy should work
    service.destroy(task.id);

    // Task should be deleted
    expect(() => tasksRepo.get(db, task.id)).toThrow();
  });

  it('ack sets ackLevel to current level and acks notifications', () => {
    // Create a task with ETA in the past (overdue)
    const task = service.create({
      boardId: mainBoardId,
      title: 'Overdue task',
      eta: '2026-12-13T11:00:00Z', // 1 hour ago
    });

    // Create an unacknowledged notification for this task
    const now = new Date(clock.now()).toISOString();
    notificationsRepo.insert(
      db,
      {
        taskId: task.id,
        level: 3,
        message: 'Task overdue',
        late: true,
      },
      now
    );

    // Acknowledge the task
    service.ack(task.id);

    const acked = tasksRepo.get(db, task.id);
    expect(acked.ackLevel).toBe(3); // Overdue level
    expect(acked.ackAt).toBe(now);

    // Check notifications are acknowledged
    const notifications = notificationsRepo
      .list(db)
      .filter((n) => n.taskId === task.id);
    expect(notifications).toHaveLength(1);
    expect(notifications[0].acknowledgedAt).not.toBeNull();
  });

  it('create with invalid explicit boardId → 404', () => {
    expect(() => {
      service.create({
        boardId: 'nonexistent-board-id',
        title: 'Task with bad board',
      });
    }).toThrow();
  });

  it('move with cross-board neighbour → 400', () => {
    // Create two boards
    const boards = boardsRepo.list(db);
    const board1 = boards[0];

    const board2 = boardsRepo.insert(
      db,
      {
        name: 'Second Board',
        placement: 'main',
        sortMode: 'manual',
        position: 2,
      },
      new Date(clock.now()).toISOString()
    );

    // Create tasks on different boards
    const task1 = service.create({
      boardId: board1.id,
      title: 'Task on board 1',
      manualRank: 'a0',
    });

    const task2 = service.create({
      boardId: board2.id,
      title: 'Task on board 2',
      manualRank: 'a0',
    });

    // Try to move task2 to board2 with task1 as afterId (should fail - task1 is on board1, not board2)
    expect(() => {
      service.move(task2.id, {
        boardId: board2.id,
        afterId: task1.id, // This is on board1, not board2
      });
    }).toThrow(/different board|invalid_position/);
  });

  it('land transaction rollback on failure leaves task unchanged and emits no events', () => {
    // Create a repeating task
    const task = service.create({
      boardId: mainBoardId,
      title: 'Weekly review',
      repeat: {
        freq: 'week',
        interval: 1,
        anchor: 'landed',
      },
    });

    // Track events emitted
    const events: any[] = [];
    const unsub = bus.subscribe((event) => {
      events.push(event);
    });
    const initialEventCount = events.length;

    // Get current state
    const beforeLand = tasksRepo.get(db, task.id);
    const tasksBefore = tasksRepo.list(db, { scope: 'all' });

    // Try to land - should fail during spawn
    expect(() => {
      failingSync(db, 'INSERT ON task', () => service.land(task.id), 'NEW.repeat_parent_id IS NOT NULL');
    }).toThrow(/forced failure|ABORT/);

    // Verify original task is unchanged (transaction rolled back)
    const afterFailedLand = tasksRepo.get(db, task.id);
    expect(afterFailedLand.status).toBe(beforeLand.status);
    expect(afterFailedLand.landedAt).toBe(beforeLand.landedAt);
    expect(afterFailedLand.version).toBe(beforeLand.version);

    // Verify no new task was created
    const tasksAfter = tasksRepo.list(db, { scope: 'all' });
    expect(tasksAfter.length).toBe(tasksBefore.length);

    // Verify no events were emitted for the failed operation
    expect(events.length).toBe(initialEventCount);

    unsub();
  });

  const MIN = 60_000;
  const DAY = 24 * 60 * MIN;
  const at = (ms: number) => new Date(ms).toISOString();
  const alarmsOf = (taskId: string) => alarmsRepo.list(db).filter((a) => a.taskId === taskId);

  it('land moves a fixed-time alarm with the ETA, keeping its distance from it', () => {
    const eta = clock.now() + DAY;
    const task = service.create({
      boardId: mainBoardId,
      title: 'Weekly report',
      eta: at(eta),
      repeat: { freq: 'week', interval: 1, anchor: 'eta' },
      alarms: [
        { kind: 'at', at: at(eta - 30 * MIN) },
        { kind: 'before_eta', offsetMs: 15 * MIN },
      ],
    });
    // The fixed-time alarm went off and was acknowledged before the landing
    for (const alarm of alarmsOf(task.id).filter((a) => a.kind === 'at')) {
      alarmsRepo.update(db, alarm.id, { firedAt: at(clock.now()), acknowledgedAt: at(clock.now()) }, alarm.version, at(clock.now()));
    }

    const { next } = service.land(task.id);

    expect(next!.eta).toBe(at(eta + 7 * DAY));
    const copied = alarmsOf(next!.id);
    expect(copied).toHaveLength(2);
    expect(copied.find((a) => a.kind === 'at')).toMatchObject({ at: at(eta + 7 * DAY - 30 * MIN), firedAt: null, acknowledgedAt: null });
    expect(copied.find((a) => a.kind === 'before_eta')).toMatchObject({ offsetMs: 15 * MIN, at: null, firedAt: null });
  });

  it('land leaves out a fixed-time alarm only when the task had no ETA to place it by', () => {
    const undated = service.create({
      boardId: mainBoardId,
      title: 'Water the plants',
      repeat: { freq: 'day', interval: 1, anchor: 'landed' },
      alarms: [{ kind: 'at', at: at(clock.now() + 2 * DAY) }],
    });
    const { next: undatedNext } = service.land(undated.id);
    expect(undatedNext!.eta).not.toBeNull();
    expect(alarmsOf(undatedNext!.id)).toEqual([]);

    // Two days before a daily ETA: on the next occurrence that time has passed, so the alarm
    // comes over gone off and acknowledged; the one 5 min before the ETA is armed
    const eta = clock.now() + 60 * MIN;
    const early = service.create({
      boardId: mainBoardId,
      title: 'Daily check',
      eta: at(eta),
      repeat: { freq: 'day', interval: 1, anchor: 'eta' },
      alarms: [{ kind: 'at', at: at(eta - 2 * DAY) }, { kind: 'before_eta', offsetMs: 5 * MIN }],
    });
    const { next: earlyNext } = service.land(early.id);
    expect(earlyNext!.eta).toBe(at(eta + DAY));
    const copied = alarmsOf(earlyNext!.id);
    expect(copied.find((a) => a.kind === 'at')).toMatchObject({ at: at(eta - DAY), firedAt: at(clock.now()), acknowledgedAt: at(clock.now()) });
    expect(copied.find((a) => a.kind === 'before_eta')).toMatchObject({ firedAt: null, acknowledgedAt: null });
  });

  it('landing a task that has already landed changes nothing and makes no second occurrence', () => {
    const task = service.create({
      boardId: mainBoardId,
      title: 'Daily standup',
      repeat: { freq: 'day', interval: 1, anchor: 'landed' },
    });
    const first = service.land(task.id);
    const events: unknown[] = [];
    const unsub = bus.subscribe((e) => events.push(e));

    const second = service.land(task.id);

    unsub();
    expect(second.next).toBeNull();
    expect(second.task).toEqual(first.task);
    expect(tasksRepo.list(db, { scope: 'all' }).filter((t) => t.repeatParentId === task.id)).toHaveLength(1);
    expect(events).toEqual([]);
  });

  it('unland deletes the spawned next with its alarms and notifications', () => {
    const task = service.create({
      boardId: mainBoardId,
      title: 'Daily standup',
      repeat: { freq: 'day', interval: 1, anchor: 'landed' },
      alarms: [{ kind: 'before_eta', offsetMs: 5 * MIN }],
    });
    const { next } = service.land(task.id);
    const [nextAlarm] = alarmsOf(next!.id);
    const notification = notificationsRepo.insertDeduped(
      db,
      { taskId: next!.id, level: 2, message: 'Daily standup', late: false, dedupeKey: `test:${next!.id}` },
      at(clock.now())
    )!;
    const events: any[] = [];
    const unsub = bus.subscribe((e) => events.push(e));

    service.unland(task.id);

    unsub();
    expect(notificationsRepo.list(db).filter((n) => n.taskId === next!.id)).toEqual([]);
    expect(events).toContainEqual({ type: 'delete', entity: 'notification', id: notification.id });
    expect(alarmsOf(next!.id)).toEqual([]);
    expect(events).toContainEqual({ type: 'delete', entity: 'alarm', id: nextAlarm.id });
  });

  it('duplicate of a landed task starts as an active task with fresh attention', () => {
    const eta = clock.now() + 60 * MIN;
    const task = service.create({
      boardId: mainBoardId,
      title: 'Pay rent',
      eta: at(eta),
      alarms: [
        { kind: 'at', at: at(clock.now() - 10 * MIN) },
        { kind: 'before_eta', offsetMs: 15 * MIN },
      ],
    });
    const now = at(clock.now());
    for (const alarm of alarmsOf(task.id).filter((a) => a.kind === 'at')) {
      alarmsRepo.update(db, alarm.id, { firedAt: now, acknowledgedAt: null }, alarm.version, now);
    }
    // Held once, a while ago; acknowledged; then landed
    const held = tasksRepo.get(db, task.id);
    tasksRepo.update(db, task.id, { holdUntil: at(clock.now() - 5 * MIN) }, held.version, now);
    service.ack(task.id);
    const { task: landed } = service.land(task.id);
    expect(landed).toMatchObject({ status: 'landed', ackLevel: 2 });

    const copy = service.duplicate(task.id);

    expect(copy).toMatchObject({ status: 'todo', landedAt: null, holdUntil: null, ackLevel: 0, ackAt: null, eta: at(eta) });
    const copied = alarmsOf(copy.id);
    expect(copied).toHaveLength(2);
    // The alarm whose time has passed came over as gone off and acknowledged, so the copy doesn't alert;
    // the one still ahead is armed
    const past = copied.find((a) => a.kind === 'at')!;
    expect(past.firedAt).not.toBeNull();
    expect(past.acknowledgedAt).not.toBeNull();
    expect(copied.find((a) => a.kind === 'before_eta')).toMatchObject({ firedAt: null, acknowledgedAt: null });
    expect(
      rawAttention(copy, copied, { now: clock.now(), dueSoonWindowMs: 15 * MIN, alarmLeadMs: 5 * MIN })
    ).toBe(0);
  });

  it('duplicate keeps a hold that is still ahead and the in-progress state', () => {
    const task = service.create({ boardId: mainBoardId, title: 'Draft the plan', status: 'in_progress' });
    const until = at(clock.now() + 2 * 60 * MIN);
    service.hold(task.id, until);

    expect(service.duplicate(task.id)).toMatchObject({ status: 'in_progress', holdUntil: until, landedAt: null });
  });

  it('land and duplicate rank after the board’s highest rank when the task’s own is empty', () => {
    const iso = at(clock.now());
    const ranked = tasksRepo.insert(db, { boardId: mainBoardId, title: 'Ranked', manualRank: 'a5' }, iso);
    const unranked = tasksRepo.insert(
      db,
      { boardId: mainBoardId, title: 'Restored', manualRank: '', repeat: { freq: 'day', interval: 1, anchor: 'landed' } },
      iso
    );

    const copy = service.duplicate(unranked.id);
    expect(copy.manualRank > ranked.manualRank).toBe(true);

    const { next } = service.land(unranked.id);
    expect(next!.manualRank > ranked.manualRank).toBe(true);
  });

  it('duplicate keeps the title within the 500-character limit', () => {
    const full = service.create({ boardId: mainBoardId, title: 'x'.repeat(500) });
    const copy = service.duplicate(full.id);
    expect(copy.title).toBe('x'.repeat(493) + ' (copy)');
    expect(TaskCreate.shape.title.safeParse(copy.title).success).toBe(true);

    // The cut never splits a character in two.
    const emoji = service.create({ boardId: mainBoardId, title: 'x'.repeat(492) + '🛫' + 'yyyy' });
    expect(service.duplicate(emoji.id).title).toBe('x'.repeat(492) + ' (copy)');

    const short = service.create({ boardId: mainBoardId, title: 'Book flights' });
    expect(service.duplicate(short.id).title).toBe('Book flights (copy)');
  });
});
