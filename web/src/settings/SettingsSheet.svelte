<!--
  Settings: a full-height M3 modal side sheet from the right (about 960 px)
  with a navigation rail of sections, open while the route is
  `#/settings/<section>`. The board stays live behind it (its events keep
  coming). Escape, the close button or a press on the scrim closes it, and
  focus goes back to the Settings button; Tab stays inside. Edits save as
  they are made, so there is no Save.
-->
<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { AppState } from '../lib/state.svelte.ts';
  import type { TimeStore } from '../lib/time.svelte.ts';
  import { router } from '../lib/router.svelte.ts';
  import { cubicBezier, decelerateEase } from '../motion/tokens.ts';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import { trapTab } from '../ui/focus.ts';
  import { SECTIONS, sectionFor } from './sections.ts';
  import Boards from './sections/Boards.svelte';
  import Sectors from './sections/Sectors.svelte';
  import Fields from './sections/Fields.svelte';
  import Templates from './sections/Templates.svelte';
  import Notifications from './sections/Notifications.svelte';
  import Appearance from './sections/Appearance.svelte';
  import Behaviour from './sections/Behaviour.svelte';
  import Cleanup from './sections/Cleanup.svelte';
  import Backup from './sections/Backup.svelte';
  import Security from './sections/Security.svelte';
  import ArchiveTrash from './sections/ArchiveTrash.svelte';
  import About from './sections/About.svelte';
  import './settings.css';

  interface Props {
    state: AppState;
    time: TimeStore;
    reduced: boolean;
    /** The Settings button, which focus goes back to. */
    returnFocus: HTMLElement | null;
  }

  let { state: app, time, reduced, returnFocus }: Props = $props();

  const CONTROLS =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const open = $derived(router.route.name === 'settings');
  const section = $derived(sectionFor(router.route.name === 'settings' ? router.route.section : ''));

  let sheet = $state<HTMLDivElement>();
  let body = $state<HTMLElement>();

  const accelerate = cubicBezier(0.3, 0, 0.8, 0.15);

  function slideIn(_node: Element) {
    return reduced
      ? { duration: 150, css: (t: number) => `opacity: ${t}` }
      : { duration: 450, easing: decelerateEase, css: (_t: number, u: number) => `transform: translateX(${u * 100}%)` };
  }

  function slideOut(_node: Element) {
    return reduced
      ? { duration: 150, css: (t: number) => `opacity: ${t}` }
      : { duration: 200, easing: accelerate, css: (_t: number, u: number) => `transform: translateX(${u * 100}%)` };
  }

  function fade(_node: Element, { duration }: { duration: number }) {
    return { duration: reduced ? 150 : duration, css: (t: number) => `opacity: ${t}` };
  }

  function close() {
    // A field being typed in saves as it loses focus
    const active = document.activeElement;
    if (active instanceof HTMLElement && sheet?.contains(active)) active.blur();
    router.navigate({ name: 'board' });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      trapTab(e, sheet!, CONTROLS, (el) => !!el.offsetParent);
    }
  }

  /** A modal layer above the sheet (a confirm, Delete board, New field): the focus is that layer's business. */
  const layerAbove = () => !!document.querySelector('.dialog');

  /**
   * While the sheet is open and nothing above it, focus that falls to <body>
   * comes back to the sheet: the button it was on went disabled while its
   * action ran (Back up now, a restore) or went away. The keys and a screen
   * reader stay in the modal, and the board's shortcuts don't act behind it.
   */
  function onFocusOut(e: FocusEvent) {
    if (!open || e.relatedTarget) return;
    queueMicrotask(() => {
      const active = document.activeElement;
      if (open && sheet?.isConnected && (!active || active === document.body) && !layerAbove()) sheet.focus({ preventScroll: true });
    });
  }

  /**
   * Some engines drop the focus to <body> without a focusout when the focused
   * control is removed. The next key then comes to the sheet, before the
   * board's shortcuts can see it, and the sheet handles it (Escape, Tab).
   */
  function onKeyCapture(e: KeyboardEvent) {
    if (!open || !sheet?.isConnected || layerAbove()) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    e.stopPropagation();
    sheet.focus({ preventScroll: true });
    onkeydown(e);
  }

  // Opening puts focus on the current section in the rail; closing (any way: Escape, the route, Back) sends it to the Settings button
  let wasOpen = false;
  $effect(() => {
    const now = open;
    untrack(() => {
      if (now && !wasOpen) {
        void tick().then(() => sheet?.querySelector<HTMLElement>('.st-nav[aria-current="page"]')?.focus({ preventScroll: true }));
      } else if (!now && wasOpen) {
        const active = document.activeElement;
        const lost = !active || active === document.body || !!sheet?.contains(active);
        if (lost && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      }
      wasOpen = now;
    });
  });

  // A new section starts at its top. Chosen from the rail (a click, or Enter on a link), the focus ring
  // follows to the section now current, rather than staying on the one that was
  $effect(() => {
    void section.id;
    if (body) body.scrollTop = 0;
    untrack(() => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !active.matches('.st-nav') || !sheet?.contains(active)) return;
      void tick().then(() => {
        if (document.activeElement === active) sheet?.querySelector<HTMLElement>('.st-nav[aria-current="page"]')?.focus({ preventScroll: true });
      });
    });
  });
</script>

<svelte:document onfocusout={onFocusOut} onkeydowncapture={onKeyCapture} />

{#if open}
  <div class="st-layer">
    <div class="st-scrim" role="presentation" onclick={close} transition:fade={{ duration: 300 }}></div>
    <div
      bind:this={sheet}
      class="st-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="st-title"
      tabindex="-1"
      in:slideIn
      out:slideOut
      {onkeydown}
    >
      <header class="st-top">
        <h1 id="st-title">Settings</h1>
        <IconButton icon="close" ariaLabel="Close settings" onclick={close} />
      </header>

      <nav class="st-rail" aria-label="Settings sections">
        <ul>
          {#each SECTIONS as s (s.id)}
            <li>
              <a class="st-nav sl" href="#/settings/{s.id}" aria-current={s.id === section.id ? 'page' : undefined}>
                <Icon name={s.icon} size={24} />
                <span>{s.label}</span>
              </a>
            </li>
          {/each}
        </ul>
      </nav>

      <main class="st-body" bind:this={body} aria-label={section.label}>
        {#if section.id === 'boards'}
          <Boards state={app} {time} {reduced} />
        {:else if section.id === 'sectors'}
          <Sectors state={app} {reduced} />
        {:else if section.id === 'fields'}
          <Fields state={app} {reduced} />
        {:else if section.id === 'templates'}
          <Templates state={app} {reduced} />
        {:else if section.id === 'notifications'}
          <Notifications state={app} />
        {:else if section.id === 'appearance'}
          <Appearance state={app} />
        {:else if section.id === 'behaviour'}
          <Behaviour state={app} />
        {:else if section.id === 'cleanup'}
          <Cleanup state={app} />
        {:else if section.id === 'backup'}
          <Backup state={app} />
        {:else if section.id === 'security'}
          <Security state={app} />
        {:else if section.id === 'archive'}
          <ArchiveTrash state={app} {time} />
        {:else if section.id === 'about'}
          <About state={app} />
        {/if}
      </main>
    </div>
  </div>
{/if}

<style>
  /* While the sheet is open, the snackbar centres on it and sits at its foot */
  :global(:root:has(.st-layer)) {
    --st-w: min(960px, 100vw);
    --snack-left: calc(100vw - var(--st-w) / 2);
    --snack-room: var(--st-w);
    --snack-bottom: 24px;
  }

  .st-layer {
    position: fixed;
    inset: 0;
    z-index: 64;
    pointer-events: none;
  }

  .st-scrim {
    position: absolute;
    inset: 0;
    background: var(--md-sys-color-scrim);
    pointer-events: auto;
  }

  .st-sheet {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    display: grid;
    grid-template-columns: 232px minmax(0, 1fr);
    grid-template-rows: 72px minmax(0, 1fr);
    width: var(--st-w);
    border-radius: var(--shape-xl) 0 0 var(--shape-xl);
    background: var(--card-bg);
    color: var(--md-sys-color-on-surface);
    box-shadow: var(--elev-5);
    outline: 0;
    pointer-events: auto;
  }

  .st-top {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 16px 0 28px;
  }

  h1 {
    margin: 0;
    font: 500 calc(22px * var(--text-scale))/calc(28px * var(--text-scale)) var(--font-ui);
  }

  .st-rail {
    overflow-y: auto;
    padding: 0 12px 20px;
  }

  .st-rail ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .st-nav {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 48px;
    padding: 0 16px;
    border-radius: var(--shape-full);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
    text-decoration: none;
    white-space: nowrap;
  }

  .st-nav[aria-current='page'] {
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
    --sl-c: var(--md-sys-color-on-secondary-container);
  }

  .st-nav:focus-visible {
    outline-offset: -2px;
  }

  .st-body {
    overflow-y: auto;
    padding: 4px 32px 48px 20px;
    scrollbar-gutter: stable;
  }
</style>
