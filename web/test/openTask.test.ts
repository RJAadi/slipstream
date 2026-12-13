/**
 * openTask: opening a task's card from outside the boards (a notification,
 * the notifications panel, a search result). A tucked standby board opens
 * first; the card grows out of the task's strip when that is on screen, and
 * otherwise the route alone opens it (the card fades in).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '../src/lib/state.svelte.ts';
import { cardRequests, openTask } from '../src/card/open.svelte.ts';
import { standby } from '../src/standby/standby.svelte.ts';
import { boardsBootstrap, task } from './fixtures/boards.ts';

let app: AppState;

/** A strip on the page; `shown` lays it out inside the window (jsdom lays nothing out). */
function stripOf(id: string, shown: boolean) {
  const el = document.createElement('div');
  el.className = 'task';
  el.dataset.id = id;
  el.scrollIntoView = vi.fn();
  if (shown) el.getBoundingClientRect = () => DOMRect.fromRect({ x: 40, y: 120, width: 400, height: 72 });
  document.body.appendChild(el);
  return el;
}

const routedTo = () => window.location.hash;

beforeEach(() => {
  const data = boardsBootstrap();
  data.tasks.push(task('f1', { boardId: 'fin', title: 'Pay the tax' }), task('f2', { boardId: 'fin', title: 'Compare quotes' }));
  app = new AppState(data);
});

afterEach(async () => {
  vi.useRealTimers();
  standby.tuckAll();
  for (const id of ['a', 'b', 'f1', 'f2', 'gone']) cardRequests.takeStrip(id);
  window.location.hash = '';
  await new Promise((r) => setTimeout(r, 0));
  document.body.innerHTML = '';
});

describe('openTask', () => {
  it('a strip on screen: scrolled to, lifted, and the card explodes out of it', async () => {
    const strip = stripOf('a', true);
    await openTask(app, 'a');
    expect(strip.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    expect(strip.classList.contains('is-lifting')).toBe(true);
    expect(routedTo()).toBe('#/task/a');
    expect(cardRequests.takeStrip('a')?.strip).toBe(strip);
  });

  it('a strip off screen: only routed, so the card fades in; nothing lifts', async () => {
    const strip = stripOf('b', false);
    await openTask(app, 'b');
    expect(strip.classList.contains('is-lifting')).toBe(false);
    expect(routedTo()).toBe('#/task/b');
    expect(cardRequests.takeStrip('b')).toBeNull();
  });

  it('a copy of the strip in a card, quick add or a drag is not the one it grows from', async () => {
    const card = document.createElement('div');
    card.className = 'xo';
    document.body.appendChild(card);
    const copy = stripOf('a', true);
    card.appendChild(copy);
    await openTask(app, 'a');
    expect(copy.classList.contains('is-lifting')).toBe(false);
    expect(routedTo()).toBe('#/task/a');
  });

  it('a task on a tucked standby board: the board opens first, and the card comes once it has grown in', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const opening = openTask(app, 'f1');
    expect(standby.isOpen('fin')).toBe(true);
    expect(routedTo()).toBe('');

    // The board's strips show once it is open
    const strip = stripOf('f1', true);
    await vi.advanceTimersByTimeAsync(400);
    expect(routedTo()).toBe('');
    await vi.advanceTimersByTimeAsync(100);
    await opening;
    expect(routedTo()).toBe('#/task/f1');
    expect(strip.classList.contains('is-lifting')).toBe(true);
  });

  it('a standby board already open: no wait', async () => {
    standby.set('fin', true);
    const strip = stripOf('f2', true);
    await openTask(app, 'f2');
    expect(routedTo()).toBe('#/task/f2');
    expect(strip.classList.contains('is-lifting')).toBe(true);
  });

  it('a task that is no longer here: routed all the same (the card host says it is gone), no board opens', async () => {
    await openTask(app, 'gone');
    expect(routedTo()).toBe('#/task/gone');
    expect(standby.open).toEqual([]);
  });
});
