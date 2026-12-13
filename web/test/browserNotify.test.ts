import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  browserNotifyOn,
  canNotify,
  NOTIFY_BLOCKED,
  NOTIFY_NO_API,
  NOTIFY_UNAVAILABLE,
  notifyStatus,
  notifyUnavailableReason,
  requestNotifyPermission,
  setBrowserNotifyOn,
  showTestNotification,
  systemNotify,
} from '../src/notify/browser.ts';

/** A Notification stand-in: records what was put up; `permission` is set per test. */
class FakeNotification extends EventTarget {
  static permission: NotificationPermission = 'granted';
  static shown: FakeNotification[] = [];
  static requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
  onclick: (() => void) | null = null;
  closed = false;

  constructor(
    readonly title: string,
    readonly options: NotificationOptions
  ) {
    super();
    FakeNotification.shown.push(this);
    this.addEventListener('click', () => this.onclick?.());
  }

  close() {
    this.closed = true;
  }
}

function setSecure(secure: boolean) {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: secure });
}

beforeEach(() => {
  FakeNotification.permission = 'granted';
  FakeNotification.shown = [];
  FakeNotification.requestPermission.mockClear();
  vi.stubGlobal('Notification', FakeNotification);
  setSecure(true);
  // Turned on in this browser (Settings → Notifications)
  setBrowserNotifyOn(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('browser notifications', () => {
  it('can’t show outside a secure context, and Settings says why', async () => {
    setSecure(false);
    expect(canNotify()).toBe(false);
    expect(notifyUnavailableReason()).toBe('Browser notifications need HTTPS or localhost — use ntfy for other devices');
    expect(NOTIFY_UNAVAILABLE).toBe(notifyUnavailableReason());
    await expect(requestNotifyPermission()).resolves.toBe('denied');
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    expect(systemNotify('Call the bank', { body: 'Call the bank — ETA 14:40', tag: 'n1' })).toBeNull();
  });

  it('can’t show without permission; asking is left to the browser', async () => {
    FakeNotification.permission = 'default';
    expect(canNotify()).toBe(false);
    expect(notifyUnavailableReason()).toBeNull();
    await expect(requestNotifyPermission()).resolves.toBe('granted');
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(systemNotify('Call the bank', { body: 'x', tag: 'n1' })).toBeNull();
  });

  it('with permission, puts up title, body and tag; a click focuses the tab and opens the task', () => {
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    const open = vi.fn();
    expect(canNotify()).toBe(true);
    systemNotify('Call the bank', { body: 'Call the bank — ETA 14:40', tag: 'n1' }, open);
    const [shown] = FakeNotification.shown;
    expect([shown.title, shown.options]).toEqual(['Call the bank', { body: 'Call the bank — ETA 14:40', tag: 'n1' }]);
    shown.dispatchEvent(new Event('click'));
    expect(focus).toHaveBeenCalled();
    expect(shown.closed).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('sends a test notification for Settings', () => {
    expect(showTestNotification()).toBe(true);
    expect(FakeNotification.shown[0].title).toBe('Slipstream');
    FakeNotification.permission = 'denied';
    expect(showTestNotification()).toBe(false);
  });

  it('gives up quietly where the page may not construct one', () => {
    vi.stubGlobal(
      'Notification',
      class extends FakeNotification {
        constructor(title: string, options: NotificationOptions) {
          super(title, options);
          throw new TypeError('Illegal constructor');
        }
      }
    );
    expect(systemNotify('Call the bank', { body: 'x', tag: 'n1' })).toBeNull();
  });

  it('is turned on per browser, in this browser’s storage, and off until it is', () => {
    localStorage.clear();
    expect(browserNotifyOn()).toBe(false);
    expect(canNotify()).toBe(false);
    expect(systemNotify('Call the bank', { body: 'x', tag: 'n1' })).toBeNull();
    // The test still goes up: it is how you see notifications work before turning them on
    expect(showTestNotification()).toBe(true);

    setBrowserNotifyOn(true);
    expect(JSON.parse(localStorage.getItem('slipstream:prefs')!).browserNotifications).toBe(true);
    expect(canNotify()).toBe(true);
    setBrowserNotifyOn(false);
    expect(canNotify()).toBe(false);
  });

  it('says why it can’t work, in plain words: no secure context, or no Notification API; and how to re-allow a block', () => {
    expect(notifyStatus()).toEqual({ state: 'granted', words: 'Allowed in this browser' });
    FakeNotification.permission = 'default';
    expect(notifyStatus()).toEqual({ state: 'default', words: 'Not asked yet: turning them on asks the browser' });
    FakeNotification.permission = 'denied';
    expect(notifyStatus()).toEqual({ state: 'denied', words: NOTIFY_BLOCKED });
    expect(NOTIFY_BLOCKED).toBe('Blocked for this site. To allow them, open the site settings beside the address bar, set Notifications to Allow, then reload.');

    setSecure(false);
    expect(notifyStatus()).toEqual({ state: 'insecure', words: NOTIFY_UNAVAILABLE });

    setSecure(true);
    vi.stubGlobal('Notification', undefined);
    expect(notifyStatus()).toEqual({ state: 'unsupported', words: NOTIFY_NO_API });
    expect(NOTIFY_NO_API).toBe('This browser can’t show notifications — use ntfy instead');
    expect(notifyUnavailableReason()).toBe(NOTIFY_NO_API);
    expect(canNotify()).toBe(false);
    expect(showTestNotification()).toBe(false);
  });
});
