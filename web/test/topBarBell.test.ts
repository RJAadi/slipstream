/**
 * The top bar's bell: its label counts what is waiting, the badge shows the
 * count up to 99 and then "99+", and it rings while an alarm that went off
 * is waiting; under reduced motion it takes the alert colour but stays still.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Bootstrap, type Notification } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { tasks: { list: vi.fn(async () => []) }, notifications: { list: vi.fn(async () => []) } } };
});

import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import { taskActions } from '../src/lib/actions.ts';
import TopBar from '../src/app/TopBar.svelte';
import { board, task, NOW, at } from './fixtures/boards.ts';

function note(id: string, over: Partial<Notification> = {}): Notification {
  return {
    id, owner: 'test', createdAt: at(0), updatedAt: at(0), version: 1, taskId: 'call', alarmId: null, level: 3,
    message: 'Call the bank is overdue', late: false, acknowledgedAt: null, deliveries: {}, ...over,
  };
}

function bootstrap(notifications: Notification[]): Bootstrap {
  return {
    serverTime: new Date(NOW).toISOString(), serverTimeZone: 'UTC', version: '0.1.0',
    boards: [board('ops', 'Operations')], sectors: [], fields: [],
    tasks: [task('call', { title: 'Call the bank', eta: at(-5) })],
    alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications,
    auth: { required: false, exposedWithoutPasscode: false },
  };
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

let time: TimeStore | null = null;

afterEach(() => {
  time?.stop();
  document.body.innerHTML = '';
});

function mount(notifications: Notification[], reduced = false) {
  const app = new AppState(bootstrap(notifications));
  time = new TimeStore(0);
  const notifier = { announce: vi.fn(), announceMissed: vi.fn(), ack: vi.fn(), ackAll: vi.fn(), openTask: vi.fn() };
  render(TopBar, { props: { state: app, time, notifier, actions: taskActions(app, { now: () => NOW }), onopen: vi.fn(), reduced } });
  return app;
}

const bell = () => screen.getByRole('button', { name: /^Notifications, \d+ waiting$/ });
const badge = () => bell().querySelector('.badge');
const ring = () => bell().querySelector('.bell')!;
const icon = () => bell().querySelector('use')!.getAttribute('href');

describe('the bell', () => {
  it('says how many are waiting, with no badge when none is', () => {
    mount([note('n1', { acknowledgedAt: at(0) })]);
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 0 waiting');
    expect(badge()).toBeNull();
  });

  it('counts the waiting ones in its label and on the badge, and follows a new one', async () => {
    const app = mount([note('n1'), note('n2'), note('n3', { acknowledgedAt: at(0) })]);
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 2 waiting');
    expect(badge()?.textContent).toBe('2');

    app.apply({ type: 'notification', data: note('n4'), quiet: false });
    await tick();
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 3 waiting');
    expect(badge()?.textContent).toBe('3');
  });

  it('shows 99 on the badge, then 99+; the label keeps the real count', () => {
    mount(Array.from({ length: 99 }, (_, i) => note(`a${i}`)));
    expect(badge()?.textContent).toBe('99');
    document.body.innerHTML = '';
    time?.stop();

    mount(Array.from({ length: 120 }, (_, i) => note(`b${i}`)));
    expect(badge()?.textContent).toBe('99+');
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 120 waiting');
  });

  it('rings while an alarm that went off is waiting, and stops once it is acknowledged', async () => {
    // Overdue alone (level 3) doesn't ring: only an Alert does
    const app = mount([note('over')]);
    expect(ring().classList.contains('is-ringing')).toBe(false);
    expect(icon()).toBe('#i-notifications');

    app.apply({ type: 'notification', data: note('alarm', { level: 2, alarmId: 'al1', message: 'Call the bank — alarm' }), quiet: false });
    await tick();
    expect(ring().classList.contains('is-ringing')).toBe(true);
    expect(ring().classList.contains('swing')).toBe(true);
    expect(icon()).toBe('#i-notifications_active-fill');

    app.apply({ type: 'upsert', entity: 'notification', data: note('alarm', { level: 2, alarmId: 'al1', acknowledgedAt: at(1), version: 2 }) });
    await tick();
    expect(ring().classList.contains('is-ringing')).toBe(false);
    expect(ring().classList.contains('swing')).toBe(false);
  });

  it('under reduced motion it takes the alert colour but does not swing', () => {
    mount([note('alarm', { level: 2, alarmId: 'al1' })], true);
    expect(ring().classList.contains('is-ringing')).toBe(true);
    expect(ring().classList.contains('swing')).toBe(false);
    expect(icon()).toBe('#i-notifications_active-fill');
  });
});
