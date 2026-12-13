<!--
  Settings → Fields: the field library in order. Every field can be turned
  off (it leaves cards and strips) and renamed; built-in fields can't be
  deleted. Custom fields are created by type and edited with their type's
  settings, which are checked (validateFieldConfig) before they are saved;
  delete first says how many tasks hold a value.
-->
<script lang="ts">
  import type { FieldConfig, FieldDef, FieldType, Id } from '@slipstream/shared';
  import { api, ApiError } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { errorWords } from '../../card/edits.ts';
  import { confirms } from '../../ui/confirm.svelte.ts';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import Select from '../../ui/Select.svelte';
  import Switch from '../../ui/Switch.svelte';
  import TextField from '../../ui/TextField.svelte';
  import FieldConfigEditor from '../FieldConfigEditor.svelte';
  import FieldCreate from '../FieldCreate.svelte';
  import ReorderList from '../ReorderList.svelte';
  import { configFor, validateFieldConfig } from '../fieldConfig.ts';
  import { CUSTOM_TYPES, TYPE_ICONS, TYPE_LABELS } from '../fieldTypes.ts';
  import { count, newOptionId, saveRow } from '../save.ts';

  interface Props {
    state: AppState;
    reduced: boolean;
  }

  let { state: app, reduced }: Props = $props();

  const fields = $derived([...app.fields].sort((a, b) => a.position - b.position));
  let open = $state<Id | null>(null);
  let creating = $state(false);
  let labelError = $state<Record<Id, string>>({});
  /** Settings being edited that don't pass their checks yet, so aren't saved. */
  let drafts = $state<Record<Id, FieldConfig>>({});

  const save = (field: FieldDef, patch: Partial<FieldDef>, words?: (e: unknown) => string) => saveRow(app, 'field', field.id, patch, words);
  const configOf = (field: FieldDef) => drafts[field.id] ?? field.config;

  /** "Select", or "Built-in" (with its kind once it's renamed), and "Off" when it's off. */
  function subtitle(field: FieldDef): string {
    const kind = TYPE_LABELS[field.type];
    const parts = field.builtin ? ['Built-in', ...(kind !== field.label ? [kind] : [])] : [kind];
    if (!field.enabled) parts.push('Off');
    return parts.join(' · ');
  }

  function relabel(field: FieldDef, text: string) {
    const label = text.trim();
    if (!label) {
      labelError[field.id] = 'A field needs a name';
      return;
    }
    delete labelError[field.id];
    if (label !== field.label) void save(field, { label });
  }

  function changeConfig(field: FieldDef, next: FieldConfig) {
    if (validateFieldConfig(field.type, next).length) {
      drafts[field.id] = next;
      return;
    }
    delete drafts[field.id];
    void save(field, { config: configFor(field.type, next) });
  }

  /** The server keeps a field from becoming URL while a task or template holds a value that isn't a link. */
  function typeRefusal(error: unknown, type: FieldType): string {
    if (type === 'url' && error instanceof ApiError && error.code === 'invalid' && error.issues.some((i) => i.path[0] === 'type')) {
      return 'It can’t become a URL field: some tasks or templates hold values in it that aren’t http, https or mailto links';
    }
    return errorWords(error);
  }

  function changeType(field: FieldDef, type: FieldType) {
    if (type === field.type) return;
    let config = configFor(type, configOf(field));
    if ((type === 'select' || type === 'multiselect') && !config.options?.length) {
      config = { options: [{ id: newOptionId(), label: 'Option 1', color: 'blue' }] };
    }
    delete drafts[field.id];
    void save(field, { type, config }, (e) => typeRefusal(e, type));
  }

  async function remove(field: FieldDef) {
    if (field.builtin) {
      // The server refuses (builtin_field); its words say what to do instead
      try {
        await api.fields.delete(field.id);
      } catch (error) {
        app.toast(errorWords(error, 'Couldn’t delete the field'));
      }
      return;
    }
    let uses: number;
    try {
      uses = (await api.tasks.list({ scope: 'all' })).filter((t) => t.values[field.id] !== undefined).length;
    } catch {
      app.toast('Couldn’t count the tasks that use it');
      return;
    }
    const boards = app.boards.filter((b) => b.cardFields.includes(field.id) || b.faceFields.includes(field.id)).length;
    const held = uses
      ? `${count(uses, 'task')} ${uses === 1 ? 'has a value' : 'have values'} in this field, counting the archive and trash. The values go with it.`
      : 'No task has a value in this field.';
    const ok = await confirms.ask({
      title: `Delete ${field.label}?`,
      message: boards ? `${held} It comes off ${count(boards, 'board')}.` : held,
      confirmLabel: 'Delete field',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.fields.delete(field.id);
      app.apply({ type: 'delete', entity: 'field', id: field.id });
      app.toast([{ strong: field.label }, ' deleted']);
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t delete the field'));
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-fields">
  <div class="st-head">
    <h2 id="st-h-fields">Fields</h2>
    <p>Fields hold more about a task. Turn one off to take it off cards and strips. Built-in fields can be renamed; your own can be any type.</p>
    <Button variant="tonal" icon="add" onclick={() => (creating = true)}>New field</Button>
  </div>

  <ReorderList items={fields} label="Fields" name={(f) => f.label} {reduced} onreorder={(ids) => void app.reorderCatalog('field', ids)}>
    {#snippet row(field)}
      <div class="st-row-line">
        <button
          type="button"
          class="st-row sl"
          aria-expanded={open === field.id}
          aria-controls="st-field-{field.id}"
          onclick={() => (open = open === field.id ? null : field.id)}
        >
          <span class="st-lead"><Icon name={TYPE_ICONS[field.type]} size={20} /></span>
          <span class="st-text">
            <span class="st-title" id="st-fl-{field.id}"><span>{field.label}</span></span>
            <span class="st-sub">{subtitle(field)}</span>
          </span>
          <span></span>
          <span class="st-chev"><Icon name="keyboard_arrow_down" size={24} /></span>
        </button>
        <Switch checked={field.enabled} label="{field.label} on" onchange={(enabled) => void save(field, { enabled })} />
      </div>

      {#if open === field.id}
        <div class="st-editor" id="st-field-{field.id}">
          <div class="st-grid">
            <TextField label="Name" value={field.label} maxlength={40} error={labelError[field.id] ?? null} onsave={(t) => relabel(field, t)} />
            {#if !field.builtin}
              <Select
                label="Type"
                value={field.type}
                options={CUSTOM_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
                supporting="Values a task already has stay; ones the new type can’t show are hidden"
                onchange={(t) => changeType(field, t)}
              />
            {/if}
          </div>
          {#if !field.builtin}
            <FieldConfigEditor
              type={field.type}
              config={configOf(field)}
              issues={validateFieldConfig(field.type, configOf(field))}
              {reduced}
              onchange={(next) => changeConfig(field, next)}
            />
          {/if}
          <div class="st-actions">
            <span></span>
            <Button variant="danger" icon="delete" onclick={() => void remove(field)}>Delete field…</Button>
          </div>
        </div>
      {/if}
    {/snippet}
  </ReorderList>
</section>

{#if creating}
  <FieldCreate
    state={app}
    {reduced}
    onclose={() => (creating = false)}
    oncreated={(field) => {
      creating = false;
      open = field.id;
      app.toast([{ strong: field.label }, ' added']);
    }}
  />
{/if}
