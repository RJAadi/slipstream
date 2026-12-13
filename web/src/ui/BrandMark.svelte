<!--
  The Slipstream mark, from `brand.ts`: a rounded square in primary with two
  pill bars in on-primary. Decorative: the app name sits beside it.
-->
<script lang="ts">
  import { MARK } from './brand.ts';

  let { size = 36, class: cls = '' }: { size?: number; class?: string } = $props();
</script>

<svg class="brand-mark-svg {cls}" width={size} height={size} viewBox="0 0 {MARK.size} {MARK.size}" aria-hidden="true">
  <rect width={MARK.size} height={MARK.size} rx={MARK.radius} fill="var(--md-sys-color-primary)" />
  {#each MARK.bars as bar}
    <rect x={bar.x} y={bar.y} width={bar.w} height={bar.h} rx={bar.r} fill="var(--md-sys-color-on-primary)" opacity={bar.opacity} />
  {/each}
</svg>

<style>
  .brand-mark-svg {
    display: block;
    flex: none;
  }
</style>
