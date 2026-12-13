<!--
  A new custom field (Settings → Fields): its name, its type, and the settings
  that type needs (a select starts with one option). Create stays off until
  the name is given and the settings pass validateFieldConfig.
-->
<script lang="ts">
  import type { FieldConfig, FieldDef, FieldType } from '@slipstream/shared';
  import { api } from '../lib/api.ts';
  import type { AppState } from '../lib/state.svelte.ts';
  import { errorWords } from '../card/edits.ts';
  import Button from '../ui/Button.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import Select from '../ui/Select.svelte';
  import TextField from '../ui/TextField.svelte';
  import FieldConfigEditor from './FieldConfigEditor.svelte';
  import { configFor, validateFieldConfig } from './fieldConfig.ts';
  import { CUSTOM_TYPES, TYPE_LABELS } from './fieldTypes.ts';
  import { newOptionId, nextPosition } from './save.ts';

  interface Props {
    state: AppState;
    reduced: boolean;
    oncreated: (field: FieldDef) => void;
    onclose: () => void;
  }

  let { state: app, reduced, oncreated, onclose }: Props = $props();

  let label = $state('');
  let type = $state<FieldType>('text');
  let config = $state<FieldConfig>({});
  let busy = $state(false);
  let error = $state<string | null>(null);

  const issues = $derived(validateFieldConfig(type, config));
  const ready = $derived(label.trim() !== '' && !issues.length && !busy);

  function setType(next: FieldType) {
    type = next;
    config = configFor(next, config);
    if ((next === 'select' || next === 'multiselect') && !config.options?.length) {
      config = { options: [{ id: newOptionId(), label: 'Option 1', color: 'blue' }] };
    }
  }

  /** A key from the name, unlike any field's: "Change ref" → change_ref, change_ref_2 … */
  function keyFor(name: string): string {
    const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'field';
    const taken = new Set(app.fields.map((f) => f.key));
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
    return key;
  }

  async function create() {
    if (!ready) return;
    busy = true;
    error = null;
    try {
      const field = await api.fields.create({
        key: keyFor(label.trim()),
        label: label.trim(),
        type,
        config: configFor(type, config),
        enabled: true,
        position: nextPosition(app.fields),
      });
      app.apply({ type: 'upsert', entity: 'field', data: field });
      oncreated(field);
    } catch (e) {
      error = errorWords(e, 'Couldn’t add the field');
    } finally {
      busy = false;
    }
  }
</script>

<Dialog labelledby="fc-title" width={560} {reduced} {onclose}>
  <h2 id="fc-title">New field</h2>
  <div class="fc-body">
    <div class="st-grid">
      <TextField label="Name" value={label} maxlength={40} autofocus onsave={(t) => (label = t)} oninput={(t) => (label = t)} />
      <Select label="Type" value={type} options={CUSTOM_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))} onchange={setType} />
    </div>
    <FieldConfigEditor {type} {config} {issues} {reduced} onchange={(next) => (config = next)} />
    {#if error}<p class="st-hint err" role="alert">{error}</p>{/if}
  </div>
  <div class="fc-actions">
    <Button variant="text" onclick={onclose}>Cancel</Button>
    <Button variant="filled" disabled={!ready} onclick={create}>Create field</Button>
  </div>
</Dialog>

<style>
  h2 {
    margin: 0 0 20px;
    font: 400 calc(24px * var(--text-scale))/calc(32px * var(--text-scale)) var(--font-ui);
  }

  .fc-body {
    display: flex;
    flex-direction: column;
    gap: 20px;
    --tf-bg: var(--card-bg);
    --rl-bg: var(--md-sys-color-surface-low);
  }

  .fc-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 24px;
  }
</style>
