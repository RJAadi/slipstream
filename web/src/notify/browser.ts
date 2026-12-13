/**
 * Browser (system) notifications, and which tab shows them.
 *
 * Browsers only allow notifications in a secure context (HTTPS, or localhost),
 * where the Notification API exists, and once the user has said yes. On top
 * of that, each browser is turned on by itself (Settings → Notifications), in
 * its own storage, so turning them on in one browser doesn't turn them on in
 * others. `notifyStatus` says where things stand in plain words; Settings asks
 * for permission and sends a test through `requestNotifyPermission` and
 * `showTestNotification`.
 *
 * Every tab gets each notification over SSE, but only one tab per browser
 * puts it up: the tabs elect a leader over a BroadcastChannel. Each tab beats
 * every 2 s; the lowest id among the tabs heard from in the last 5 s leads.
 * Ids grow with the time a tab opened, so the oldest tab leads and a newer one
 * never takes over while it lives. A tab that closes says so and the next one
 * takes over at once; one that dies silently is replaced 5 s after its last
 * beat. Each notification is tagged with its id, so if two tabs ever both put
 * one up (a tab that has just opened, before it hears the others) the browser
 * shows it once.
 */

import { getPrefs, setPrefs } from '../lib/prefs.ts';

export const NOTIFY_UNAVAILABLE = 'Browser notifications need HTTPS or localhost — use ntfy for other devices';
export const NOTIFY_NO_API = 'This browser can’t show notifications — use ntfy instead';
export const NOTIFY_BLOCKED =
  'Blocked for this site. To allow them, open the site settings beside the address bar, set Notifications to Allow, then reload.';

export const HEARTBEAT_MS = 2000;
export const FAILOVER_MS = 5000;

/** Where browser notifications stand here, and what Settings says about it. */
export interface NotifyStatus {
  state: 'insecure' | 'unsupported' | 'denied' | 'default' | 'granted';
  words: string;
}

function hasApi(): boolean {
  return typeof Notification === 'function';
}

/** Whether this browser can show notifications here at all: a secure context with the Notification API. */
function supported(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && hasApi();
}

export function notifyStatus(): NotifyStatus {
  if (typeof window === 'undefined' || !window.isSecureContext) return { state: 'insecure', words: NOTIFY_UNAVAILABLE };
  if (!hasApi()) return { state: 'unsupported', words: NOTIFY_NO_API };
  switch (Notification.permission) {
    case 'granted':
      return { state: 'granted', words: 'Allowed in this browser' };
    case 'denied':
      return { state: 'denied', words: NOTIFY_BLOCKED };
    default:
      return { state: 'default', words: 'Not asked yet: turning them on asks the browser' };
  }
}

/** Why browser notifications can't work here (for Settings), or null when they can once allowed. */
export function notifyUnavailableReason(): string | null {
  const status = notifyStatus();
  return status.state === 'insecure' || status.state === 'unsupported' ? status.words : null;
}

/** Whether browser notifications are turned on in this browser (its own storage, not the server's settings). */
export function browserNotifyOn(): boolean {
  return getPrefs().browserNotifications;
}

export function setBrowserNotifyOn(on: boolean): void {
  setPrefs({ browserNotifications: on });
}

/** Whether permission is granted here (secure context, the API, and the user said yes). */
function allowed(): boolean {
  return supported() && Notification.permission === 'granted';
}

/** Whether a notification may be shown now: allowed, and turned on in this browser. */
export function canNotify(): boolean {
  return allowed() && browserNotifyOn();
}

/** Ask for permission (Settings, from a click). Outside a secure context the answer is always no. */
export async function requestNotifyPermission(): Promise<NotificationPermission> {
  if (!supported()) return 'denied';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

function show(title: string, options: { body: string; tag: string }, onclick?: () => void): Notification | null {
  try {
    const shown = new Notification(title, options);
    shown.onclick = () => {
      window.focus();
      shown.close();
      onclick?.();
    };
    return shown;
  } catch {
    // Some browsers only allow notifications from a service worker
    return null;
  }
}

/**
 * Put up a system notification when allowed and turned on here; a click on it
 * focuses this tab and runs `onclick`. Returns it, or null when it can't be shown.
 */
export function systemNotify(title: string, options: { body: string; tag: string }, onclick?: () => void): Notification | null {
  return canNotify() ? show(title, options, onclick) : null;
}

/** Settings' test button: whether the test notification went up (it needs permission, not the switch). */
export function showTestNotification(): boolean {
  return allowed() && show('Slipstream', { body: 'Browser notifications work here', tag: 'slipstream-test' }) !== null;
}

// ---- Leader election ------------------------------------------------------

export interface LeaderElection {
  readonly id: string;
  /** Whether this tab is the one that shows system notifications now. */
  isLeader(): boolean;
  /** Whether another live tab can be seen now (it plays the chime then). */
  otherVisible(): boolean;
  /** Leave: the others hear it and the next tab takes over at once. */
  close(): void;
}

interface ChannelLike {
  onmessage: ((e: { data: unknown }) => void) | null;
  postMessage(data: unknown): void;
  close(): void;
}

export interface ElectOptions {
  /** This tab's id; by default one that sorts by the time the tab opened. */
  id?: string;
  /** The channel to talk over (BroadcastChannel by default); null where there is none. */
  Channel?: (new (name: string) => ChannelLike) | null;
  /** Whether this tab can be seen now. */
  visible?: () => boolean;
  /** Where the page's lifecycle events arrive (pagehide, pageshow, visibilitychange, which bubbles up from the document); the window by default. */
  events?: EventTarget;
}

type Message = { type: 'beat'; id: string; visible: boolean; ask?: boolean } | { type: 'bye'; id: string };

let tabs = 0;

/** A tab id that sorts by when it was made: the time, then a counter and a random tail for ties. */
function newTabId(): string {
  const time = String(Date.now()).padStart(15, '0');
  const n = String(tabs++).padStart(4, '0');
  return `${time}-${n}-${Math.random().toString(36).slice(2, 10)}`;
}

export function electLeader(channelName: string, opts: ElectOptions = {}): LeaderElection {
  const id = opts.id ?? newTabId();
  const visible = opts.visible ?? (() => document.visibilityState === 'visible');
  const Channel = opts.Channel === undefined ? ((globalThis.BroadcastChannel as unknown as ElectOptions['Channel']) ?? null) : opts.Channel;

  /** The other tabs heard from: when last, and whether they could be seen then. */
  const peers = new Map<string, { at: number; visible: boolean }>();
  let channel: ChannelLike | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  /** Said goodbye as the page went away: silent until it comes back from the back/forward cache. */
  let gone = false;

  const post = (message: Message) => {
    try {
      channel?.postMessage(message);
    } catch {
      // A closed channel: nothing to tell
    }
  };
  const beat = (ask = false) => {
    if (!gone) post({ type: 'beat', id, visible: visible(), ...(ask && { ask: true }) });
  };

  /** The peers still beating. */
  function live(): [string, { at: number; visible: boolean }][] {
    const now = Date.now();
    for (const [peer, seen] of peers) if (now - seen.at >= FAILOVER_MS) peers.delete(peer);
    return [...peers];
  }

  const events = opts.events ?? window;
  // Closing a tab hides it too, and that change may come after the goodbye: it mustn't bring the tab back
  const onVisibility = () => beat();
  const onPageHide = () => {
    post({ type: 'bye', id });
    gone = true;
  };
  const onPageShow = (e: Event) => {
    if (!(e as PageTransitionEvent).persisted) return;
    gone = false;
    beat(true);
  };

  if (Channel) {
    try {
      channel = new Channel(channelName);
    } catch {
      channel = null;
    }
  }
  if (channel) {
    channel.onmessage = (e) => {
      const m = e.data as Message;
      if (!m || typeof m !== 'object' || typeof m.id !== 'string' || m.id === id || closed) return;
      if (m.type === 'bye') {
        peers.delete(m.id);
      } else if (m.type === 'beat') {
        const known = peers.has(m.id);
        peers.set(m.id, { at: Date.now(), visible: !!m.visible });
        // A tab that has just opened asks: answer at once, so it knows who leads without waiting a beat
        if (m.ask || !known) beat();
      }
    };
    timer = setInterval(() => beat(), HEARTBEAT_MS);
    beat(true);
    events.addEventListener('visibilitychange', onVisibility);
    events.addEventListener('pagehide', onPageHide);
    events.addEventListener('pageshow', onPageShow);
  }

  return {
    id,
    isLeader: () => !closed && !gone && live().every(([peer]) => peer > id),
    otherVisible: () => !closed && live().some(([, seen]) => seen.visible),
    close() {
      if (closed) return;
      post({ type: 'bye', id });
      closed = true;
      if (timer) clearInterval(timer);
      events.removeEventListener('visibilitychange', onVisibility);
      events.removeEventListener('pagehide', onPageHide);
      events.removeEventListener('pageshow', onPageShow);
      channel?.close();
      channel = null;
    },
  };
}
