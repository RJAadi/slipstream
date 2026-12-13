import { afterEach, describe, expect, it, vi } from 'vitest';
import { electLeader, FAILOVER_MS, HEARTBEAT_MS, type LeaderElection } from '../src/notify/browser.ts';

/**
 * A BroadcastChannel stand-in: what one tab posts reaches every other open
 * channel of the same name on the next turn, as a structured clone. A dead
 * channel is a crashed tab: it neither sends nor receives.
 */
class FakeChannel {
  static open: FakeChannel[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  dead = false;

  constructor(readonly name: string) {
    FakeChannel.open.push(this);
  }

  postMessage(data: unknown) {
    if (this.dead) return;
    for (const other of FakeChannel.open) {
      if (other === this || other.name !== this.name) continue;
      setTimeout(() => {
        if (!other.dead) other.onmessage?.({ data: structuredClone(data) });
      }, 0);
    }
  }

  close() {
    FakeChannel.open = FakeChannel.open.filter((c) => c !== this);
  }
}

interface Tab {
  id: string;
  election: LeaderElection;
  channel: FakeChannel;
  /** Where this tab's page lifecycle events arrive (its window). */
  events: EventTarget;
}

function openTab(id: string, visible = () => false): Tab {
  const events = new EventTarget();
  const election = electLeader('slipstream-test', { id, Channel: FakeChannel, visible, events });
  return { id, election, channel: FakeChannel.open.at(-1)!, events };
}

const leaders = (tabs: Tab[]) => tabs.filter((t) => t.election.isLeader()).map((t) => t.id);

afterEach(() => {
  for (const c of FakeChannel.open) c.close();
  FakeChannel.open = [];
  vi.useRealTimers();
});

describe('leader election between tabs', () => {
  it('single leader among three simulated tabs and failover', () => {
    vi.useFakeTimers();
    const [t3, t1, t2] = [openTab('t3'), openTab('t1'), openTab('t2')];
    const tabs = [t1, t2, t3];

    vi.advanceTimersByTime(HEARTBEAT_MS + 10);
    expect(leaders(tabs)).toEqual(['t1']);

    // Every heartbeat keeps it that way
    vi.advanceTimersByTime(HEARTBEAT_MS * 3);
    expect(leaders(tabs)).toEqual(['t1']);

    // The leader goes without a word (a crash): the others wait out the failover time from its last heartbeat
    t1.channel.dead = true;
    const survivors = [t2, t3];
    vi.advanceTimersByTime(FAILOVER_MS - HEARTBEAT_MS);
    expect(leaders(survivors)).toEqual([]);
    vi.advanceTimersByTime(HEARTBEAT_MS + 10);
    expect(leaders(survivors)).toEqual(['t2']);

    // And it stays with the lowest id still beating
    vi.advanceTimersByTime(HEARTBEAT_MS * 4);
    expect(leaders(survivors)).toEqual(['t2']);
  });

  it('hands over at once when the leader closes', () => {
    vi.useFakeTimers();
    const tabs = [openTab('t1'), openTab('t2'), openTab('t3')];
    vi.advanceTimersByTime(HEARTBEAT_MS + 10);
    expect(leaders(tabs)).toEqual(['t1']);

    tabs[0].election.close();
    vi.advanceTimersByTime(1);
    expect(leaders(tabs.slice(1))).toEqual(['t2']);
  });

  it('a tab on its way out stays gone, even when it beats once more as it hides', () => {
    vi.useFakeTimers();
    const [t1, t2] = [openTab('t1'), openTab('t2')];
    vi.advanceTimersByTime(HEARTBEAT_MS + 10);
    expect(leaders([t1, t2])).toEqual(['t1']);

    // Closing a tab: the page hides (and says goodbye), then its visibility changes too
    t1.events.dispatchEvent(new Event('pagehide'));
    t1.events.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(1);
    expect(leaders([t2])).toEqual(['t2']);
    vi.advanceTimersByTime(HEARTBEAT_MS * 2);
    expect(leaders([t2])).toEqual(['t2']);

    // Back from the back/forward cache, it is a tab again (and the oldest)
    t1.events.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    vi.advanceTimersByTime(1);
    expect(leaders([t1, t2])).toEqual(['t1']);
  });

  it('a lone tab leads at once, and a newer tab defers to it as soon as they hear each other', () => {
    vi.useFakeTimers();
    const first = openTab('t1');
    expect(first.election.isLeader()).toBe(true);

    const second = openTab('t2');
    vi.advanceTimersByTime(1);
    expect(leaders([first, second])).toEqual(['t1']);
  });

  it('a newer tab never takes over from an older one that is still beating', () => {
    vi.useFakeTimers();
    const older = openTab('t1');
    vi.advanceTimersByTime(HEARTBEAT_MS * 10);
    const newer = openTab('t9');
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(HEARTBEAT_MS);
      expect(leaders([older, newer])).toEqual(['t1']);
    }
  });

  it('leads on its own where there is no BroadcastChannel', () => {
    const alone = electLeader('slipstream-test', { id: 't5', Channel: null });
    expect(alone.isLeader()).toBe(true);
    expect(alone.otherVisible()).toBe(false);
    alone.close();
  });

  it('knows whether another live tab is visible, and hears a change at once', () => {
    vi.useFakeTimers();
    let shown = true;
    const hidden = openTab('t1', () => false);
    const visible = openTab('t2', () => shown);
    vi.advanceTimersByTime(HEARTBEAT_MS + 10);
    expect(hidden.election.otherVisible()).toBe(true);
    expect(visible.election.otherVisible()).toBe(false);

    shown = false;
    visible.events.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(1);
    expect(hidden.election.otherVisible()).toBe(false);

    // A visible tab that stopped beating doesn't count
    shown = true;
    visible.events.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(1);
    expect(hidden.election.otherVisible()).toBe(true);
    visible.channel.dead = true;
    vi.advanceTimersByTime(FAILOVER_MS + HEARTBEAT_MS);
    expect(hidden.election.otherVisible()).toBe(false);
  });
});
