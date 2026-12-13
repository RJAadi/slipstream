import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Alarm, type Bootstrap, type Notification } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { get: vi.fn(), ack: vi.fn() },
      notifications: { list: vi.fn(), ack: vi.fn(), ackAll: vi.fn() },
    },
  };
});

import { api, ApiError } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { createNotifier, type NotifierDeps } from '../src/notify/notifier.ts';
import { taskActions } from '../src/lib/actions.ts';
import { board, task, NOW, at } from './fixtures/boards.ts';

function note(id: string, over: Partial<Notification> = {}): Notification {
  return {
    id, owner: 'test', createdAt: at(0), updatedAt: at(0), version: 1, taskId: 'call', alarmId: 'al1', level: 2,
    message: 'Call the bank — ETA 14:40', late: false, acknowledgedAt: null, deliveries: {}, ...over,
  };
}

function alarm(id: string, over: Partial<Alarm> = {}): Alarm {
  return {
    id, owner: 'test', createdAt: at(-60), updatedAt: at(-60), version: 1, taskId: 'call', kind: 'at', offsetMs: null,
    at: at(0), firedAt: at(0), acknowledgedAt: null, repeatEveryMs: null, ...over,
  };
}

function bootstrap(notifications: Notification[] = []): Bootstrap {
  return {
    serverTime: new Date(NOW).toISOString(), version: '0.1.0',
    boards: [board('ops', 'Operations', { sortMode: 'eta' })],
    sectors: [], fields: [],
    tasks: [task('call', { title: 'Call the bank', eta: at(10) }), task('pay', { title: 'Pay rent', eta: at(-5) })],
    alarms: [alarm('al1')], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications,
    auth: { required: false, exposedWithoutPasscode: false },
  };
}

let app: AppState;
let deps: NotifierDeps & {
  chime: ReturnType<typeof vi.fn>;
  systemNotify: ReturnType<typeof vi.fn>;
  openTask: ReturnType<typeof vi.fn>;
};
let leader = true;
let shown = true;
let otherShown = false;

function setup(notifications: Notification[] = []) {
  app = new AppState(bootstrap(notifications));
  deps = {
    app,
    now: () => NOW,
    election: { isLeader: () => leader, otherVisible: () => otherShown },
    visible: () => shown,
    chime: vi.fn(),
    systemNotify: vi.fn(),
    openTask: vi.fn(),
  };
  return createNotifier(deps);
}

/** What the SSE stream does with a notification: the state takes it, then it is announced. */
function arrive(notifier: ReturnType<typeof createNotifier>, n: Notification, quiet = false) {
  const event = { type: 'notification' as const, data: n, quiet };
  app.apply(event);
  notifier.announce(event);
}

beforeEach(() => {
  vi.clearAllMocks();
  leader = true;
  shown = true;
  otherShown = false;
});

describe('a notification arriving', () => {
  it('shows the snackbar with Acknowledge, chimes, notifies from the leader and counts on the badge', () => {
    const notifier = setup();
    arrive(notifier, note('n1'));

    expect(app.snack?.message).toBe('Call the bank — ETA 14:40');
    expect(app.snack?.parts).toEqual([{ strong: 'Call the bank' }, ' — ETA 14:40']);
    expect(app.snack?.action?.label).toBe('Acknowledge');
    expect(deps.chime).toHaveBeenCalledWith(0.7);
    expect(deps.systemNotify).toHaveBeenCalledWith('Call the bank', { body: 'Call the bank — ETA 14:40', tag: 'n1' }, expect.any(Function));
    expect(app.unacknowledged.map((n) => n.id)).toEqual(['n1']);
  });

  it('in quiet hours: no system notification and no chime, but the snackbar and the badge still come', () => {
    const notifier = setup();
    arrive(notifier, note('n1'), true);

    expect(deps.systemNotify).not.toHaveBeenCalled();
    expect(deps.chime).not.toHaveBeenCalled();
    expect(app.snack?.action?.label).toBe('Acknowledge');
    expect(app.unacknowledged).toHaveLength(1);
  });

  it('chimes only when the chime is on, at the set volume', () => {
    const notifier = setup();
    app.settings.attention.chime = false;
    arrive(notifier, note('n1'));
    expect(deps.chime).not.toHaveBeenCalled();

    app.settings.attention.chime = true;
    app.settings.attention.volume = 0.25;
    arrive(notifier, note('n2'));
    expect(deps.chime).toHaveBeenCalledWith(0.25);
  });

  it('chimes in one tab: a visible one, else the leader when no other tab is visible', () => {
    const notifier = setup();
    // Hidden, not the leader
    shown = false;
    leader = false;
    arrive(notifier, note('n1'));
    // Hidden leader, but another tab is on screen and chimes there
    leader = true;
    otherShown = true;
    arrive(notifier, note('n2'));
    expect(deps.chime).not.toHaveBeenCalled();
    // Hidden leader, nothing on screen
    otherShown = false;
    arrive(notifier, note('n3'));
    expect(deps.chime).toHaveBeenCalledTimes(1);
  });

  it('only the leader puts up the system notification, and clicking it opens the task', () => {
    const notifier = setup();
    leader = false;
    arrive(notifier, note('n1'));
    expect(deps.systemNotify).not.toHaveBeenCalled();

    leader = true;
    arrive(notifier, note('n2', { level: 3, taskId: 'pay', alarmId: null, message: 'Pay rent is overdue (ETA 14:25)' }));
    const [title, options, onclick] = deps.systemNotify.mock.calls[0];
    expect([title, options]).toEqual(['Pay rent', { body: 'Pay rent is overdue (ETA 14:25)', tag: 'n2' }]);
    onclick();
    expect(deps.openTask).toHaveBeenCalledWith('pay');
  });

  it('leads with a renamed task’s title now', () => {
    const notifier = setup();
    app.tasksById.get('call')!.title = 'Call the bank about the card';
    arrive(notifier, note('n1'));
    expect(app.snack?.parts).toEqual([{ strong: 'Call the bank about the card' }, ' — Call the bank — ETA 14:40']);
  });

  it('names the app when its task isn’t on the boards, and still shows the message', () => {
    const notifier = setup();
    arrive(notifier, note('n1', { taskId: 'gone', message: 'Old task — alarm' }));
    expect(app.snack?.parts).toEqual(['Old task — alarm']);
    expect(deps.systemNotify).toHaveBeenCalledWith('Slipstream', { body: 'Old task — alarm', tag: 'n1' }, expect.any(Function));
  });

  it('a repeat of the same notification is kept once', () => {
    const notifier = setup([note('n1')]);
    arrive(notifier, note('n1'));
    expect(app.notifications).toHaveLength(1);
  });
});

describe('acknowledging', () => {
  it('Acknowledge on the snackbar acks through the notification route, as the task’s own ack shows it', async () => {
    const notifier = setup();
    arrive(notifier, note('n1'));
    vi.mocked(api.notifications.ack).mockResolvedValue(note('n1', { acknowledgedAt: at(0), version: 2 }));

    app.snack!.action!.run();
    // At once, before the server answers: the task, its fired alarm and its notifications
    const t = app.tasksById.get('call')!;
    expect(t.ackLevel).toBe(2);
    expect(app.alarmsById.get('al1')?.acknowledgedAt).not.toBeNull();
    expect(app.unacknowledged).toHaveLength(0);
    await vi.waitFor(() => expect(api.notifications.ack).toHaveBeenCalledWith('n1'));
    expect(api.tasks.ack).not.toHaveBeenCalled();
  });

  it('acking a task in the card or the menu takes its notifications off the badge at once', async () => {
    const notifier = setup([note('n1'), note('n2', { taskId: 'pay', alarmId: null, level: 3 })]);
    void notifier;
    vi.mocked(api.tasks.ack).mockResolvedValue({ ...app.tasksById.get('call')!, ackLevel: 2, version: 2 });
    await taskActions(app, { now: () => NOW }).ack('call');
    expect(app.unacknowledged.map((n) => n.id)).toEqual(['n2']);
  });

  it('a failed acknowledge puts it back and says so', async () => {
    const notifier = setup([note('n1')]);
    vi.mocked(api.notifications.ack).mockRejectedValue(new ApiError(500, 'unknown'));
    await notifier.ack('n1');
    expect(app.unacknowledged.map((n) => n.id)).toEqual(['n1']);
    expect(app.alarmsById.get('al1')?.acknowledgedAt).toBeNull();
    expect(app.tasksById.get('call')?.ackLevel).toBe(0);
    expect(app.snack?.message).toBe('Couldn’t save that change');
  });

  it('a notification without a task on the boards is acked on its own', async () => {
    const notifier = setup([note('n1', { taskId: null, alarmId: null })]);
    vi.mocked(api.notifications.ack).mockResolvedValue(note('n1', { taskId: null, acknowledgedAt: at(0), version: 2 }));
    await notifier.ack('n1');
    expect(api.notifications.ack).toHaveBeenCalledWith('n1');
    expect(app.unacknowledged).toHaveLength(0);
    expect(app.notifications[0].version).toBe(2);
  });

  it('Acknowledge all acks every waiting notification in one request', async () => {
    const notifier = setup([
      note('n1'),
      note('n2', { taskId: 'pay', alarmId: null, level: 3 }),
      note('n3', { taskId: null, alarmId: null }),
      note('n0', { acknowledgedAt: at(-30) }),
    ]);
    vi.mocked(api.notifications.ackAll).mockResolvedValue({ acknowledged: 3 });
    await notifier.ackAll();
    expect(api.notifications.ackAll).toHaveBeenCalledTimes(1);
    expect(app.unacknowledged).toHaveLength(0);
    expect(app.tasksById.get('call')?.ackLevel).toBe(2);
    expect(app.tasksById.get('pay')?.ackLevel).toBe(3);
    expect(app.snack?.message).toBe('Acknowledged 3 notifications');
  });

  it('a failed Acknowledge all puts them all back', async () => {
    const notifier = setup([note('n1'), note('n3', { taskId: null, alarmId: null })]);
    vi.mocked(api.notifications.ackAll).mockRejectedValue(new ApiError(500, 'unknown'));
    await notifier.ackAll();
    expect(app.unacknowledged.map((n) => n.id).sort()).toEqual(['n1', 'n3']);
    expect(app.snack?.message).toBe('Couldn’t acknowledge them');
  });
});

describe('the badge count in the state', () => {
  it('starts from the bootstrap and follows notification upserts (acks made elsewhere)', () => {
    setup([note('n1'), note('n2'), note('n0', { acknowledgedAt: at(-30) })]);
    expect(app.unacknowledged.map((n) => n.id)).toEqual(['n1', 'n2']);

    app.apply({ type: 'upsert', entity: 'notification', data: note('n1', { acknowledgedAt: at(1), version: 2 }) });
    expect(app.unacknowledged.map((n) => n.id)).toEqual(['n2']);
    expect(app.notifications).toHaveLength(3);

    // A late, older copy changes nothing
    app.apply({ type: 'upsert', entity: 'notification', data: note('n1', { version: 1 }) });
    expect(app.unacknowledged.map((n) => n.id)).toEqual(['n2']);
  });

  it('takes in the history the panel loads without losing newer copies', () => {
    setup([note('n1', { acknowledgedAt: at(1), version: 2 })]);
    app.mergeNotifications([note('n1'), note('n5', { acknowledgedAt: at(-60) })]);
    expect(app.notifications.find((n) => n.id === 'n1')?.version).toBe(2);
    expect(app.notifications.map((n) => n.id).sort()).toEqual(['n1', 'n5']);
  });
});
