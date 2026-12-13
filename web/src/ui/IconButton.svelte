<script lang="ts">
  import Icon from './Icon.svelte';

  interface Props {
    icon: string;
    ariaLabel: string;
    onclick?: () => void;
  }

  let { icon, ariaLabel, onclick }: Props = $props();
</script>

<button class="icon-btn" aria-label={ariaLabel} onclick={onclick}>
  <Icon name={icon} />
</button>

<style>
  .icon-btn {
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--md-sys-color-on-surface-variant);
    position: relative;
    border-radius: 50%;
    flex: none;
  }

  .icon-btn::before {
    content: '';
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    background: var(--md-sys-color-on-surface);
    opacity: 0;
    transition: opacity var(--dur-short4) linear;
  }

  .icon-btn:hover::before {
    opacity: 0.08;
  }

  .icon-btn:active::before,
  .icon-btn:focus-visible::before {
    opacity: 0.1;
  }
</style>
