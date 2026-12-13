<!--
  A link shown as host and path (it opens in a new tab), or an input to set it.
  Only http, https and mailto links are accepted, and only those are ever linked.
-->
<script lang="ts">
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import { cleanLink, linkParts } from './format.ts';
  import { refocusOpener } from './opener.ts';

  interface Props {
    value: string | null;
    label: string;
    emptyText: string;
    onsave: (value: string | null) => void;
  }

  let { value, label, emptyText, onsave }: Props = $props();

  let editing = $state(false);
  let text = $state('');
  let error = $state('');
  let input = $state<HTMLInputElement>();

  // Only a value that passes the same check as typed input becomes a link: a stored
  // javascript: or data: value (from the API, a backup or a template) stays text
  const href = $derived(value ? cleanLink(value) : null);
  const parts = $derived(href ? linkParts(href) : null);

  export function edit() {
    text = value ?? '';
    error = '';
    editing = true;
    // The whole address selected, so typing replaces it, with its start (the host) in view rather than its end
    queueMicrotask(() => {
      if (!input) return;
      input.focus();
      input.setSelectionRange(0, input.value.length, 'backward');
      input.scrollLeft = 0;
    });
  }

  /** Save what was typed; by Enter (`refocus`), focus then goes back to the tile's opener. */
  function commit(refocus = false): boolean {
    const raw = text.trim();
    const link = raw ? cleanLink(raw) : null;
    if (raw && !link) {
      error = 'Use an http://, https:// or mailto: link';
      return false;
    }
    if (refocus) refocusOpener(input);
    editing = false;
    if (link !== value) onsave(link);
    return true;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      refocusOpener(input);
      editing = false;
      error = '';
    }
  }
</script>

{#if editing}
  <input
    bind:this={input}
    bind:value={text}
    class="x-input link-input"
    type="text"
    inputmode="url"
    autocomplete="url"
    autocapitalize="off"
    spellcheck="false"
    placeholder="https://…"
    aria-label={label}
    aria-invalid={!!error}
    {onkeydown}
    onblur={() => commit()}
  />
  {#if error}<div class="x-error" role="alert">{error}</div>{/if}
{:else if href && parts}
  <a class="x-link" {href} target="_blank" rel="noopener noreferrer" title="Opens {parts.host} in a new tab">
    <span><b>{parts.host}</b>{#if parts.rest}<small>{parts.rest}</small>{/if}</span>
    <Icon name="open_in_new" size={20} />
  </a>
{:else if value}
  <div class="bad">{value}</div>
  <div class="x-empty">Not an http, https or mailto link, so it doesn’t open.</div>
{:else}
  <div class="x-empty">{emptyText}</div>
  <Button variant="text" small icon="add" opener onclick={edit}>Add link</Button>
{/if}

<style>
  .bad {
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    overflow-wrap: anywhere;
  }

  .link-input {
    font: 500 calc(14px * var(--text-scale))/calc(24px * var(--text-scale)) var(--font-ui);
  }
</style>
