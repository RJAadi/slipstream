import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './helpers.ts';
import { seed } from '../src/seed.ts';
import { EventBus } from '../src/events.ts';
import { fakeClock } from '../src/scheduler/clock.ts';
import { createDispatcher } from '../src/notify/dispatcher.ts';
import { isQuiet } from '../src/notify/quiet.ts';
import { verifyAck } from '../src/notify/acktoken.ts';
import * as boardsRepo from '../src/repo/boards.ts';
import * as tasksRepo from '../src/repo/tasks.ts';
import * as channelsRepo from '../src/repo/channels.ts';
import * as notificationsRepo from '../src/repo/notifications.ts';
import * as settingsRepo from '../src/repo/settings.ts';
import * as secretsRepo from '../src/repo/secrets.ts';
import type { DatabaseSync } from '../src/db/db.ts';
import type { Notification, ServerEvent, Settings, Task } from '../../shared/src/types.ts';

const AT_2330_UTC = Date.UTC(2026, 11, 14, 23, 30);
const iso = (ms: number) => new Date(ms).toISOString();

interface Call {
  url: string;
  init: RequestInit;
}

describe('dispatcher', () => {
  let db: DatabaseSync;
  let bus: EventBus;
  let events: ServerEvent[];
  let clock: ReturnType<typeof fakeClock>;
  let calls: Call[];
  let boardId: string;

  const fetchStub = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{}', { status: 200 });
  };

  beforeEach(async () => {
    db = createTestDb();
    clock = fakeClock(AT_2330_UTC);
    await seed(db, clock);
    bus = new EventBus();
    events = [];
    bus.subscribe((e) => events.push(e));
    calls = [];
    boardId = boardsRepo.list(db).find((b) => b.placement === 'main')!.id;

    updateSettings((s) => ({
      ...s,
      quietHours: { enabled: true, start: '22:00', end: '07:00', allowUrgent: true },
    }));
    channelsRepo.insert(
      db,
      {
        enabled: true,
        config: { server: 'http://ntfy.test', topic: 'ss-test', token: null, priorityMap: [2, 3, 4, 5] },
      },
      iso(clock.now())
    );
  });

  afterEach(() => {
    db.close();
  });

  function updateSettings(fn: (s: Settings) => Settings): void {
    settingsRepo.put(db, fn(settingsRepo.get(db)));
  }

  function addTask(draft: Partial<Task>): Task {
    return tasksRepo.insert(db, { boardId, ...draft }, iso(clock.now()));
  }

  function notify(task: Task): Notification {
    return notificationsRepo.insert(
      db,
      { taskId: task.id, level: 2, message: `${task.title} — alarm` },
      iso(clock.now())
    );
  }

  function makeDispatcher(publicUrl: string | null = null) {
    return createDispatcher({ db, bus, clock, fetch: fetchStub, publicUrl, tz: 'UTC' });
  }

  it('quiet hours 22:00–07:00 suppress ntfy at 23:30 but allow Urgent when allowUrgent', async () => {
    const dispatcher = makeDispatcher();
    const normal = addTask({ title: 'Water plants', priority: 1 });
    const urgent = addTask({ title: 'Server down', priority: 3 });

    const quietNote = notify(normal);
    await dispatcher.deliver(quietNote, normal);
    expect(calls).toHaveLength(0);
    expect(notificationsRepo.get(db, quietNote.id).deliveries).toEqual({});

    const urgentNote = notify(urgent);
    await dispatcher.deliver(urgentNote, urgent);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].init.body as string)).toMatchObject({
      topic: 'ss-test',
      title: 'Server down',
      message: 'Server down — alarm',
      priority: 5,
    });
    expect(notificationsRepo.get(db, urgentNote.id).deliveries).toEqual({
      ntfy: { ok: true, at: iso(AT_2330_UTC) },
    });

    updateSettings((s) => ({ ...s, quietHours: { ...s.quietHours, allowUrgent: false } }));
    await dispatcher.deliver(notify(urgent), urgent);
    expect(calls).toHaveLength(1);

    clock.set(Date.UTC(2026, 11, 15, 7, 30));
    await dispatcher.deliver(notify(normal), normal);
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[1].init.body as string).priority).toBe(3);
  });

  it('always emits in-app event with quiet flag', async () => {
    const dispatcher = makeDispatcher();
    const task = addTask({ title: 'Water plants' });

    const atNight = notify(task);
    await dispatcher.deliver(atNight, task);
    expect(events).toContainEqual({
      type: 'notification',
      data: expect.objectContaining({ id: atNight.id }),
      quiet: true,
    });

    clock.set(Date.UTC(2026, 11, 15, 12, 0));
    const atNoon = notify(task);
    await dispatcher.deliver(atNoon, task);
    expect(events).toContainEqual({
      type: 'notification',
      data: expect.objectContaining({ id: atNoon.id }),
      quiet: false,
    });

    // Urgent bypasses quiet hours for every channel when allowed, so the flag
    // clients use to hold back browser notifications follows suit.
    clock.set(AT_2330_UTC);
    const urgent = addTask({ title: 'Server down', priority: 3 });
    const urgentNote = notify(urgent);
    await dispatcher.deliver(urgentNote, urgent);
    expect(events).toContainEqual({
      type: 'notification',
      data: expect.objectContaining({ id: urgentNote.id }),
      quiet: false,
    });

    updateSettings((s) => ({ ...s, quietHours: { ...s.quietHours, allowUrgent: false } }));
    const heldNote = notify(urgent);
    await dispatcher.deliver(heldNote, urgent);
    expect(events).toContainEqual({
      type: 'notification',
      data: expect.objectContaining({ id: heldNote.id }),
      quiet: true,
    });
    expect(calls).toHaveLength(2);

    // Still emitted in-app when no ntfy channel is enabled.
    clock.set(Date.UTC(2026, 11, 15, 12, 0));
    const channel = channelsRepo.list(db)[0];
    channelsRepo.update(db, channel.id, { enabled: false }, channel.version, iso(clock.now()));
    const offline = notify(task);
    await dispatcher.deliver(offline, task);
    expect(events).toContainEqual({
      type: 'notification',
      data: expect.objectContaining({ id: offline.id }),
      quiet: false,
    });
    expect(calls).toHaveLength(2);
  });

  it('sends click and acknowledge URLs only when PUBLIC_URL is set', async () => {
    clock.set(Date.UTC(2026, 11, 15, 12, 0));
    const task = addTask({ title: 'Call dentist', notes: 'Ask about the\nfilling' });

    await makeDispatcher().deliver(notify(task), task);
    const bare = JSON.parse(calls[0].init.body as string);
    expect(bare).not.toHaveProperty('click');
    expect(bare).not.toHaveProperty('actions');
    expect(bare.message).toBe('Call dentist — alarm\nAsk about the filling');

    const note = notify(task);
    await makeDispatcher('https://ss.example/').deliver(note, task);
    const linked = JSON.parse(calls[1].init.body as string);
    expect(linked.click).toBe(`https://ss.example/#/task/${task.id}`);
    expect(linked.actions).toHaveLength(1);
    const prefix = 'https://ss.example/api/ack/';
    expect(linked.actions[0].url.startsWith(prefix)).toBe(true);
    const token = linked.actions[0].url.slice(prefix.length);
    expect(verifyAck(token, secretsRepo.get(db, 'server_secret')!)).toBe(note.id);
  });

  it('resolves quiet hours in settings.display.timeZone ahead of the server zone', async () => {
    updateSettings((s) => ({ ...s, display: { ...s.display, timeZone: 'Asia/Tokyo' } }));
    const dispatcher = makeDispatcher();
    const task = addTask({ title: 'Water plants' });

    // 23:30 UTC is 08:30 in Tokyo, outside 22:00–07:00.
    await dispatcher.deliver(notify(task), task);
    expect(calls).toHaveLength(1);
  });
});

describe('isQuiet', () => {
  const window = { enabled: true, start: '22:00', end: '07:00', allowUrgent: true };
  const utc = (h: number, m: number) => Date.UTC(2026, 11, 14, h, m);

  it('treats a window that crosses midnight as quiet on both sides', () => {
    expect(isQuiet(utc(21, 59), window, 'UTC')).toBe(false);
    expect(isQuiet(utc(22, 0), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(23, 30), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(3, 0), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(6, 59), window, 'UTC')).toBe(true);
    expect(isQuiet(utc(7, 0), window, 'UTC')).toBe(false);
  });

  it('handles same-day windows, disabled windows and empty windows', () => {
    const lunch = { ...window, start: '12:00', end: '13:30' };
    expect(isQuiet(utc(11, 59), lunch, 'UTC')).toBe(false);
    expect(isQuiet(utc(12, 45), lunch, 'UTC')).toBe(true);
    expect(isQuiet(utc(13, 30), lunch, 'UTC')).toBe(false);
    expect(isQuiet(utc(23, 30), { ...window, enabled: false }, 'UTC')).toBe(false);
    expect(isQuiet(utc(23, 30), { ...window, start: '22:00', end: '22:00' }, 'UTC')).toBe(false);
  });

  it('reads the wall clock in the given time zone', () => {
    // 21:30 UTC is 22:30 in Amsterdam (CET, UTC+1 in December).
    expect(isQuiet(utc(21, 30), window, 'UTC')).toBe(false);
    expect(isQuiet(utc(21, 30), window, 'Europe/Amsterdam')).toBe(true);
  });
});
