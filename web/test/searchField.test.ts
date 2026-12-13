/**
 * The top-bar search: the field, its results panel (On boards / Archive /
 * Trash), the keys, and Restore.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_SETTINGS, type Bootstrap, type Task } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    api: {
      tasks: { list: vi.fn(), restore: vi.fn(), get: vi.fn(), patch: vi.fn() },
      notifications: { list: vi.fn(), ack: vi.fn(), ackAll: vi.fn() },
    },
  };
});

import { api } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { TimeStore } from '../src/lib/time.svelte.ts';
import { taskActions } from '../src/lib/actions.ts';
import TopBar from '../src/app/TopBar.svelte';
import { search } from '../src/search/search.svelte.ts';
import { board, sector, task, NOW, at } from './fixtures/boards.ts';


function bootstrap(): Bootstrap {
  return {
    serverTime: new Date(NOW).toISOString(), serverTimeZone: 'UTC', version: '0.1.0',
    boards: [board('ops', 'Operations'), board('home', 'Home', { position: 1 })],
    sectors: [sector('infra', 'Infra')], fields: [],
    tasks: [
      task('cert', { title: 'Renew infra certificates', sectorId: 'infra' }),
      task('domain', { title: 'Renew example.net domain' }),
      task('bank', { title: 'Call the bank', boardId: 'home' }),
    ],
    alarms: [], templates: [], channels: [], settings: structuredClone(DEFAULT_SETTINGS), notifications: [],
    auth: { required: false, exposedWithoutPasscode: false },
  };
}

const passport = (over: Partial<Task> = {}) =>
  task('passport', { title: 'Renew the passport', boardId: 'home', status: 'landed', landedAt: at(-90), archivedAt: at(-60), ...over });
const visa = (over: Partial<Task> = {}) => task('visa', { title: 'Renew the visa', trashedAt: at(-30), ...over });
/** Archived, then moved on to the trash by cleanup: restoring it is one step back, to the Archive. */
const permit = (over: Partial<Task> = {}) =>
  task('permit', { title: 'Renew the permit', status: 'landed', landedAt: at(-150), archivedAt: at(-120), trashedAt: at(-20), ...over });

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

let app: AppState;
let time: TimeStore;
let onopen: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.clearAllMocks();
  search.query = '';
  search.open = false;
  app = new AppState(bootstrap());
  time = new TimeStore(0);
  onopen = vi.fn();
  // The server's archive and trash answers: the scope's tasks whose title has the query
  vi.mocked(api.tasks.list).mockImplementation(async (p) =>
    (p?.scope === 'archive' ? [passport()] : p?.scope === 'trash' ? [visa(), permit()] : []).filter((t) => t.title.toLowerCase().includes(p?.q ?? ''))
  );
});

afterEach(() => {
  time.stop();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function mount() {
  const notifier = { announce: vi.fn(), announceMissed: vi.fn(), ack: vi.fn(), ackAll: vi.fn(), openTask: vi.fn() };
  render(TopBar, {
    props: { state: app, time, notifier, actions: taskActions(app, { now: () => NOW }), onopen, reduced: false },
  });
}

const field = () => screen.getByPlaceholderText('Search tasks') as HTMLInputElement;
const panel = () => screen.queryByRole('dialog', { name: 'Search results' });
const type = (q: string) => fireEvent.input(field(), { target: { value: q } });
const key = (k: string) => fireEvent.keyDown(field(), { key: k });
/** Let the 200 ms wait run out and the answers come in. */
const settle = () => vi.advanceTimersByTimeAsync(250);
/** Let a restore's answer come in and the panel show it. */
const answered = async () => {
  await vi.advanceTimersByTimeAsync(0);
  await tick();
};
/** What the field says is highlighted (for a screen reader too). */
const highlighted = () => {
  const id = field().getAttribute('aria-activedescendant');
  return id ? document.getElementById(id)?.textContent ?? null : null;
};
/** The caption of the group the highlighted result is in. */
const highlightedGroup = () => {
  const id = field().getAttribute('aria-activedescendant');
  return id ? document.getElementById(id)?.closest('[role="group"]')?.querySelector('.sr-cap')?.textContent ?? null : null;
};
/** The titles under a group's caption. */
const inGroup = (caption: string) => {
  const group = within(panel()!).queryByText(caption)?.closest('[role="group"]');
  return group ? Array.from(group.querySelectorAll('.sr-title'), (n) => n.textContent) : [];
};

describe('the search field and its results', () => {
  it('keeps focus in the field while the results show, grouped On boards / Archive / Trash', async () => {
    mount();
    field().focus();
    await type('renew');
    await settle();

    expect(document.activeElement).toBe(field());
    const results = panel()!;
    expect(within(results).getByText('On boards')).toBeTruthy();
    expect(within(results).getByText('Renew infra certificates')).toBeTruthy();
    expect(within(results).getByText('Archive')).toBeTruthy();
    expect(within(results).getByText('Renew the passport')).toBeTruthy();
    expect(within(results).getByText('Trash')).toBeTruthy();
    expect(within(results).getByText('Renew the visa')).toBeTruthy();
  });

  it('arrow keys move through the results from the field; Enter opens the highlighted one and leaves the field', async () => {
    mount();
    field().focus();
    await type('renew');
    await settle();

    await key('ArrowDown');
    expect(highlighted()).toContain('Renew infra certificates');
    await key('ArrowDown');
    await key('ArrowDown');
    await key('ArrowUp');
    expect(highlighted()).toContain('Renew example.net domain');
    await key('Enter');

    expect(onopen).toHaveBeenCalledWith('domain');
    // The card gets the keys, not the field
    expect(document.activeElement).not.toBe(field());
    expect(panel()).toBeNull();
  });

  it('Enter with nothing highlighted opens the first result', async () => {
    mount();
    field().focus();
    await type('renew');
    await key('Enter');
    expect(onopen).toHaveBeenCalledWith('cert');
  });

  it('asks the server 200 ms after the last keystroke, and drops an answer to an older query', async () => {
    const answers = new Map<string, ReturnType<typeof deferred<Task[]>>>();
    vi.mocked(api.tasks.list).mockImplementation((p) => {
      const d = deferred<Task[]>();
      answers.set(`${p?.scope}:${p?.q}`, d);
      return d.promise;
    });
    mount();
    field().focus();
    await type('re');
    await vi.advanceTimersByTimeAsync(199);
    expect(api.tasks.list).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.tasks.list).toHaveBeenCalledWith({ scope: 'archive', q: 're' });
    expect(api.tasks.list).toHaveBeenCalledWith({ scope: 'trash', q: 're' });

    // A keystroke, and the answer to "re" comes in while "renew" waits its 200 ms
    await type('renew');
    await vi.advanceTimersByTimeAsync(100);
    answers.get('archive:re')!.resolve([passport()]);
    answers.get('trash:re')!.resolve([visa()]);
    await vi.advanceTimersByTimeAsync(0);
    expect(within(panel()!).queryByText('Renew the passport')).toBeNull();

    await vi.advanceTimersByTimeAsync(100);
    expect(api.tasks.list).toHaveBeenCalledTimes(4);
    answers.get('archive:renew')!.resolve([passport()]);
    answers.get('trash:renew')!.resolve([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(within(panel()!).getByText('Renew the passport')).toBeTruthy();
    expect(within(panel()!).queryByText('Trash')).toBeNull();
  });

  it('Restore brings an archived result back to its board, where the results now show it', async () => {
    vi.mocked(api.tasks.restore).mockImplementation(async () => task('passport', { title: 'Renew the passport', boardId: 'home', version: 2 }));
    mount();
    field().focus();
    await type('passport');
    await settle();

    await fireEvent.click(within(panel()!).getByRole('button', { name: /^Restore/ }));
    await vi.advanceTimersByTimeAsync(0);

    expect(api.tasks.restore).toHaveBeenCalledWith('passport');
    expect(app.tasksById.get('passport')).toMatchObject({ boardId: 'home', archivedAt: null });
    const results = panel()!;
    expect(within(results).queryByText('Archive')).toBeNull();
    expect(within(results).getByText('On boards')).toBeTruthy();
    expect(within(results).getByText('Renew the passport')).toBeTruthy();
    expect(document.activeElement).toBe(field());
  });

  it('Enter on a highlighted archive or trash result restores it; Enter with nothing highlighted never does', async () => {
    vi.mocked(api.tasks.restore).mockImplementation(async () => task('passport', { title: 'Renew the passport', boardId: 'home', version: 2 }));
    mount();
    field().focus();
    await type('passport');
    await settle();

    await key('Enter');
    expect(api.tasks.restore).not.toHaveBeenCalled();
    expect(onopen).not.toHaveBeenCalled();

    await key('ArrowDown');
    expect(highlighted()).toContain('Renew the passport');
    await key('Enter');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.tasks.restore).toHaveBeenCalledWith('passport');
    expect(onopen).not.toHaveBeenCalled();
  });

  it('with nothing found, says what it looked for and where', async () => {
    mount();
    field().focus();
    await type('zzqx');
    await settle();
    expect(panel()!.querySelector('.sr-empty')?.textContent).toBe(
      'No tasks match “zzqx”. Search looks at titles, notes, sectors and fields, on the boards and in the archive and trash.'
    );
  });

  it('Esc clears the field, closes the results and leaves the field', async () => {
    mount();
    field().focus();
    await type('renew');
    expect(panel()).not.toBeNull();

    await key('Escape');
    expect(field().value).toBe('');
    expect(panel()).toBeNull();
    expect(document.activeElement).not.toBe(field());
  });
});

describe('restoring from the results', () => {
  it('a trash result that came from the Archive goes back there: the row moves to Archive, the highlight with it', async () => {
    vi.mocked(api.tasks.restore).mockImplementation(async () => permit({ trashedAt: null, version: 2 }));
    mount();
    field().focus();
    await type('permit');
    await settle();
    expect(inGroup('Trash')).toEqual(['Renew the permit']);

    await key('ArrowDown');
    await key('Enter');
    await answered();

    expect(app.snack?.parts).toEqual([{ strong: 'Renew the permit' }, ' restored to the Archive']);
    expect(inGroup('Trash')).toEqual([]);
    expect(inGroup('Archive')).toEqual(['Renew the permit']);
    expect(inGroup('On boards')).toEqual([]);
    expect(highlightedGroup()).toBe('Archive');
    expect(highlighted()).toContain('Renew the permit');

    // A second Enter is the next step back, for the same task: out of the archive onto its board
    vi.mocked(api.tasks.restore).mockImplementation(async () => permit({ trashedAt: null, archivedAt: null, landedAt: null, status: 'todo', version: 3 }));
    await key('Enter');
    await answered();
    expect(api.tasks.restore).toHaveBeenCalledTimes(2);
    expect(onopen).not.toHaveBeenCalled();
    expect(inGroup('On boards')).toEqual(['Renew the permit']);
    expect(highlightedGroup()).toBe('On boards');
  });

  it('a trash-only result goes back to its board, and the highlight follows it to On boards', async () => {
    vi.mocked(api.tasks.restore).mockImplementation(async () => visa({ trashedAt: null, version: 2 }));
    mount();
    field().focus();
    await type('visa');
    await settle();

    await key('ArrowDown');
    await key('Enter');
    await answered();

    expect(app.snack?.parts).toEqual([{ strong: 'Renew the visa' }, ' restored to Operations']);
    expect(inGroup('Trash')).toEqual([]);
    expect(inGroup('On boards')).toEqual(['Renew the visa']);
    expect(highlightedGroup()).toBe('On boards');
    await key('Enter');
    expect(onopen).toHaveBeenCalledWith('visa');
  });

  it('Undo on the snackbar puts a restored result back in the group it came from', async () => {
    vi.mocked(api.tasks.restore).mockImplementation(async () => task('passport', { title: 'Renew the passport', boardId: 'home', version: 2 }));
    vi.mocked(api.tasks.patch).mockImplementation(async (_id, p) => passport({ ...(p as Partial<Task>), version: 3 }));
    mount();
    field().focus();
    await type('passport');
    await settle();
    await fireEvent.click(within(panel()!).getByRole('button', { name: /^Restore/ }));
    await answered();
    expect(inGroup('On boards')).toEqual(['Renew the passport']);

    app.snack!.action!.run();
    await answered();
    expect(api.tasks.patch).toHaveBeenCalledWith('passport', { archivedAt: at(-60), landedAt: at(-90), status: 'landed', version: 2 });
    expect(inGroup('On boards')).toEqual([]);
    expect(inGroup('Archive')).toEqual(['Renew the passport']);
  });
});
