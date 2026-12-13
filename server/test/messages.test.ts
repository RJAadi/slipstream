import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers.ts';
import { seed, loadDemo } from '../src/seed.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { alarmMessage, etaMessage } from '../src/notify/messages.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import * as tasksRepo from '../src/repo/tasks.ts';

const AMSTERDAM = { tz: 'Europe/Amsterdam', hour12: false };

describe('notification messages', () => {
  it('words an alarm and an overdue ETA on the clock of the zone', () => {
    const task = { title: 'Call the dentist', eta: '2026-12-13T12:24:00.000Z' };
    expect(alarmMessage(task, AMSTERDAM)).toBe('Call the dentist — ETA 13:24');
    expect(alarmMessage(task, { tz: 'UTC', hour12: true })).toBe('Call the dentist — ETA 12:24 PM');
    expect(alarmMessage({ ...task, eta: null }, AMSTERDAM)).toBe('Call the dentist — alarm');
    expect(etaMessage(task, AMSTERDAM)).toBe('Call the dentist is overdue (ETA 13:24)');
  });

  it('gives the demo\'s fired alarm the scheduler\'s wording', async () => {
    const db = createTestDb();
    const clock = fakeClock(Date.parse('2026-12-13T12:00:00Z'));
    await seed(db, clock);
    await loadDemo(db, clock, AMSTERDAM.tz);

    const [notification] = notificationsRepo.list(db);
    const task = tasksRepo.get(db, notification.taskId!);
    expect(notification.message).toBe(alarmMessage(task, AMSTERDAM));
    db.close();
  });
});
