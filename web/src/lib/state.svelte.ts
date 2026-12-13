/**
 * Global application state store
 */

import type {
  Bootstrap,
  ServerEvent,
  Task,
  Alarm,
  Board,
  Sector,
  FieldDef,
  Template,
  Channel,
  Notification,
  Settings,
  Id,
  Level,
} from '@slipstream/shared';
import { displayAttention, effective, partitionBoard, sortActive, rawAttention } from '@slipstream/shared';
import { api, ApiError } from './api.ts';
import { plainText, richParts, type Rich, type RichPart } from './rich.ts';
import { mergeSettings, type SettingsChange } from './settings.ts';

/** How long a snackbar stays up (not counting while it is pointed at or has focus). */
export const SNACK_MS = 4200;
/** Once let go, a snackbar that was held stays at least this long more. */
const SNACK_MIN_LEFT_MS = 1000;

/** A snackbar's one action, such as Undo. */
export interface SnackAction {
  label: string;
  run: () => void;
}

/** The snackbar on screen: one at a time, a newer one replaces it. */
export interface Snack {
  id: number;
  /** The words alone. */
  message: string;
  /** The same with its bold runs (a task's title). */
  parts: RichPart[];
  action: SnackAction | null;
}

/** The rows Settings edits as you go: each change is a versioned PATCH, one at a time per row. */
export type CatalogEntity = 'board' | 'sector' | 'field' | 'template';
type CatalogRow = Board | Sector | FieldDef | Template;
export type CatalogRowOf<E extends CatalogEntity> = {
  board: Board;
  sector: Sector;
  field: FieldDef;
  template: Template;
}[E];

/**
 * One change to a catalog row: `patch` is shown at once and sent as a PATCH with
 * the row's version, unless it has its own `send` (a board's manual order),
 * which answers with the row as it is then.
 */
interface CatalogChange {
  patch: Record<string, unknown>;
  send?: () => Promise<CatalogRow>;
  done: (ok: boolean) => void;
  fail: (error: unknown) => void;
}

/** A catalog row's changes the server hasn't answered yet, on its last copy from the server. */
interface CatalogQueue {
  entity: CatalogEntity;
  base: CatalogRow;
  changes: CatalogChange[];
  /** The PATCH on its way now, settled either way; a reorder of these rows waits for it. */
  inflight: Promise<void> | null;
}

const CATALOG_ENTITIES = new Set<string>(['board', 'sector', 'field', 'template']);

function catalogApi(entity: CatalogEntity) {
  switch (entity) {
    case 'board':
      return api.boards;
    case 'sector':
      return api.sectors;
    case 'field':
      return api.fields;
    case 'template':
      return api.templates;
  }
}

interface PendingEdit {
  apply: (task: Task) => void;
  send: (target: Task) => Promise<unknown>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

interface PendingEdits {
  base: Task;
  edits: PendingEdit[];
  running: boolean;
}

function isTask(value: unknown): value is Task {
  return !!value && typeof value === 'object' && 'id' in value && 'version' in value && 'boardId' in value;
}

export class AppState {
  // Bootstrap data
  serverTime = $state<string>('');
  /** The zone the server uses while Settings → Time zone is System. */
  serverTimeZone = $state<string>('');
  version = $state<string>('');
  clockOffset = $state<number>(0); // server time - client time

  // Collections
  boards = $state<Board[]>([]);
  sectors = $state<Sector[]>([]);
  fields = $state<FieldDef[]>([]);
  tasks = $state<Task[]>([]);
  alarms = $state<Alarm[]>([]);
  templates = $state<Template[]>([]);
  channels = $state<Channel[]>([]);
  notifications = $state<Notification[]>([]);
  settings = $state<Settings>({} as Settings);
  /** Whether a passcode is set, and whether the server is reachable from other devices without one. */
  auth = $state<Bootstrap['auth']>({ required: false, exposedWithoutPasscode: false });

  // Maps for fast lookup
  tasksById = $derived(new Map(this.tasks.map((t) => [t.id, t])));
  sectorsById = $derived(new Map(this.sectors.map((s) => [s.id, s])));
  fieldsById = $derived(new Map(this.fields.map((f) => [f.id, f])));
  alarmsById = $derived(new Map(this.alarms.map((a) => [a.id, a])));
  /** What the badge counts: notifications not yet acknowledged. */
  unacknowledged = $derived(this.notifications.filter((n) => !n.acknowledgedAt));
  alarmsByTask = $derived(
    this.alarms.reduce((acc, a) => {
      if (!acc.has(a.taskId)) acc.set(a.taskId, []);
      acc.get(a.taskId)!.push(a);
      return acc;
    }, new Map<Id, Alarm[]>())
  );

  // UI state
  needsBootstrap = $state(false);
  snack = $state<Snack | null>(null);

  private snackTimer: ReturnType<typeof setTimeout> | null = null;
  private snackCount = 0;
  /** Time left on the snackbar, and when it runs out while its timer runs. */
  private snackLeft = 0;
  private snackDue = 0;
  /** Pointed at or focused: the snackbar waits. */
  private snackHeld = false;

  /** The snackbar's text, if one is up. */
  get snackbarMessage(): string | null {
    return this.snack?.message ?? null;
  }

  /** Every notification id this tab has had, so one is new to it only once. */
  private knownNotifications = new Set<Id>();

  constructor(bootstrap: Bootstrap) {
    this.loadBootstrap(bootstrap);
  }

  /**
   * Replace everything with a fresh bootstrap (after a `reset` event or a
   * reconnect). Returns the unacknowledged notifications it brought that this
   * tab never had (they went off while it was cut off), for announcing once.
   */
  reload(bootstrap: Bootstrap): Notification[] {
    return this.loadBootstrap(bootstrap);
  }

  /**
   * Show a short message in the snackbar, with an optional action (Undo). It
   * replaces whatever snackbar is up and goes after `ms`.
   */
  toast(text: Rich, opts: { action?: SnackAction; ms?: number } = {}): void {
    this.stopSnackTimer();
    const id = ++this.snackCount;
    this.snack = { id, message: plainText(text), parts: richParts(text), action: opts.action ?? null };
    this.snackLeft = opts.ms ?? SNACK_MS;
    if (!this.snackHeld) this.runSnackTimer();
  }

  /**
   * Hold the snackbar while it is pointed at or has focus (WCAG 2.2.1), and
   * let it go again: its time then carries on from what was left.
   */
  holdSnack(held: boolean): void {
    if (held === this.snackHeld) return;
    this.snackHeld = held;
    if (held) {
      this.stopSnackTimer();
    } else if (this.snack) {
      this.snackLeft = Math.max(this.snackLeft, SNACK_MIN_LEFT_MS);
      this.runSnackTimer();
    }
  }

  private runSnackTimer(): void {
    const id = this.snack?.id;
    if (id === undefined) return;
    this.snackDue = Date.now() + this.snackLeft;
    this.snackTimer = setTimeout(() => this.dismissSnack(id), this.snackLeft);
  }

  private stopSnackTimer(): void {
    if (!this.snackTimer) return;
    clearTimeout(this.snackTimer);
    this.snackTimer = null;
    this.snackLeft = Math.max(0, this.snackDue - Date.now());
  }

  /** Take the snackbar down: only that one when an id is given, so a late timer leaves a newer one up. */
  dismissSnack(id?: number): void {
    if (id !== undefined && this.snack?.id !== id) return;
    if (this.snackTimer) clearTimeout(this.snackTimer);
    this.snackTimer = null;
    this.snack = null;
  }

  /**
   * A task's attention now: the raw level (with the board's and the task's
   * due-soon windows) and whether it pulses, i.e. is above what was acknowledged.
   */
  attentionOf(task: Task, now: number): { level: Level; pulsing: boolean } {
    const board = this.boards.find((b) => b.id === task.boardId);
    const dueSoonWindowMs = board
      ? effective(task, board, this.settings).dueSoonWindowMs
      : (task.dueSoonWindowMs ?? this.settings.attention.dueSoonWindowMs);
    const raw = rawAttention(task, this.alarmsByTask.get(task.id) ?? [], {
      now,
      dueSoonWindowMs,
      alarmLeadMs: this.settings.attention.alarmLeadMs,
    });
    return displayAttention(task, raw);
  }

  /**
   * Optimistic board change: apply it locally so the board reacts at once (a new
   * sort re-sorts and animates immediately), send it with the board's version, and
   * put the board back if the server refuses.
   */
  async patchBoard(id: Id, patch: Partial<Pick<Board, 'sortMode' | 'placement'>>): Promise<void> {
    await this.patchCatalog('board', id, patch).catch(() => this.toast('Couldn’t save that change'));
  }

  /** The changes on their way per catalog row, by `entity:id`. */
  private catalogPending = new Map<string, CatalogQueue>();
  /** A reorder on its way, per kind of row: changes to those rows wait for it (it changes their versions). */
  private catalogGates = new Map<CatalogEntity, Promise<void>>();
  /** The order a reorder on its way shows (position by id), kept on screen over any copy that comes back meanwhile. */
  private catalogOrders = new Map<CatalogEntity, Map<Id, number>>();

  /** A row as it shows: in the place a reorder on its way gives it. */
  private placed<T extends CatalogRow>(entity: CatalogEntity, row: T): T {
    const position = this.catalogOrders.get(entity)?.get(row.id);
    return position === undefined || position === row.position ? row : { ...row, position };
  }

  private catalogList(entity: CatalogEntity): CatalogRow[] {
    return this.getCollection(entity) as CatalogRow[];
  }

  /** Put a catalog row's last server copy, with its waiting changes on top, on screen. */
  private showCatalog(id: Id, queue: CatalogQueue): void {
    const shown = { ...($state.snapshot(queue.base) as CatalogRow) };
    for (const change of queue.changes) Object.assign(shown, change.patch);
    const list = this.catalogList(queue.entity);
    const idx = list.findIndex((row) => row.id === id);
    if (idx >= 0) list[idx] = this.placed(queue.entity, shown);
  }

  /**
   * A change to a board, sector, field or template (Settings saves as you go):
   * shown at once, sent as a PATCH with the row's version, one change at a time
   * per row, each with the version the one before came back with. A pushed copy
   * meanwhile becomes the base and the waiting changes stay on top of it.
   * Resolves true once saved. On a 409 the row is refreshed from the server (and
   * the snackbar says so), the change gives way, and it resolves false; any other
   * refusal takes the change back off and rejects with the error.
   */
  patchCatalog<E extends CatalogEntity>(entity: E, id: Id, patch: Partial<CatalogRowOf<E>>): Promise<boolean> {
    return this.queueCatalog(entity, id, patch as Record<string, unknown>);
  }

  /** Line a change up behind the row's others (see patchCatalog). */
  private queueCatalog(entity: CatalogEntity, id: Id, patch: Record<string, unknown>, send?: () => Promise<CatalogRow>): Promise<boolean> {
    const key = `${entity}:${id}`;
    let queue = this.catalogPending.get(key);
    if (!queue) {
      const row = this.catalogList(entity).find((r) => r.id === id);
      if (!row) return Promise.resolve(false);
      queue = { entity, base: $state.snapshot(row) as CatalogRow, changes: [], inflight: null };
      this.catalogPending.set(key, queue);
    }
    const q = queue;
    const done = new Promise<boolean>((resolve, reject) => {
      q.changes.push({ patch, send, done: resolve, fail: reject });
    });
    this.showCatalog(id, q);
    if (q.changes.length === 1) void this.sendCatalog(key, id, q);
    return done;
  }

  private async sendCatalog(key: string, id: Id, queue: CatalogQueue): Promise<void> {
    const rows = catalogApi(queue.entity);
    while (queue.changes.length) {
      // A reorder of these rows on its way goes first: the rows it moves come back with new versions
      const gate = this.catalogGates.get(queue.entity);
      if (gate) await gate;
      const change = queue.changes[0];
      let ok = true;
      let failure: unknown = null;
      try {
        const sent = change.send ? change.send() : (rows.patch(id, { ...change.patch, version: queue.base.version }) as Promise<CatalogRow>);
        queue.inflight = sent.then(
          () => {},
          () => {}
        );
        const updated = await sent;
        if (updated.version >= queue.base.version) queue.base = updated;
      } catch (error) {
        ok = false;
        if (error instanceof ApiError && error.status === 409) {
          try {
            const fresh = (await rows.get(id)) as CatalogRow;
            if (fresh.version >= queue.base.version) queue.base = fresh;
          } catch {
            // The refresh failed too: the change is dropped on the last copy known
          }
          this.toast('Updated elsewhere — refreshed');
        } else {
          failure = error ?? new Error('Request failed');
        }
      }
      queue.inflight = null;
      queue.changes.shift();
      this.showCatalog(id, queue);
      if (failure) change.fail(failure);
      else change.done(ok);
    }
    if (this.catalogPending.get(key) === queue) this.catalogPending.delete(key);
  }

  /**
   * A new order for every board, sector, field or template (`ids`, all of them,
   * first to last): shown at once, saved with one reorder call, and put back as
   * it was if the server refuses. Whether it was saved.
   *
   * The server writes only the rows that move, and each comes back with its new
   * version, which is taken in at once (its event can come later), so the next
   * change to it goes with the right version. A change to one of these rows
   * already on its way is sent first; one made meanwhile waits for the reorder.
   */
  async reorderCatalog(entity: CatalogEntity, ids: Id[]): Promise<boolean> {
    const list = this.catalogList(entity);
    const before = new Map(list.map((row) => [row.id, row.position]));
    const place = (position: (id: Id) => number | undefined) => {
      list.forEach((row, i) => {
        const p = position(row.id);
        if (p !== undefined && p !== row.position) list[i] = { ...row, position: p } as CatalogRow;
      });
      for (const queue of this.catalogQueues(entity)) {
        const p = position(queue.base.id);
        if (p !== undefined) queue.base = { ...queue.base, position: p } as CatalogRow;
      }
    };
    const order = new Map(ids.map((id, i) => [id, i]));
    const stopShowing = () => {
      if (this.catalogOrders.get(entity) === order) this.catalogOrders.delete(entity);
    };
    this.catalogOrders.set(entity, order);
    place((id) => order.get(id));

    const previous = this.catalogGates.get(entity);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    this.catalogGates.set(entity, gate);
    try {
      if (previous) await previous;
      await Promise.all(this.catalogQueues(entity).map((queue) => queue.inflight));
      const { moved } = await catalogApi(entity).reorder(ids);
      stopShowing();
      for (const row of moved ?? []) this.apply({ type: 'upsert', entity, data: row } as ServerEvent);
      return true;
    } catch {
      stopShowing();
      place((id) => before.get(id));
      this.toast('Couldn’t save the new order');
      return false;
    } finally {
      release();
      if (this.catalogGates.get(entity) === gate) this.catalogGates.delete(entity);
    }
  }

  private catalogQueues(entity: CatalogEntity): CatalogQueue[] {
    return [...this.catalogPending.values()].filter((queue) => queue.entity === entity);
  }

  /**
   * Make a board manual with its active tasks in this order (top first), so it
   * goes on showing them so; the server ranks them, its other tasks after. Not
   * optimistic: the new ranks and the board arrive together, so the board never
   * shows its old ranks as a manual order. It goes in line with the board's
   * other changes, after any already on its way (it changes the board's
   * version). Whether it worked.
   */
  async setManualOrder(id: Id, ids: Id[]): Promise<boolean> {
    const send = async () => {
      const { board, tasks } = await api.boards.manualOrder(id, ids);
      for (const task of tasks) this.apply({ type: 'upsert', entity: 'task', data: task });
      return board;
    };
    try {
      return await this.queueCatalog('board', id, {}, send);
    } catch {
      this.toast('Couldn’t switch to manual order');
      return false;
    }
  }


  /** The settings changes the server hasn't answered yet, sent one at a time, on its last copy. */
  private settingsQueue: { change: SettingsChange; done: (ok: boolean) => void; fail: (error: unknown) => void }[] = [];
  private settingsBase: Settings | null = null;

  /** The server's last copy with the waiting changes on top, on screen. */
  private showSettings(): void {
    if (!this.settingsBase) return;
    this.settings = this.settingsQueue.reduce((shown, { change }) => mergeSettings(shown, change), this.settingsBase);
  }

  /**
   * A change to the settings (Settings saves as you go): shown at once, then
   * sent as a PATCH, one at a time, so they land in the order made. A pushed
   * copy meanwhile becomes the base and the waiting changes stay on top.
   * Resolves true once saved; a refusal takes the change back off and rejects.
   */
  patchSettings(change: SettingsChange): Promise<boolean> {
    if (!this.settingsQueue.length) this.settingsBase = $state.snapshot(this.settings) as Settings;
    const done = new Promise<boolean>((resolve, reject) => {
      this.settingsQueue.push({ change, done: resolve, fail: reject });
    });
    this.showSettings();
    if (this.settingsQueue.length === 1) void this.sendSettings();
    return done;
  }

  private async sendSettings(): Promise<void> {
    while (this.settingsQueue.length) {
      const { change, done, fail } = this.settingsQueue[0];
      let failure: unknown = null;
      try {
        this.settingsBase = await api.settings.patch(change);
      } catch (error) {
        failure = error ?? new Error('Request failed');
      }
      this.settingsQueue.shift();
      this.showSettings();
      if (failure) fail(failure);
      else done(true);
    }
    this.settingsBase = null;
  }

  /** Whether any change is still on its way to the server (a task, a Settings row or the settings). */
  hasUnsaved(): boolean {
    return this.pending.size > 0 || this.catalogPending.size > 0 || this.settingsQueue.length > 0;
  }

  /** Take in a bootstrap; returns its unacknowledged notifications this tab never had. */
  private loadBootstrap(data: Bootstrap): Notification[] {
    const unknown = data.notifications.filter((n) => !n.acknowledgedAt && !this.knownNotifications.has(n.id));
    for (const n of data.notifications) this.knownNotifications.add(n.id);

    this.serverTime = data.serverTime;
    this.serverTimeZone = data.serverTimeZone;
    this.version = data.version;
    this.clockOffset = Date.parse(data.serverTime) - Date.now();

    this.boards = data.boards;
    this.sectors = data.sectors;
    this.fields = data.fields;
    this.tasks = data.tasks;
    this.alarms = data.alarms;
    this.templates = data.templates;
    this.channels = data.channels;
    this.notifications = data.notifications;
    if (this.settingsQueue.length) {
      this.settingsBase = data.settings;
      this.showSettings();
    } else {
      this.settings = data.settings;
    }
    this.auth = data.auth;

    this.needsBootstrap = false;
    return unknown;
  }

  /**
   * Apply a server event to the state
   */
  apply(event: ServerEvent): void {
    if (event.type === 'reset') {
      this.needsBootstrap = true;
      return;
    }

    if (event.type === 'settings') {
      if (this.settingsQueue.length) {
        // Changes are on their way: the pushed copy becomes their base, they stay on top
        this.settingsBase = event.data;
        this.showSettings();
      } else {
        this.settings = event.data;
      }
      return;
    }

    if (event.type === 'notification') {
      this.takeNotification(event.data);
      return;
    }

    if (event.type === 'upsert' && event.entity === 'notification') {
      this.takeNotification(event.data as Notification);
      return;
    }

    if (event.type === 'upsert') {
      const { entity, data } = event;
      const collection = this.getCollection(entity);
      const idx = collection.findIndex((item) => item.id === (data as any).id);

      const waiting = this.catalogPending.get(`${entity}:${(data as any).id}`);
      if (waiting && idx >= 0) {
        // Settings changes are on their way: the pushed copy becomes their base, they stay on top
        const incoming = data as CatalogRow;
        if (incoming.version > waiting.base.version) {
          waiting.base = incoming;
          this.showCatalog(incoming.id, waiting);
        }
        return;
      }

      if (idx >= 0 && entity === 'task') {
        const incoming = data as Task;
        const queue = this.pending.get(incoming.id);
        if (queue) {
          // Edits are on their way: the pushed copy becomes their base and they are replayed onto it,
          // so a change made elsewhere stays and the queued edits go out with its version
          if (incoming.version > queue.base.version) {
            queue.base = incoming;
            this.showPending(incoming.id, queue);
          }
          return;
        }
        // A late copy older than what is here changes nothing
        if (incoming.version < (collection[idx] as Task).version) return;
        collection[idx] = incoming;
      } else if (idx >= 0 && CATALOG_ENTITIES.has(entity)) {
        const incoming = data as CatalogRow;
        // A late copy older than what is here changes nothing
        if (incoming.version < (collection[idx] as CatalogRow).version) return;
        collection[idx] = this.placed(entity as CatalogEntity, incoming) as any;
      } else if (idx >= 0) {
        collection[idx] = data as any;
      } else {
        collection.push(data as any);
      }

      // Trigger reactivity
      this[entity === 'field' ? 'fields' : (`${entity}s` as keyof this)] = collection as any;
      return;
    }

    if (event.type === 'delete') {
      const { entity, id } = event;
      const collection = this.getCollection(entity);
      const filtered = collection.filter((item: any) => item.id !== id);

      this[entity === 'field' ? 'fields' : (`${entity}s` as keyof this)] = filtered as any;
      return;
    }
  }

  /** A notification, new or a newer copy (an older copy changes nothing). */
  private takeNotification(incoming: Notification): void {
    this.knownNotifications.add(incoming.id);
    const idx = this.notifications.findIndex((n) => n.id === incoming.id);
    if (idx < 0) this.notifications = [incoming, ...this.notifications];
    else if (incoming.version >= this.notifications[idx].version) this.notifications[idx] = incoming;
  }

  /** Notifications loaded from the history (the panel): the ones not here are added, newer copies here are kept. */
  mergeNotifications(list: Notification[]): void {
    for (const n of list) this.takeNotification(n);
  }

  /**
   * Show the matching open notifications acknowledged at `at`, before the server
   * says so. Returns how to put them back (those still as this left them).
   */
  markNotificationsAcked(match: (n: Notification) => boolean, at: string): () => void {
    const marked: Id[] = [];
    for (const n of this.notifications) {
      if (n.acknowledgedAt || !match(n)) continue;
      n.acknowledgedAt = at;
      marked.push(n.id);
    }
    return () => {
      for (const n of this.notifications) if (marked.includes(n.id) && n.acknowledgedAt === at) n.acknowledgedAt = null;
    };
  }

  private getCollection(entity: string): Array<Board | Sector | FieldDef | Task | Alarm | Template | Channel | Notification> {
    switch (entity) {
      case 'board':
        return this.boards;
      case 'sector':
        return this.sectors;
      case 'field':
        return this.fields;
      case 'task':
        return this.tasks;
      case 'alarm':
        return this.alarms;
      case 'template':
        return this.templates;
      case 'channel':
        return this.channels;
      case 'notification':
        return this.notifications;
      default:
        return [];
    }
  }

  /**
   * The edits per task that the server hasn't answered yet, on top of the last
   * copy of the task the server gave (`base`). What is on screen is always the
   * base with these edits applied, in order.
   */
  private pending = new Map<Id, PendingEdits>();

  /**
   * Optimistic update: apply locally at once, then call the API. A task's edits
   * go to the server one at a time, each only once the one before is done
   * (including the refetch after a 409). `apiCall` gets the task as the server
   * should have it after this edit (its last copy with this edit applied, and
   * that copy's version), so it can send just that.
   *
   * A newer copy of the task (pushed, refetched or returned) replaces the base,
   * and the edits still waiting are replayed onto it. On a 409 this edit is
   * dropped for the refreshed task and the ones behind it go on; on another
   * error it is dropped and the error rethrown.
   */
  optimistic(
    id: Id,
    patchFn: (task: Task) => void,
    apiCall: (target: Task) => Promise<Task | unknown>
  ): Promise<void> {
    const task = this.tasksById.get(id);
    if (!task) return Promise.resolve();

    let queue = this.pending.get(id);
    if (!queue) {
      queue = { base: $state.snapshot(task) as Task, edits: [], running: false };
      this.pending.set(id, queue);
    }
    const done = new Promise<void>((resolve, reject) => {
      queue.edits.push({ apply: patchFn, send: apiCall, resolve, reject });
    });
    this.showPending(id, queue);
    if (!queue.running) void this.sendPending(id, queue);
    return done;
  }

  /** Put the base with the waiting edits applied on screen. */
  private showPending(id: Id, queue: PendingEdits) {
    const shown = $state.snapshot(queue.base) as Task;
    for (const edit of queue.edits) edit.apply(shown);
    const idx = this.tasks.findIndex((t) => t.id === id);
    if (idx >= 0) this.tasks[idx] = shown;
  }

  private async sendPending(id: Id, queue: PendingEdits) {
    queue.running = true;
    while (queue.edits.length) {
      const edit = queue.edits[0];
      const target = $state.snapshot(queue.base) as Task;
      edit.apply(target);
      let failure: unknown = null;
      try {
        const result = await edit.send(target);
        if (isTask(result) && result.id === id) {
          if (result.version >= queue.base.version) queue.base = result;
        } else {
          // No task came back: take the change as made until a newer copy arrives
          queue.base = target;
        }
      } catch (error: any) {
        if (error?.status === 409 && error?.code === 'version_conflict') {
          // Changed elsewhere: this edit gives way to the refreshed task; the ones behind it go on
          try {
            const fresh = await api.tasks.get(id);
            if (fresh.version >= queue.base.version) queue.base = fresh;
            this.toast('Updated elsewhere — refreshed', { ms: 3000 });
          } catch {
            // The refetch failed too: this edit is dropped on the last copy known
          }
        } else {
          failure = error ?? new Error('Request failed');
        }
      }
      queue.edits.shift();
      this.showPending(id, queue);
      if (failure) edit.reject(failure);
      else edit.resolve();
    }
    queue.running = false;
    if (this.pending.get(id) === queue) this.pending.delete(id);
  }

  /**
   * Board view: partition and sort tasks
   */
  boardView(boardId: Id, now: number): {
    holding: Task[];
    active: Task[];
    landed: Task[];
  } {
    const boardTasks = this.tasks.filter((t) => t.boardId === boardId);
    const board = this.boards.find((b) => b.id === boardId);
    if (!board) return { holding: [], active: [], landed: [] };

    const partitioned = partitionBoard(boardTasks, now);

    // Build levelOf function
    const levelOf = (task: Task): Level => {
      const taskAlarms = this.alarmsByTask.get(task.id) || [];
      const { dueSoonWindowMs, alarmLeadMs } = this.settings.attention;
      return rawAttention(task, taskAlarms, { now, dueSoonWindowMs, alarmLeadMs });
    };

    // Sort active tasks
    partitioned.active = sortActive(partitioned.active, board, {
      now,
      priorityLeadsMs: this.settings.attention.priorityLeadsMs,
      levelOf,
    });

    return partitioned;
  }
}
