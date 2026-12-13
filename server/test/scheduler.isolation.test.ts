import { describe, it, expect, vi } from 'vitest';
import { createTestDb } from './helpers.ts';
import { seed } from '../src/seed.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { createScheduler } from '../src/scheduler/scheduler.ts';
import { createDispatcher } from '../src/notify/dispatcher.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as alarmsRepo from '../src/repo/alarms.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import type { ServerEvent } from '../../shared/src/types.ts';

// Make one whole step fail, as a future step or an unreadable table could.
vi.mock('../src/scheduler/steps.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/scheduler/steps.ts')>();
  return {
    ...actual,
    wakeHolds: () => {
      throw new Error('injected step failure');
    },
  };
});

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 14, 9, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();

describe('scheduler step isolation', () => {
  it('a failing step is logged; later steps run and committed notifications are delivered', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = createTestDb();
    const clock = fakeClock(T0);
    await seed(db, clock);
    const bus = new EventBus();
    const events: ServerEvent[] = [];
    bus.subscribe((e) => events.push(e));
    const boardId = boardsRepo.list(db).find((b) => b.placement === 'main')!.id;

    const ring = tasksRepo.insert(db, { boardId, title: 'Ring' }, iso(T0));
    alarmsRepo.insert(db, { taskId: ring.id, kind: 'at', at: iso(T0 + MIN) }, iso(T0));
    const held = tasksRepo.insert(db, { boardId, title: 'Held', holdUntil: iso(T0 + MIN) }, iso(T0));
    const done = tasksRepo.insert(
      db,
      { boardId, title: 'Done', status: 'landed', landedAt: iso(T0 - 3 * 60 * MIN) },
      iso(T0)
    );

    try {
      clock.set(T0 + 2 * MIN);
      const dispatcher = createDispatcher({ db, bus, clock, publicUrl: null, tz: 'UTC' });
      const report = await createScheduler({ db, bus, clock, dispatcher, tz: 'UTC' }).runDue(clock.now());

      expect(report).toMatchObject({ fired: 1, woke: 0, archived: 1 });
      const [note] = notificationsRepo.list(db).filter((n) => n.taskId === ring.id);
      expect(events).toContainEqual({
        type: 'notification',
        data: expect.objectContaining({ id: note.id }),
        quiet: false,
      });
      expect(tasksRepo.get(db, held.id).holdUntil).toBe(iso(T0 + MIN));
      expect(tasksRepo.get(db, done.id).archivedAt).toBe(iso(T0 + 2 * MIN));
      expect(errors).toHaveBeenCalledWith('Scheduler step wakeHolds failed:', expect.any(Error));
    } finally {
      errors.mockRestore();
      db.close();
    }
  });
});
