<!--
  A single select field's value on the card. Up to SELECT_INLINE_MAX options
  show as inline radio chips. A longer list, or a select in the State tile
  (`compact`), shows only its chosen chip with a down arrow; the chip opens a
  picker with every option, and a pick saves, closes it and returns focus to
  the chip.
-->
<script lang="ts">
  import type { FieldDef } from '@slipstream/shared';
  import { tick } from 'svelte';
  import { FLUENT_DOT_DARK, FLUENT_PRIMARY } from '../theme/fluent.ts';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import Popover from '../ui/Popover.svelte';
  import { useCard } from './context.ts';
  import { collapsesSelect } from './tiles.ts';

  interface Props {
    field: FieldDef;
    /** Always the chip and picker, whatever the number of options (the State tile). */
    compact?: boolean;
    /** What the chip says while nothing is chosen. */
    emptyText?: string;
  }

  let { field, compact = false, emptyText = 'Not set' }: Props = $props();
  const card = useCard();

  type SelectOption = NonNullable<FieldDef['config']['options']>[number];
  const options = $derived<SelectOption[]>(field.config?.options ?? []);
  const value = $derived(card.task.values[field.id]);
  const chosen = $derived(options.find((o) => o.id === value) ?? null);
  const collapsed = $derived(compact || collapsesSelect(field));

  let anchor = $state<HTMLButtonElement>();
  let open = $state(false);

  function save(id: string | null) {
    const values = { ...card.task.values };
    if (id === null) delete values[field.id];
    else values[field.id] = id;
    void card.edit.patch({ values });
  }

  /** Inline chips: a second press on the chosen one clears it. */
  function pickInline(id: string) {
    save(value === id ? null : id);
  }

  async function pickFromList(id: string | null) {
    if (id !== value) save(id);
    open = false;
    await tick();
    anchor?.focus({ preventScroll: true });
  }
</script>

{#snippet chip(o: SelectOption, onpick: (id: string) => void)}
  <button
    type="button"
    class="x-opt sl"
    class:no-dot={o.id !== value}
    role="radio"
    aria-checked={o.id === value}
    style:--dot-l={FLUENT_PRIMARY[o.color]}
    style:--dot-d={FLUENT_DOT_DARK[o.color] ?? FLUENT_PRIMARY[o.color]}
    onclick={() => onpick(o.id)}>{o.label}</button
  >
{/snippet}

{#if !options.length}
  <div class="x-empty">This field has no options yet.</div>
{:else if collapsed}
  <button
    bind:this={anchor}
    type="button"
    class="x-opt sel-chip sl"
    class:on={!!chosen}
    class:no-dot={!chosen}
    aria-haspopup="dialog"
    aria-expanded={open}
    aria-label="{field.label}: {chosen?.label ?? 'none'}. Change"
    title={field.label}
    style:--dot-l={chosen ? FLUENT_PRIMARY[chosen.color] : null}
    style:--dot-d={chosen ? (FLUENT_DOT_DARK[chosen.color] ?? FLUENT_PRIMARY[chosen.color]) : null}
    onclick={() => (open = !open)}
  >
    <span class="sel-label">{chosen?.label ?? emptyText}</span>
    <Icon name="keyboard_arrow_down" size={18} />
  </button>
{:else}
  <div class="x-opts" role="radiogroup" aria-label={field.label}>
    {#each options as o (o.id)}
      {@render chip(o, pickInline)}
    {/each}
  </div>
{/if}

{#if open && anchor}
  <Popover {anchor} label={field.label} width={300} onclose={() => (open = false)}>
    <div class="pop-title">{field.label}</div>
    <div class="x-opts" role="radiogroup" aria-label={field.label}>
      {#each options as o (o.id)}
        {@render chip(o, pickFromList)}
      {/each}
    </div>
    <div class="pop-actions">
      <span class="spacer">
        <Button variant="text" small disabled={!chosen} onclick={() => pickFromList(null)}>Clear</Button>
      </span>
      <Button variant="text" small onclick={() => pickFromList(value as string | null)}>Close</Button>
    </div>
  </Popover>
{/if}

<style>
  .sel-chip {
    align-self: flex-start;
    max-width: 100%;
    padding-right: 6px;
    cursor: pointer;
  }

  .sel-label {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sel-chip :global(.i) {
    margin-left: -2px;
    color: var(--sc-ink);
  }
</style>
