<!--
  A custom field's settings for its type: a number's unit, lowest and highest
  value and step; a select's options (name and colour, in order); a rating's
  highest value; a text field's placeholder. Controlled: every change goes to
  `onchange` as a whole config, and `issues` (validateFieldConfig) say what to
  fix where.
-->
<script lang="ts">
  import { FLUENT_COLOR_KEYS, type FieldConfig, type FieldType, type FluentColorKey } from '@slipstream/shared';
  import IconButton from '../ui/IconButton.svelte';
  import Button from '../ui/Button.svelte';
  import Select from '../ui/Select.svelte';
  import SwatchPicker from '../ui/SwatchPicker.svelte';
  import TextField from '../ui/TextField.svelte';
  import ReorderList from './ReorderList.svelte';
  import { RATING_MAX, type ConfigIssue } from './fieldConfig.ts';
  import { newOptionId } from './save.ts';

  interface Props {
    type: FieldType;
    config: FieldConfig;
    issues: ConfigIssue[];
    reduced: boolean;
    onchange: (config: FieldConfig) => void;
  }

  let { type, config, issues, reduced, onchange }: Props = $props();

  type Option = NonNullable<FieldConfig['options']>[number];
  const options = $derived<Option[]>(config.options ?? []);
  const issue = (path: string) => issues.find((i) => i.path === path)?.message ?? null;

  /** A number field's limit as typed: blank is no limit; anything else that isn't a number is kept, to be flagged. */
  function limit(key: 'min' | 'max' | 'step', text: string) {
    const raw = text.trim();
    const next = { ...config };
    if (raw === '') delete next[key];
    else next[key] = Number(raw);
    onchange(next);
  }

  const setOptions = (next: Option[]) => onchange({ ...config, options: next });

  function addOption() {
    const used = new Set(options.map((o) => o.color));
    const color: FluentColorKey = (['blue', 'green', 'marigold', 'red', 'purple', 'teal', 'pink', 'brown'] as const).find((c) => !used.has(c)) ?? FLUENT_COLOR_KEYS[options.length % FLUENT_COLOR_KEYS.length];
    let n = options.length + 1;
    const names = new Set(options.map((o) => o.label.trim().toLocaleLowerCase()));
    while (names.has(`option ${n}`)) n++;
    setOptions([...options, { id: newOptionId(), label: `Option ${n}`, color }]);
  }
</script>

{#if type === 'number'}
  <div class="st-grid fc-four">
    <TextField label="Unit" value={config.unit ?? ''} maxlength={12} supporting="Such as kg or €" onsave={(t) => onchange({ ...config, unit: t.trim() || undefined })} />
    <TextField label="Lowest" type="number" step="any" value={config.min === undefined ? '' : String(config.min)} error={issue('min')} onsave={(t) => limit('min', t)} />
    <TextField label="Highest" type="number" step="any" value={config.max === undefined ? '' : String(config.max)} error={issue('max')} onsave={(t) => limit('max', t)} />
    <TextField label="Step" type="number" step="any" value={config.step === undefined ? '' : String(config.step)} error={issue('step')} onsave={(t) => limit('step', t)} />
  </div>
{:else if type === 'select' || type === 'multiselect'}
  <div class="st-group st-sublist">
    <span class="st-cap">Options</span>
    <p class="st-hint">{type === 'select' ? 'A task picks one of them.' : 'A task picks any of them.'} Their colours show on the chips.</p>
    {#if options.length}
      <div class="fc-options">
        <ReorderList dense items={options} label="Options" name={(o) => o.label || 'Option'} {reduced} onreorder={(ids) => setOptions(ids.map((id) => options.find((o) => o.id === id)!))}>
          {#snippet row(o)}
            {@const i = options.indexOf(o)}
            <div class="fc-option">
              <SwatchPicker compact label="Colour of {o.label || 'this option'}" value={o.color} onchange={(color) => setOptions(options.map((x) => (x.id === o.id ? { ...x, color } : x)))} />
              <TextField
                label="Option"
                value={o.label}
                maxlength={40}
                error={issue(`options.${i}.label`) ?? issue(`options.${i}.color`)}
                onsave={(t) => setOptions(options.map((x) => (x.id === o.id ? { ...x, label: t.trim() } : x)))}
              />
              <IconButton size="sm" icon="close" ariaLabel="Remove {o.label || 'this option'}" onclick={() => setOptions(options.filter((x) => x.id !== o.id))} />
            </div>
          {/snippet}
        </ReorderList>
      </div>
    {/if}
    {#if issue('options')}<p class="st-hint err" role="alert">{issue('options')}</p>{/if}
    <div><Button variant="text" icon="add" small onclick={addOption}>Add an option</Button></div>
  </div>
{:else if type === 'rating'}
  <div class="st-grid">
    <Select
      label="Highest rating"
      value={String(config.ratingMax ?? 5)}
      options={Array.from({ length: RATING_MAX }, (_, i) => ({ value: String(i + 1), label: `${i + 1}` }))}
      error={issue('ratingMax')}
      onchange={(v) => onchange({ ...config, ratingMax: Number(v) })}
    />
  </div>
{:else if type === 'text' || type === 'longtext' || type === 'url'}
  <div class="st-grid">
    <TextField
      label="Placeholder"
      value={config.placeholder ?? ''}
      maxlength={60}
      supporting="Shown in an empty field"
      onsave={(t) => onchange({ ...config, placeholder: t.trim() || undefined })}
    />
  </div>
{/if}

<style>
  .fc-four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  /* The handle's centre on the option field's: 4 px of row padding, then the 56 px field (the swatch and remove sit 8 px in) */
  .fc-options {
    --rl-handle-top: 8px;
  }

  .fc-option {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) 40px;
    align-items: start;
    gap: 8px;
    padding: 4px 4px 4px 0;
  }

  .fc-option > :global(:first-child),
  .fc-option > :global(:last-child) {
    margin-top: 8px;
  }
</style>
