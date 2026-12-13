<!--
  One field's value in a template's defaults, with the editor its type needs.
  A URL value follows the link rule (http, https or mailto): anything else
  stays in the field, refused, and clearing it gives null. Controlled: changes
  go to `onchange`; `onremove` takes the field out of the template.
-->
<script lang="ts">
  import type { FieldDef } from '@slipstream/shared';
  import { cleanLink } from '../card/format.ts';
  import DurationInput from '../ui/DurationInput.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Select from '../ui/Select.svelte';
  import Switch from '../ui/Switch.svelte';
  import TextField from '../ui/TextField.svelte';

  interface Props {
    field: FieldDef;
    value: unknown;
    onchange: (value: unknown) => void;
    onremove: () => void;
  }

  let { field, value, onchange, onremove }: Props = $props();

  const options = $derived(field.config.options ?? []);

  const asText = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  const picked = $derived(Array.isArray(value) ? (value as string[]) : []);

  function saveText(text: string) {
    if (field.type === 'number') {
      const raw = text.trim();
      if (raw === '') return onchange(null);
      let n = Number(raw);
      if (!Number.isFinite(n)) return;
      if (field.config.min !== undefined) n = Math.max(field.config.min, n);
      if (field.config.max !== undefined) n = Math.min(field.config.max, n);
      return onchange(n);
    }
    if (field.type === 'url') return onchange(text.trim() ? cleanLink(text) : null);
    onchange(field.type === 'longtext' ? text.replace(/\s+$/, '') : text.trim());
  }

  /** A link that isn't http, https or mailto stays in the field, refused, until it's fixed. */
  function check(text: string): string | null {
    if (field.type === 'url' && text.trim() && !cleanLink(text)) return 'Use an http://, https:// or mailto: link';
    if (field.type === 'number' && text.trim() && !Number.isFinite(Number(text.trim()))) return 'Enter a number';
    return null;
  }

  function toggle(id: string) {
    onchange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  }
</script>

<div class="tv">
  {#if field.type === 'text' || field.type === 'longtext' || field.type === 'number' || field.type === 'url'}
    <TextField
      label={field.label}
      type={field.type === 'number' ? 'number' : field.type === 'url' ? 'url' : 'text'}
      step={field.type === 'number' ? (field.config.step ?? 'any') : undefined}
      inputmode={field.type === 'number' ? 'decimal' : field.type === 'url' ? 'url' : undefined}
      value={asText(value)}
      placeholder={field.config.placeholder}
      supporting={field.type === 'number' && field.config.unit ? field.config.unit : undefined}
      {check}
      onsave={saveText}
    />
  {:else if field.type === 'select'}
    <Select
      label={field.label}
      value={typeof value === 'string' ? value : ''}
      options={[{ value: '', label: 'No value' }, ...options.map((o) => ({ value: o.id, label: o.label }))]}
      onchange={(v) => onchange(v || null)}
    />
  {:else if field.type === 'multiselect'}
    <div class="tv-group" role="group" aria-label={field.label}>
      <span class="st-cap">{field.label}</span>
      <div class="tv-chips">
        {#each options as o (o.id)}
          <button type="button" class="tv-chip sl" data-sc={o.color} aria-pressed={picked.includes(o.id)} onclick={() => toggle(o.id)}>
            <span class="tv-dot" aria-hidden="true"></span>{o.label}
          </button>
        {/each}
      </div>
    </div>
  {:else if field.type === 'checkbox'}
    <div class="tv-switch">
      <span class="st-title" id="tv-l-{field.id}">{field.label}</span>
      <Switch checked={value === true} labelledby="tv-l-{field.id}" onchange={(on) => onchange(on)} />
    </div>
  {:else if field.type === 'rating'}
    {@const max = field.config.ratingMax ?? 5}
    <Select
      label={field.label}
      value={typeof value === 'number' ? String(value) : '1'}
      options={Array.from({ length: max }, (_, i) => ({ value: String(i + 1), label: `${i + 1} of ${max}` }))}
      onchange={(v) => onchange(Number(v))}
    />
  {:else if field.type === 'duration'}
    <div class="tv-group">
      <span class="st-cap">{field.label}</span>
      <DurationInput label={field.label} value={typeof value === 'number' ? value : null} onchange={(ms) => onchange(ms)} />
    </div>
  {/if}
  <IconButton size="sm" icon="close" ariaLabel="Take {field.label} off the template" onclick={onremove} />
</div>

<style>
  .tv {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 40px;
    align-items: start;
    gap: 8px;
  }

  .tv > :global(:last-child) {
    margin-top: 8px;
  }

  .tv-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .tv-switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 56px;
    padding: 0 4px 0 16px;
    border: 1px solid var(--md-sys-color-outline-strong);
    border-radius: var(--shape-xs);
  }

  .tv-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .tv-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 12px 0 10px;
    border: 1px solid var(--md-sys-color-outline-strong);
    border-radius: var(--shape-sm);
    background: transparent;
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
    cursor: pointer;
  }

  .tv-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--sc);
  }

  .tv-chip[aria-pressed='true'] {
    border-color: transparent;
    background: var(--sc-c);
    color: var(--sc-ink);
  }
</style>
