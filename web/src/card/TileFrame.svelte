<!--
  One tile of the task card: its grid span, the `data-k` key the explode
  matches against the strip, a label row and the content.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    spec: { k: string; cols: number; rows: number };
    /** Class suffix for tile-specific styling (t-<area>). */
    area: string;
    label: Snippet;
    /** Right-aligned part of the label row. */
    aside?: Snippet;
    children: Snippet;
    /** Attention level painted on the tile (the ETA tile takes the time-state fill). */
    level?: number | null;
    /** Priority painted on the tile (Urgent fills it). */
    priority?: number | null;
    labelId?: string;
  }

  let { spec, area, label, aside, children, level = null, priority = null, labelId }: Props = $props();
</script>

<section
  class="tile t-{area}"
  data-k={spec.k}
  data-level={level || null}
  data-p={priority}
  style:grid-column="span {spec.cols}"
  style:grid-row="span {spec.rows}"
  aria-labelledby={labelId}
>
  <div class="tile-in">
    <div class="tile-label" id={labelId}>
      {@render label()}
      {#if aside}<span class="tl-r">{@render aside()}</span>{/if}
    </div>
    {@render children()}
  </div>
</section>
