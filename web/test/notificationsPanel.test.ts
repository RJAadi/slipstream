import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Bootstrap, type Notification } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, api: { notifications: { list: vi.fn(), ack: vi.fn(), ackAll: vi.fn() } } };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import NotificationsPanel from '../src/notify/NotificationsPanel.svelte';
import { board, task, NOW, at } from './fixtures/boards.ts';

function note(id: string, minutes: number, over: Partial<Notification> = {}): Notification {
  return {
    id, owner: 'test', createdAt: at(minutes), updatedAt: at(minutes), version: 1, taskId: 'call', alarmId: null, level: 2,
    message: 'Call the bank — ETA 14:40', late: false, acknowledgedAt: null, deliveries: {}, ...over,
  };
}

function bootstrap(notifications: Notification[]): Bootstrap {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.display.timeZone = 'UTC';
  return {
    serverTime: new Date(NOW).toISOString(), serverTimeZone: 'UTC', version: '0.1.0',
    boards: [board('ops', 'Operations'), board('home', 'Home')],
    sectors: [], fields: [],
    tasks: [task('call', { title: 'Call the bank' }), task('pay', { title: 'Pay rent', boardId: 'home' })],
    alarms: [], templates: [], channels: [], settings, notifications,
    auth: { required: false, exposedWithoutPasscode: false },
  };
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  // jsdom lays nothing out: count every attached element as shown, so Tab has somewhere to go
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get(this: HTMLElement) {
      return this.parentElement;
    },
  });
});

let anchor: HTMLButtonElement;
let notifier: { ack: ReturnType<typeof vi.fn>; ackAll: ReturnType<typeof vi.fn>; openTask: ReturnType<typeof vi.fn> };
let onclose: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  anchor = document.createElement('button');
  document.body.appendChild(anchor);
  notifier = { ack: vi.fn(async () => {}), ackAll: vi.fn(async () => {}), openTask: vi.fn() };
  onclose = vi.fn();
});

afterEach(() => {
  document.body.innerHTML = '';
});

function open(app: AppState) {
  return render(NotificationsPanel, { props: { state: app, now: NOW, notifier, anchor, onclose } });
}

const panel = () => screen.getByRole('dialog', { name: 'Notifications' });
const rows = () => Array.from(panel().querySelectorAll<HTMLElement>('.nr'));

describe('the notifications panel', () => {
  it('lists newest first: the message with the title in bold, a late tag, the time and board; acknowledged ones muted', async () => {
    vi.mocked(api.notifications.list).mockResolvedValue([
      note('n0', -90, { acknowledgedAt: at(-80), taskId: 'pay', message: 'Pay rent is overdue (ETA 13:00)', level: 3 }),
    ]);
    const app = new AppState(
      bootstrap([note('n1', -20, { late: true, message: 'Missed while offline: Call the bank — ETA 14:40' }), note('n2', -5, { taskId: 'pay', message: 'Pay rent — alarm' })])
    );
    open(app);
    expect(api.notifications.list).toHaveBeenCalledWith(50);
    await vi.waitFor(() => expect(rows()).toHaveLength(3));

    expect(within(panel()).getByText('Notifications')).toBeTruthy();
    expect(within(panel()).getByText('2 waiting for you')).toBeTruthy();

    const [first, second, third] = rows();
    const text = (row: HTMLElement) => ({
      msg: row.querySelector('.nr-msg')?.textContent,
      bold: row.querySelector('.nr-msg b')?.textContent,
      late: row.querySelector('.nr-late')?.textContent ?? null,
      meta: row.querySelector('.nr-m')?.textContent,
    });
    expect(text(first)).toEqual({ msg: 'Pay rent — alarm', bold: 'Pay rent', late: null, meta: 'went off 14:25 · Home' });
    expect(text(second)).toEqual({
      msg: 'Missed while offline: Call the bank — ETA 14:40',
      bold: 'Call the bank',
      late: 'Late',
      meta: 'went off 14:10 · Operations',
    });

    // The acknowledged one is muted, says so, and has nothing to acknowledge
    expect(third.classList.contains('is-acked')).toBe(true);
    // An overdue notice is no alarm: it says since when the task is overdue
    expect(text(third).meta).toBe('overdue since 13:00 · Home · acknowledged');
    expect(within(third).queryByRole('button', { name: /^Acknowledge/ })).toBeNull();
    // Each Acknowledge says what it acknowledges
    expect(within(first).getByRole('button', { name: 'Acknowledge Pay rent' }).textContent?.trim()).toBe('Acknowledge');
  });

  it('says since when a task is overdue: its ETA, also when the notice came late or after it, or the ETA has moved on since', async () => {
    vi.mocked(api.notifications.list).mockResolvedValue([]);
    const boot = bootstrap([
      // Told late (the server was down at the ETA): the task's ETA is still the one it was about
      note('late', -30, { taskId: 'call', level: 3, late: true, message: 'Missed while offline: Call the bank is overdue (ETA 13:50)' }),
      // Told on time, then the ETA was pushed on: it was overdue from when it was told
      note('moved', -10, { taskId: 'pay', level: 3, message: 'Pay rent is overdue (ETA 14:20)' }),
      // Told on time but after its ETA (added already overdue, or notify at ETA turned on later)
      note('added', -5, { taskId: 'file', level: 3, message: 'File the claim is overdue (ETA 13:10)' }),
    ]);
    boot.tasks = [
      ...boot.tasks.map((t) => (t.id === 'call' ? { ...t, eta: at(-40) } : { ...t, eta: at(60) })),
      task('file', { title: 'File the claim', eta: at(-80) }),
    ];
    open(new AppState(boot));
    await tick();
    const meta = rows().map((r) => r.querySelector('.nr-m')?.textContent);
    expect(meta).toEqual(['overdue since 13:10 · Operations', 'overdue since 14:20 · Home', 'overdue since 13:50 · Operations']);
    expect(rows()[2].querySelector('.nr-late')?.textContent).toBe('Late');
  });

  it('shows the message alone for a task no longer on the boards, and that row opens nothing', async () => {
    vi.mocked(api.notifications.list).mockResolvedValue([]);
    const app = new AppState(bootstrap([note('n1', -20, { taskId: null, message: 'Old task — alarm' })]));
    open(app);
    await tick();
    const [row] = rows();
    expect(row.querySelector('.nr-msg')?.textContent).toBe('Old task — alarm');
    expect(row.querySelector('.nr-msg b')).toBeNull();
    expect(row.querySelector('button.nr-open')).toBeNull();
    expect(within(row).getByRole('button', { name: 'Acknowledge Old task — alarm' })).toBeTruthy();
  });

  it('acknowledges one, all, and opens a task from its row', async () => {
    vi.mocked(api.notifications.list).mockResolvedValue([]);
    const app = new AppState(bootstrap([note('n1', -20), note('n2', -5, { taskId: 'pay' })]));
    open(app);
    await tick();

    await fireEvent.click(within(rows()[1]).getByRole('button', { name: 'Acknowledge Call the bank' }));
    expect(notifier.ack).toHaveBeenCalledWith('n1');

    await fireEvent.click(within(panel()).getByRole('button', { name: 'Acknowledge all' }));
    expect(notifier.ackAll).toHaveBeenCalledTimes(1);

    await fireEvent.click(rows()[0].querySelector<HTMLButtonElement>('.nr-open')!);
    expect(onclose).toHaveBeenCalled();
    expect(notifier.openTask).toHaveBeenCalledWith('pay');
  });

  it('says all clear when nothing is waiting, without Acknowledge all', async () => {
    vi.mocked(api.notifications.list).mockResolvedValue([]);
    const app = new AppState(bootstrap([]));
    open(app);
    await tick();
    expect(within(panel()).getByText('all clear')).toBeTruthy();
    expect(within(panel()).queryByRole('button', { name: 'Acknowledge all' })).toBeNull();
    expect(rows()).toHaveLength(0);
  });

  it('shows at most 50, the newest', async () => {
    const many = Array.from({ length: 60 }, (_, i) => note(`n${String(i).padStart(2, '0')}`, -i));
    vi.mocked(api.notifications.list).mockResolvedValue([]);
    const app = new AppState(bootstrap(many));
    open(app);
    await tick();
    expect(rows()).toHaveLength(50);
    expect(within(panel()).getByText('60 waiting for you')).toBeTruthy();
  });

  it('keeps Tab inside and closes on Escape, back to the bell', async () => {
    vi.mocked(api.notifications.list).mockResolvedValue([]);
    const app = new AppState(bootstrap([note('n1', -20)]));
    open(app);
    await tick();
    await tick();
    const focusables = Array.from(panel().querySelectorAll<HTMLElement>('button'));
    focusables.at(-1)!.focus();
    await fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(focusables[0]);
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onclose).toHaveBeenCalled();
    expect(document.activeElement).toBe(anchor);
  });
});
