<!--
  M3 button: pill-shaped, 40 px, its corners morph to 12 px on press.
  Variants: filled, tonal, outlined, text, and danger (a text button in over-text).
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    variant?: 'filled' | 'tonal' | 'outlined' | 'text' | 'danger';
    icon?: string;
    /** Compact height for buttons inside tiles and rows. */
    small?: boolean;
    disabled?: boolean;
    type?: 'button' | 'submit';
    ariaLabel?: string;
    onclick?: (e: MouseEvent) => void;
    el?: HTMLButtonElement;
    /** The control a dialog focuses when it opens. */
    autofocus?: boolean;
    children: Snippet;
  }

  let {
    variant = 'text',
    icon,
    small = false,
    disabled = false,
    type = 'button',
    ariaLabel,
    onclick,
    el = $bindable(),
    autofocus = false,
    children,
  }: Props = $props();
</script>

<button
  bind:this={el}
  {type}
  class="btn sl btn-{variant}"
  class:small
  class:has-icon={!!icon}
  {disabled}
  aria-label={ariaLabel}
  data-autofocus={autofocus || undefined}
  {onclick}
>
  {#if icon}<Icon name={icon} size={18} />{/if}
  {@render children()}
</button>

<style>
  .btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 40px;
    padding: 0 20px;
    border: 0;
    border-radius: var(--shape-full);
    background-color: transparent;
    font: 500 14px/20px var(--font-ui);
    white-space: nowrap;
    transition: border-radius var(--dur-short4) var(--ease-standard);
  }

  .btn:active {
    border-radius: var(--shape-md);
  }

  .btn.has-icon {
    padding-left: 16px;
  }

  .btn:disabled {
    opacity: 0.38;
    cursor: default;
    --sl: 0%;
  }

  .btn-filled {
    background-color: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
    --sl-c: var(--md-sys-color-on-primary);
  }

  .btn-tonal {
    background-color: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
    --sl-c: var(--md-sys-color-on-secondary-container);
  }

  .btn-outlined {
    border: 1px solid var(--md-sys-color-outline);
    color: var(--md-sys-color-on-surface-variant);
    --sl-c: var(--md-sys-color-on-surface);
  }

  .btn-text,
  .btn-danger {
    padding: 0 12px;
    color: var(--md-sys-color-primary);
    --sl-c: var(--md-sys-color-primary);
  }

  .btn-text.has-icon,
  .btn-danger.has-icon {
    padding-left: 12px;
  }

  .btn-danger {
    color: var(--over-text);
    --sl-c: var(--over-text);
  }

  .btn.small {
    height: 32px;
    padding: 0 14px;
  }

  .btn-text.small,
  .btn-danger.small {
    padding: 0 10px;
  }
</style>
