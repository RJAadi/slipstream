<script lang="ts">
  interface Props {
    message: string;
  }

  let { message }: Props = $props();
</script>

<div class="snackbar">
  <span class="snackbar-text">{message}</span>
</div>

<style>
  .snackbar {
    position: fixed;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    min-height: 48px;
    padding: 14px 16px;
    border-radius: var(--shape-md);
    background: var(--md-sys-color-inverse-surface);
    color: var(--md-sys-color-inverse-on-surface);
    box-shadow: var(--elev-3);
    z-index: 100;
    animation: snackbar-in var(--dur-medium2) var(--ease-emphasized-decel);
  }

  .snackbar-text {
    font: 400 14px/20px var(--font-ui);
  }

  @keyframes snackbar-in {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(10px);
    }
  }
</style>
