<!--
  The task context menu. It opens on a strip with a right-click, a long-press
  on touch or pen (Settings → Behaviour → long-press time; moving more than
  8 px cancels it), or the Menu key or Shift+F10 on a focused strip. It opens
  at the pointer (from the keyboard: just inside the strip) and flips at the
  window edges. "Pick time…" opens a small time picker under the strip. On
  touch, moving on after the long-press closes the menu again and drags the
  strip (dnd/drag.ts).
-->
<script lang="ts" module>
  import type { Id } from '@slipstream/shared';

  export interface TaskMenuRequest {
    taskId: Id;
    strip: HTMLElement;
    /** The pointer; null opens it just inside the strip. */
    at: { x: number; y: number } | null;
    viaKeyboard: boolean;
  }

  class TaskMenus {
    current = $state<TaskMenuRequest | null>(null);
    /** When the menu last opened by touch or keys, whose own contextmenu event follows it. */
    openedAt = -Infinity;

    open(request: TaskMenuRequest): void {
      if (request.viaKeyboard) this.openedAt = performance.now();
      this.current = request;
    }

    close(): void {
      this.current = null;
    }
  }

  export const taskMenus = new TaskMenus();
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { taskActions } from '../lib/actions.ts';
  import { keepFocus } from '../lib/keyboard.ts';
  import { reducedMotion } from '../motion/tokens.ts';
  import { clockOpts } from '../board/when.ts';
  import Button from '../ui/Button.svelte';
  import DateTimePicker from '../ui/DateTimePicker.svelte';
  import Menu, { type MenuEntry } from '../ui/Menu.svelte';
  import Popover from '../ui/Popover.svelte';
  import { drag } from '../dnd/session.svelte.ts';
  import { LongPress } from './longPress.ts';
  import { taskMenu } from './taskMenu.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
  }

  let { state: app, time }: Props = $props();

  const actions = $derived(taskActions(app, { now: () => time.now }));

  const osReduced = new MediaQuery('prefers-reduced-motion: reduce');
  const reduced = $derived(reducedMotion(app.settings.display.motion, osReduced.current));
  const clock = $derived(clockOpts(app.settings));

  const request = $derived(taskMenus.current);
  const task = $derived(request ? app.tasksById.get(request.taskId) : undefined);
  const hitOf = (strip: HTMLElement) => strip.querySelector<HTMLElement>('.t-hit');

  // The task went away (trashed or archived elsewhere) while its menu was open
  $effect(() => {
    if (request && (!task || task.trashedAt || task.archivedAt)) taskMenus.close();
  });

  const entries = $derived.by((): MenuEntry[] => {
    if (!request || !task) return [];
    const req = request;
    // After a choice the strip may move (landed, re-sorted, another board): focus goes with it
    const follow = (run: () => unknown) => () => {
      run();
      keepFocus(req.taskId);
    };
    const wrap = (list: MenuEntry[]): MenuEntry[] =>
      list.map((e) =>
        e.kind !== 'item'
          ? e
          : { ...e, ...(e.onselect && { onselect: follow(e.onselect) }), ...(e.submenu && { submenu: wrap(e.submenu) }) }
      );
    return wrap(taskMenu(task, app, { now: time.now, actions, pickTime: () => pick(req) }));
  });

  function pointAt(strip: HTMLElement): { x: number; y: number } {
    const r = strip.getBoundingClientRect();
    return { x: r.left + 40, y: r.bottom - 6 };
  }

  // ---- Pick time… ----

  let picking = $state<{ taskId: Id; anchor: HTMLElement } | null>(null);
  let pickedAt = $state<number | null>(null);

  function pick(req: TaskMenuRequest) {
    const anchor = hitOf(req.strip);
    if (!anchor?.isConnected) return;
    pickedAt = null;
    picking = { taskId: req.taskId, anchor };
  }

  function holdPicked() {
    const p = picking;
    if (!p || pickedAt === null || pickedAt <= time.now) return;
    picking = null;
    void actions.hold(p.taskId, pickedAt);
    keepFocus(p.taskId);
  }

  // ---- Opening: right-click, long-press, and the click a long-press leaves behind ----

  onMount(() => {
    /** The click the lift after a long-press leaves on its strip, which must not also open the card. */
    let swallow: { strip: HTMLElement; until: number } | null = null;

    const stripAt = (target: EventTarget | null): HTMLElement | null => {
      const el = target instanceof Element ? target : null;
      // Inside an open card, and on a link chip (copy the address…), the browser's own menu stays
      if (!el || el.closest('.xo, .fc-link')) return null;
      return el.closest<HTMLElement>('.task[data-id]');
    };

    const onContextMenu = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      // Never the browser's menu over this one
      if (target?.closest('.menu')) {
        e.preventDefault();
        return;
      }
      const strip = stripAt(e.target);
      if (!strip) return;
      e.preventDefault();
      // The menu just opened from a long-press or the Menu key, which also send this event
      if (performance.now() - taskMenus.openedAt < 700) return;
      taskMenus.open({ taskId: strip.dataset.id!, strip, at: { x: e.clientX, y: e.clientY }, viaKeyboard: false });
    };

    const press = new LongPress({
      delay: () => app.settings.behaviour.longPressMs,
      onpress: (strip, x, y) => {
        // A pen that already moved into a drag: the drag goes on, no menu
        if (drag.active) return;
        taskMenus.openedAt = performance.now();
        swallow = { strip, until: taskMenus.openedAt + 800 };
        taskMenus.open({ taskId: strip.dataset.id!, strip, at: { x, y }, viaKeyboard: false });
        navigator.vibrate?.(10);
      },
    });
    const onPointerDown = (e: PointerEvent) => {
      // A new press (a tap on the menu, say): the clicks that follow are its own
      swallow = null;
      const strip = stripAt(e.target);
      if (strip) press.down(e, strip);
    };
    const onPointerMove = (e: PointerEvent) => press.move(e);
    const onPointerEnd = () => press.cancel();
    const onClick = (e: MouseEvent) => {
      const s = swallow;
      if (!s) return;
      swallow = null;
      // Only that one click, and only on the strip that was long-pressed
      if (performance.now() < s.until && e.target instanceof Node && s.strip.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerup', onPointerEnd);
    document.addEventListener('pointercancel', onPointerEnd);
    document.addEventListener('click', onClick, true);
    return () => {
      press.cancel();
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerEnd);
      document.removeEventListener('pointercancel', onPointerEnd);
      document.removeEventListener('click', onClick, true);
    };
  });
</script>

<!-- One menu per request: a new one (another strip, another point) opens afresh; a closed one goes without being read again -->
{#each request && task ? [request] : [] as req (req)}
  <Menu
    at={req.at ?? pointAt(req.strip)}
    {entries}
    label="Task actions"
    {reduced}
    focusFirst={req.viaKeyboard}
    returnFocus={hitOf(req.strip)}
    onclose={() => taskMenus.close()}
  />
{/each}

{#each picking ? [picking] : [] as p (p)}
  <Popover anchor={p.anchor} label="Hold until" width={340} onclose={() => (picking = null)}>
    <div class="pop-title">Hold until</div>
    <DateTimePicker
      value={pickedAt}
      tz={clock.tz}
      hour12={clock.hour12}
      now={time.now}
      quick
      label="Hold until"
      onchange={(v) => (pickedAt = v)}
    />
    {#if pickedAt !== null && pickedAt <= time.now}
      <div class="pop-note">Pick a time in the future</div>
    {/if}
    <div class="pop-actions">
      <Button variant="text" small onclick={() => (picking = null)}>Cancel</Button>
      <Button variant="filled" small disabled={pickedAt === null || pickedAt <= time.now} onclick={holdPicked}>Hold</Button>
    </div>
  </Popover>
{/each}
