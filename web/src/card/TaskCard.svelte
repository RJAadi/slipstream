<!--
  The task card: a strip exploded into a grid of tiles, one per field, each with
  its editor. It also serves as the full new-task form (mode="create").

  Opening: the overlay is laid out hidden, then explode.ts morphs it out of the
  strip (or an origin rect, or fades it in). Once open, the animations are
  committed so edits can resize the card; closing rebuilds the move from where
  everything is and plays it back into the strip.
-->
<script lang="ts">
  import './card.css';
  import { onMount, tick, untrack } from 'svelte';
  import type { Alarm, Board, Id, Priority, Task } from '@slipstream/shared';
  import { effective, rawAttention } from '@slipstream/shared';
  import { taskActions, trashQuestion } from '../lib/actions.ts';
  import { keepFocus } from '../lib/keyboard.ts';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { motion } from '../motion/motion.svelte.ts';
  import { sectorLook } from '../board/sector.ts';
  import { sortedBy } from '../board/sort.ts';
  import type { ClockOpts } from '../board/when.ts';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Menu, { type MenuEntry } from '../ui/Menu.svelte';
import { confirms } from '../ui/confirm.svelte.ts';
  import { provideCard, type CardEdits } from './context.ts';
  import {
    alarmBody,
    createBody,
    draftAlarm,
    draftEdits,
    draftTask,
    errorWords,
    createTask,
    newTaskBoard,
    taskEdits,
  } from './edits.ts';
  import {
    cardFrame,
    cardTop,
    closeCard,
    fitSurface,
    landStrip,
    LIFT_MS,
    openCard,
    settleCard,
    stripOnScreen,
    type Explosion,
    type Origin,
  } from './explode.ts';
  import type { NewTaskDraft } from './open.svelte.ts';
  import { cardTiles } from './tiles.ts';
  import Alarms from './tiles/Alarms.svelte';
  import Checklist from './tiles/Checklist.svelte';
  import Created from './tiles/Created.svelte';
  import CustomField from './tiles/CustomField.svelte';
  import Eta from './tiles/Eta.svelte';
  import Link from './tiles/Link.svelte';
  import Notes from './tiles/Notes.svelte';
  import PriorityTile from './tiles/Priority.svelte';
  import Progress from './tiles/Progress.svelte';
  import Repeat from './tiles/Repeat.svelte';
  import State from './tiles/State.svelte';
  import TimeTracked from './tiles/TimeTracked.svelte';
  import Title from './tiles/Title.svelte';

  interface Props {
    state: AppState;
    time: TimeStore;
    mode?: 'edit' | 'create';
    /** Edit mode: the task. */
    taskId?: Id;
    /** Edit mode: the strip a click opened the card from (already lifting), and when its lift began. */
    from?: { strip: HTMLElement; liftedAt: number } | null;
    /** Create mode: the new task's starting values. */
    draft?: NewTaskDraft;
    /** Create mode: what the card grows out of; without one it fades in. */
    origin?: Origin | null;
    /** Create mode: what it collapses into when cancelled, instead of `origin`. */
    closeTo?: HTMLElement | null;
    /** Set to false to collapse the card; `onclosed` follows once it is gone. */
    open: boolean;
    /** The user asked to close (Escape, scrim, close button). */
    onrequestclose: () => void;
    onclosed: () => void;
  }

  let {
    state: app,
    time,
    mode = 'edit',
    taskId,
    from = null,
    draft,
    origin = null,
    closeTo = null,
    open,
    onrequestclose,
    onclosed,
  }: Props = $props();

  // Mode is fixed for the card's life
  const creating = untrack(() => mode === 'create');

  const HOUR = 3_600_000;

  // ---- The task: live, or the new-task draft ----

  // A new task goes on a board that exists (the one asked for, the default, or the first main board)
  const draftState = $state(
    creating
      ? untrack(() => draftTask({ ...draft!, boardId: newTaskBoard(draft!.boardId, app.boards, app.settings) ?? '' }, time.now))
      : null
  );
  const draftAlarms = $state({
    list: creating ? (untrack(() => draft?.alarms) ?? []).map((d, i) => draftAlarm(d, i, Date.now())) : ([] as Alarm[]),
  });

  let lastSeen: Task | undefined;
  const task = $derived.by((): Task => {
    const t = creating ? draftState! : taskId ? app.tasksById.get(taskId) : undefined;
    if (t) lastSeen = t;
    return (t ?? lastSeen)!;
  });
  const gone = $derived(
    creating
      ? !app.boards.length
      : !taskId || !app.tasksById.get(taskId) || !!task.trashedAt || !!task.archivedAt
  );

  const board = $derived<Board>(app.boards.find((b) => b.id === task.boardId) ?? app.boards[0]);
  const sector = $derived(task.sectorId ? app.sectorsById.get(task.sectorId) : undefined);
  const look = $derived(sectorLook(sector));
  const alarms = $derived(creating ? draftAlarms.list : (app.alarmsByTask.get(task.id) ?? []));

  const reduced = $derived(motion.reduced);
  const clock = $derived<ClockOpts>({
    tz: app.settings.display.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    hour12: app.settings.display.clock.hour12,
  });
  // As the server picks it for a repeat (Settings, else its own zone)
  const repeatZone = $derived(app.settings.display.timeZone ?? (app.serverTimeZone || clock.tz));

  const eff = $derived(effective(task, board, app.settings));
  const level = $derived(
    creating
      ? 0
      : rawAttention(task, alarms, {
          now: time.now,
          dueSoonWindowMs: eff.dueSoonWindowMs,
          alarmLeadMs: app.settings.attention.alarmLeadMs,
        })
  );

  // The card edits one task (or one draft) for its whole life
  const edits: CardEdits = untrack(() =>
    creating
      ? draftEdits(draftState!, draftAlarms, () => time.now)
      : taskEdits(app, taskId!, { now: () => time.now, level: () => level })
  );
  // Land, trash, move, pin and duplicate, as the context menu does them (with Undo where it offers one)
  const actions = untrack(() => taskActions(app, { now: () => time.now }));

  provideCard({
    get task() {
      return task;
    },
    get board() {
      return board;
    },
    get sector() {
      return sector;
    },
    get alarms() {
      return alarms;
    },
    get fields() {
      return app.fieldsById;
    },
    get now() {
      return time.now;
    },
    get clock() {
      return clock;
    },
    get repeatZone() {
      return repeatZone;
    },
    get level() {
      return level;
    },
    get dueSoonWindowMs() {
      return eff.dueSoonWindowMs;
    },
    get notifyAtEta() {
      return eff.notifyAtEta;
    },
    get reduced() {
      return reduced;
    },
    edit: edits,
  });

  // ---- Tiles ----

  /** Fields added with "+ Field", and fields that showed once (so clearing a value never pulls a tile away). */
  let extra = $state<Id[]>([]);
  const tiles = $derived(cardTiles(task, board, app.fieldsById, alarms.length, extra));
  const hasRepeatTile = $derived(tiles.some((t) => t.k === 'repeat'));

  $effect(() => {
    const shown = tiles.flatMap((t) => (t.field ? [t.field.id] : []));
    untrack(() => {
      const add = shown.filter((id) => !extra.includes(id));
      if (add.length) extra = [...extra, ...add];
    });
  });

  const addable = $derived.by(() => {
    const shown = new Set(tiles.flatMap((t) => (t.field ? [t.field.id] : [])));
    return [...app.fields]
      .filter((f) => f.enabled && !shown.has(f.id) && !(f.builtin && f.key === 'priority'))
      .sort((a, b) => a.position - b.position);
  });


  // ---- Header ----

  const meta = $derived.by(() => {
    if (creating) return `New task · ${sortedBy(board.sortMode)}`;
    const view = app.boardView(board.id, time.now);
    const pos = view.active.findIndex((t) => t.id === task.id);
    const where =
      pos >= 0
        ? `Task ${pos + 1} of ${view.active.length}`
        : view.holding.some((t) => t.id === task.id)
          ? 'Holding'
          : task.landedAt
            ? 'Landed'
            : 'Not on the board';
    return `${where} · ${sortedBy(board.sortMode)}`;
  });

  // ---- Menus ----

  let menu = $state<'more' | 'move' | 'sector' | 'field' | null>(null);
  let moreBtn = $state<HTMLButtonElement>();
  let avBtn = $state<HTMLButtonElement>();
  let fieldBtn = $state<HTMLButtonElement>();

  const moreEntries = $derived<MenuEntry[]>([
    { kind: 'item', label: 'Move to…', icon: 'move_item', onselect: () => (menu = 'move') },
    { kind: 'item', label: 'Sector…', icon: 'sell', onselect: () => (menu = 'sector') },
    ...(creating
      ? []
      : ([
          ...(level > task.ackLevel
            ? [{ kind: 'item', label: 'Acknowledge', icon: 'done_all', onselect: () => edits.op('ack') } as MenuEntry]
            : []),
          { kind: 'separator' },
          { kind: 'item', label: 'Duplicate', icon: 'content_copy', onselect: duplicate },
        ] as MenuEntry[])),
  ]);

  const moveEntries = $derived<MenuEntry[]>([
    { kind: 'header', text: 'Move to…' },
    ...[...app.boards]
      .sort((a, b) => (a.placement === b.placement ? a.position - b.position : a.placement === 'main' ? -1 : 1))
      .map(
        (b): MenuEntry => ({
          kind: 'item',
          label: b.placement === 'standby' ? `${b.name} (standby)` : b.name,
          checked: b.id === task.boardId,
          onselect: () => moveTo(b),
        })
      ),
  ]);

  const sectorEntries = $derived<MenuEntry[]>([
    { kind: 'header', text: 'Sector' },
    { kind: 'item', label: 'No sector', checked: !task.sectorId, disc: null, onselect: () => edits.patch({ sectorId: null }) },
    ...[...app.sectors]
      .sort((a, b) => a.position - b.position)
      .map((s): MenuEntry => {
        const { colorSet, icon } = sectorLook(s);
        return {
          kind: 'item',
          label: s.name,
          checked: s.id === task.sectorId,
          disc: { colorSet, icon },
          onselect: () => edits.patch({ sectorId: s.id }),
        };
      }),
  ]);

  const fieldEntries = $derived<MenuEntry[]>([
    { kind: 'header', text: 'Add a field' },
    ...addable.map(
      (f): MenuEntry => ({
        kind: 'item',
        label: f.label,
        onselect: () => (extra = [...extra, f.id]),
      })
    ),
  ]);

  function moveTo(b: Board) {
    if (b.id === task.boardId) return;
    if (creating) {
      draftState!.boardId = b.id;
      return;
    }
    void actions.move(task.id, b.id);
  }

  function duplicate() {
    void actions.duplicate(task.id);
  }

  // ---- Footer actions: the card closes first, so the strip is seen to move ----

  let afterClose: (() => unknown) | null = null;

  function closeThen(action: () => unknown) {
    afterClose = action;
    requestClose();
  }

  let trashBtn = $state<HTMLButtonElement>();
  // Confirm before trash asks over the open card, so Cancel leaves it as it was
  let asking = $state(false);

  async function trash() {
    const id = task.id;
    if (!app.settings.behaviour.confirmTrash) {
      closeThen(() => actions.trash(id));
      return;
    }
    asking = true;
    const ok = await confirms.ask(trashQuestion(task.title));
    asking = false;
    if (closing || gone) return;
    if (!ok) {
      await tick();
      trashBtn?.focus({ preventScroll: true });
      return;
    }
    closeThen(() => actions.trash(id, { confirmed: true }));
  }

  function hold() {
    const id = task.id;
    closeThen(() => actions.hold(id, time.now + HOUR));
  }

  function pin() {
    const id = task.id;
    const pinned = !task.pinned;
    closeThen(() => actions.pin(id, pinned));
  }

  function land() {
    const id = task.id;
    closeThen(() => actions.land(id));
  }

  const holding = $derived(!!task.holdUntil && Date.parse(task.holdUntil) > time.now && !task.landedAt);

  // ---- Create mode: save ----

  let saving = $state(false);
  let saved = false;

  async function save() {
    const t = draftState!;
    // The board may have gone while the form was open: never send an unknown id
    const boardId = newTaskBoard(t.boardId, app.boards, app.settings);
    if (!boardId) {
      app.toast('Add a board first');
      return;
    }
    t.boardId = boardId;
    if (!t.title.trim()) {
      app.toast('Give the task a title first');
      cardEl.querySelector<HTMLTextAreaElement>('.t-call textarea')?.focus();
      return;
    }
    saving = true;
    try {
      // Once the task exists a failed alarm doesn't keep the form open (saving again would add it twice)
      await createTask(app, createBody(t), draftAlarms.list.map(alarmBody), actions);
    } catch (e) {
      saving = false;
      app.toast(errorWords(e, 'Couldn’t add the task'));
      return;
    }
    saving = false;
    saved = true;
    requestClose();
  }

  // ---- Open and close ----

  let overlay: HTMLDivElement;
  let scrim: HTMLDivElement;
  let surface: HTMLDivElement;
  let ghosts: HTMLDivElement;
  let cardEl: HTMLDivElement;
  let closeBtn = $state<HTMLButtonElement>();

  let pending = $state(true);
  let closing = false;
  let ex: Explosion | null = null;
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  let returnFocus: HTMLElement | null = null;
  /** False once the card is unmounted: late callbacks (a finished open, a tick) then do nothing. */
  let alive = true;

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  /** Width, left and height cap from the viewport; top from the laid-out height. */
  function layout(settled: boolean) {
    const f = cardFrame(innerWidth, innerHeight);
    cardEl.style.width = `${f.width}px`;
    cardEl.style.left = `${f.left}px`;
    if (!settled) {
      cardEl.style.maxHeight = `${f.maxHeight}px`;
      cardEl.style.top = '0px';
      cardEl.style.top = `${cardTop(innerHeight, cardEl.offsetHeight)}px`;
    }
    // Once open the top stays put; the card may grow down to 20 px above the bottom, then scrolls
    cardEl.style.maxHeight = `${innerHeight - cardEl.offsetTop - 20}px`;
  }

  function findStrip(): HTMLElement | null {
    if (creating) return null;
    return document.querySelector<HTMLElement>(`.task[data-id="${CSS.escape(task.id)}"]`);
  }

  function requestClose() {
    if (!closing) onrequestclose();
  }

  function begin(strip: HTMLElement | null) {
    startTimer = null;
    if (closing) return;
    // Measure again: text areas size themselves to their text after mounting
    layout(false);
    pending = false;
    ex = openCard(strip, cardEl, { overlay, scrim, surface, ghosts }, {
      reduced,
      origin: creating ? origin : null,
      ghostData: { sc: look.colorSet },
    });
    const opened = ex;
    opened.opened.then(() => {
      if (!alive || closing || ex !== opened) return;
      settleCard(opened);
      layout(true);
      fitSurface(opened);
      const first = creating ? cardEl.querySelector<HTMLElement>('.t-call textarea') : closeBtn;
      first?.focus({ preventScroll: true });
    });
  }

  async function runClose() {
    if (closing) return;
    closing = true;
    menu = null;
    if (startTimer) clearTimeout(startTimer);
    const active = document.activeElement as HTMLElement | null;
    if (active && overlay.contains(active)) active.blur();

    const strip = findStrip();
    if (ex) {
      await closeCard(ex, creating ? (closeTo ?? origin) : strip, { fade: creating && saved });
    }
    landStrip(from?.strip ?? null);
    if (strip && strip !== from?.strip) landStrip(strip);
    if (closeTo) landStrip(closeTo);
    const focusTo = strip?.isConnected ? strip.querySelector<HTMLElement>('.t-hit') : returnFocus;
    if (focusTo?.isConnected) focusTo.focus({ preventScroll: true });
    // The footer action runs while the card is still here to read the task from
    const run = afterClose;
    afterClose = null;
    run?.();
    // That action may move the strip (landed, held, re-sorted) or take it away: focus goes with it
    if (run && !creating) keepFocus(task.id);
    onclosed();
  }

  // The host (route or create request) decides; a task that went away closes too
  $effect(() => {
    if (!open || gone) untrack(() => void runClose());
  });

  // A long card scrolls under its head and its footer; a rule on either says there is more that way
  let moreBelow = $state(false);
  let moreAbove = $state(false);
  function checkMore() {
    if (!cardEl) return;
    moreBelow = cardEl.scrollTop + cardEl.clientHeight < cardEl.scrollHeight - 1;
    moreAbove = cardEl.scrollTop > 0;
  }
  $effect(() => {
    void task;
    void tiles;
    void tick().then(checkMore);
  });

  onMount(() => {
    returnFocus = document.activeElement as HTMLElement | null;
    layout(false);
    const strip = from && stripOnScreen(from.strip) ? from.strip : null;
    if (from && !strip) landStrip(from.strip);
    const wait = strip && !reduced ? Math.max(0, LIFT_MS - (performance.now() - from!.liftedAt)) : 0;
    if (wait > 0) startTimer = setTimeout(() => begin(strip), wait);
    else void tick().then(() => alive && begin(strip));

    const ro = new ResizeObserver(() => {
      if (ex?.settled) fitSurface(ex);
      checkMore();
    });
    ro.observe(cardEl);
    const onResize = () => {
      if (!ex?.settled) return;
      layout(true);
      fitSurface(ex);
    };
    window.addEventListener('resize', onResize);
    return () => {
      alive = false;
      ro.disconnect();
      window.removeEventListener('resize', onResize);
      if (startTimer) clearTimeout(startTimer);
    };
  });

  // ---- Keys ----

  function typing(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el) return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    return el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((el as HTMLInputElement).type);
  }

  function onWindowKey(e: KeyboardEvent) {
    if (closing || pending || asking || e.defaultPrevented || menu) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      requestClose();
      return;
    }
    if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target) && !overlay.querySelector('.pop')) {
      e.preventDefault();
      const p = (Number(e.key) - 1) as Priority;
      if (p !== task.priority) void edits.patch({ priority: p });
    }
  }

  const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), textarea, select, [tabindex="0"]';

  /** Keep Tab inside the card while it is open. */
  function onOverlayKey(e: KeyboardEvent) {
    if (e.key !== 'Tab') return;
    const list = Array.from(cardEl.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    const inside = cardEl.contains(document.activeElement);
    if (e.shiftKey && (document.activeElement === first || !inside)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window onkeydown={onWindowKey} />

<!--
  The card is moved to <body> (portal), but this empty placeholder stays where the
  card was rendered. The block that owns the card (the host's keyed block) tracks
  its nodes from first to last; with the moved overlay as its first node, removing
  the block would walk on through <body> and take unrelated nodes with it.
-->
<div class="xo-home" hidden>
  <div
    bind:this={overlay}
    use:portal
    class="xo"
    class:is-pending={pending}
    data-sc={look.colorSet}
    role="dialog"
    aria-modal="true"
    aria-label={creating ? 'New task' : task.title}
    tabindex="-1"
    onkeydown={onOverlayKey}
  >
    <div bind:this={scrim} class="xo-scrim" role="presentation" onclick={requestClose}></div>
    <div class="xo-morph"><div bind:this={surface} class="xo-surface"></div></div>

    <div bind:this={cardEl} class="xo-card" onscroll={checkMore}>
      <button
        bind:this={avBtn}
        type="button"
        class="x-av"
        data-k="band"
        aria-label="Sector: {look.name}. Change sector"
        aria-haspopup="menu"
        aria-expanded={menu === 'sector'}
        onclick={() => (menu = menu === 'sector' ? null : 'sector')}
      >
        <Icon name={look.icon} size={26} />
      </button>
      <div class="x-head" class:has-above={moreAbove} data-chrome>
        <span class="x-meta">
          <b>{look.name} · {board.name}</b>
          <span>{meta}</span>
        </span>
        <IconButton
          bind:el={moreBtn}
          size="sm"
          icon="more_vert"
          ariaLabel="More task actions"
          ariaHaspopup="menu"
          ariaExpanded={menu === 'more' || menu === 'move'}
          onclick={() => (menu = menu === 'more' ? null : 'more')}
        />
        <IconButton bind:el={closeBtn} size="sm" icon="close" ariaLabel="Close" title="Close · Esc" onclick={requestClose} />
      </div>

      {#each tiles as spec (spec.k)}
        {#if spec.kind === 'title'}
          <Title {spec} />
        {:else if spec.kind === 'eta'}
          <Eta {spec} />
        {:else if spec.kind === 'priority'}
          <PriorityTile {spec} />
        {:else if spec.kind === 'checklist'}
          <Checklist {spec} />
        {:else if spec.kind === 'state'}
          <State {spec} />
        {:else if spec.kind === 'link'}
          <Link {spec} />
        {:else if spec.kind === 'alarms'}
          <Alarms {spec} />
        {:else if spec.kind === 'notes'}
          <Notes {spec} />
        {:else if spec.kind === 'created'}
          <!-- Without a Repeat tile, Created says whether the task repeats and takes the strip's repeat chip -->
          <Created {spec} k={hasRepeatTile ? 'created' : 'repeat'} repeatLine={!hasRepeatTile} />
        {:else if spec.kind === 'progress'}
          <Progress {spec} />
        {:else if spec.kind === 'time_tracked'}
          <TimeTracked {spec} />
        {:else if spec.kind === 'repeat'}
          <Repeat {spec} />
        {:else if spec.kind === 'custom'}
          <CustomField {spec} />
        {/if}
      {/each}

      <div class="x-foot" class:has-more={moreBelow} data-chrome>
        {#if addable.length}
          <Button
            variant="text"
            icon="add"
            bind:el={fieldBtn}
            ariaLabel="Add a field to this task"
            onclick={() => (menu = menu === 'field' ? null : 'field')}>Field</Button
          >
        {/if}
        <span class="x-hint"><kbd>Esc</kbd> closes · <kbd>1</kbd>–<kbd>4</kbd> set priority</span>
        {#if creating}
          <Button variant="text" onclick={requestClose}>Cancel</Button>
          <Button variant="filled" icon="check" disabled={saving} onclick={save}>Save</Button>
        {:else}
          <Button variant="danger" icon="delete" bind:el={trashBtn} onclick={trash}>Trash</Button>
          {#if !task.landedAt}
            {#if holding}
              <Button variant="outlined" icon="pause_circle" onclick={() => closeThen(() => edits.op('unhold'))}>Stop holding</Button>
            {:else}
              <Button variant="outlined" icon="pause_circle" onclick={hold}>Hold 1 h</Button>
              <Button variant="outlined" icon={task.pinned ? 'keep-fill' : 'keep'} onclick={pin}>{task.pinned ? 'Unpin' : 'Pin'}</Button>
            {/if}
            <Button variant="filled" icon="check_circle" onclick={land}>Land</Button>
          {/if}
        {/if}
      </div>
    </div>

    <div bind:this={ghosts} class="xo-ghosts"></div>
  </div>
</div>

{#if menu === 'more' && moreBtn}
  <Menu anchor={moreBtn} entries={moreEntries} label="More task actions" {reduced} onclose={() => (menu = menu === 'more' ? null : menu)} />
{:else if menu === 'move' && moreBtn}
  <Menu anchor={moreBtn} entries={moveEntries} label="Move to…" {reduced} onclose={() => (menu = menu === 'move' ? null : menu)} />
{:else if menu === 'sector' && avBtn}
  <Menu anchor={avBtn} entries={sectorEntries} label="Sector" {reduced} onclose={() => (menu = menu === 'sector' ? null : menu)} />
{:else if menu === 'field' && fieldBtn}
  <Menu anchor={fieldBtn} entries={fieldEntries} label="Add a field" {reduced} onclose={() => (menu = menu === 'field' ? null : menu)} />
{/if}
