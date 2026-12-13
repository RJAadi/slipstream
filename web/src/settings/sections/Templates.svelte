<!--
  Settings → Templates: the templates quick add offers, in order. Each opens
  into its name, the board its tasks go to, the title a task gets when none is
  typed, and the defaults a new task starts with: priority, sector, a timer,
  field values and alarms before the ETA.
-->
<script lang="ts">
  import type { AlarmDraft, FieldDef, Id, Priority, Template } from '@slipstream/shared';
  import { api } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { errorWords } from '../../card/edits.ts';
  import { durationWords } from '../../card/format.ts';
  import { confirms } from '../../ui/confirm.svelte.ts';
  import Button from '../../ui/Button.svelte';
  import DurationInput from '../../ui/DurationInput.svelte';
  import Icon from '../../ui/Icon.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import Menu, { type MenuEntry } from '../../ui/Menu.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Select from '../../ui/Select.svelte';
  import TextField from '../../ui/TextField.svelte';
  import ReorderList from '../ReorderList.svelte';
  import TemplateValue from '../TemplateValue.svelte';
  import { TYPE_ICONS } from '../fieldTypes.ts';
  import { saveRow } from '../save.ts';
  import {
    beforeEtaAlarms,
    priorityOf,
    startValue,
    timerOf,
    valueFieldChoices,
    withAlarms,
    withoutValue,
    withTimer,
    withValue,
  } from '../templateDefaults.ts';

  interface Props {
    state: AppState;
    reduced: boolean;
  }

  let { state: app, reduced }: Props = $props();

  const MIN = 60_000;
  const PRIORITIES: { value: Priority; label: string }[] = [
    { value: 0, label: 'Low' },
    { value: 1, label: 'Normal' },
    { value: 2, label: 'High' },
    { value: 3, label: 'Urgent' },
  ];

  const templates = $derived([...app.templates].sort((a, b) => a.position - b.position));
  const boards = $derived([...app.boards].sort((a, b) => a.position - b.position));
  const sectors = $derived([...app.sectors].sort((a, b) => a.position - b.position));
  let open = $state<Id | null>(null);
  let nameError = $state<Record<Id, string>>({});
  let picker = $state<{ template: Id; anchor: HTMLElement } | null>(null);
  // Kept after the menu closes: it reads its props once more as it goes
  let pickerOpen = $state(false);

  const save = (t: Template, patch: Partial<Template>) => saveRow(app, 'template', t.id, patch);
  const setDefaults = (t: Template, defaults: Template['defaults']) => save(t, { defaults });

  /** The board a template's tasks go to: its own, or one its defaults name (older templates). */
  const boardOf = (t: Template) => t.boardId ?? t.defaults.boardId ?? null;

  function summary(t: Template): string {
    const id = boardOf(t);
    const parts = [id ? (app.boards.find((b) => b.id === id)?.name ?? 'A deleted board') : 'Any board'];
    const p = priorityOf(t.defaults);
    if (p !== 1) parts.push(PRIORITIES[p].label);
    const timer = timerOf(t.defaults);
    if (timer) parts.push(`${durationWords(timer)} timer`);
    const n = beforeEtaAlarms(t.defaults).length;
    if (n) parts.push(n === 1 ? '1 alarm' : `${n} alarms`);
    return parts.join(' · ');
  }

  function rename(t: Template, text: string) {
    const name = text.trim();
    if (!name) {
      nameError[t.id] = 'A template needs a name';
      return;
    }
    delete nameError[t.id];
    if (name !== t.name) void save(t, { name });
  }

  function setBoard(t: Template, id: string) {
    const patch: Partial<Template> = { boardId: id || null };
    if (t.defaults.boardId !== undefined) {
      const defaults = { ...t.defaults };
      delete defaults.boardId;
      patch.defaults = withAlarms(defaults, beforeEtaAlarms(defaults));
    }
    void save(t, patch);
  }

  function setSector(t: Template, id: string) {
    const defaults = { ...t.defaults };
    if (id) defaults.sectorId = id;
    else delete defaults.sectorId;
    void setDefaults(t, withAlarms(defaults, beforeEtaAlarms(defaults)));
  }

  function setPriority(t: Template, priority: Priority) {
    const defaults = { ...t.defaults, priority };
    void setDefaults(t, withAlarms(defaults, beforeEtaAlarms(defaults)));
  }

  function setAlarm(t: Template, i: number, offsetMs: number | null) {
    if (!offsetMs) return;
    const alarms = beforeEtaAlarms(t.defaults).map((a, j) => (j === i ? { ...a, offsetMs } : a));
    void setDefaults(t, withAlarms(t.defaults, alarms));
  }

  function addAlarm(t: Template) {
    const alarms = beforeEtaAlarms(t.defaults);
    const used = new Set(alarms.map((a) => a.offsetMs));
    const offsetMs = [15, 5, 30, 60].map((m) => m * MIN).find((ms) => !used.has(ms)) ?? 10 * MIN;
    const next: AlarmDraft[] = [...alarms, { kind: 'before_eta', offsetMs }];
    void setDefaults(t, withAlarms(t.defaults, next));
  }

  function removeAlarm(t: Template, i: number) {
    void setDefaults(t, withAlarms(t.defaults, beforeEtaAlarms(t.defaults).filter((_, j) => j !== i)));
  }

  /** The fields a template holds values for that still exist, in library order. */
  function valueFields(t: Template): FieldDef[] {
    return Object.keys(t.defaults.values ?? {})
      .map((id) => app.fieldsById.get(id))
      .filter((f): f is FieldDef => !!f)
      .sort((a, b) => a.position - b.position);
  }

  const pickerEntries = $derived.by<MenuEntry[]>(() => {
    if (!picker || !pickerOpen) return [];
    const t = app.templates.find((x) => x.id === picker!.template);
    if (!t) return [];
    const choices = valueFieldChoices(t.defaults, app.fields);
    if (!choices.length) return [{ kind: 'note', text: 'No more fields can take a value here' }];
    return choices.map(
      (f): MenuEntry => ({
        kind: 'item',
        id: f.id,
        label: f.label,
        icon: TYPE_ICONS[f.type],
        onselect: () => void setDefaults(t, withValue(t.defaults, f.id, startValue(f))),
      })
    );
  });

  async function create() {
    try {
      const template = await api.templates.create({ name: 'New template' });
      app.apply({ type: 'upsert', entity: 'template', data: template });
      open = template.id;
      app.toast('Template added');
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t add the template'));
    }
  }

  async function remove(t: Template) {
    const ok = await confirms.ask({
      title: `Delete ${t.name}?`,
      message: 'Quick add stops offering it. Tasks made from it keep everything they have.',
      confirmLabel: 'Delete template',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.templates.delete(t.id);
      app.apply({ type: 'delete', entity: 'template', id: t.id });
      app.toast([{ strong: t.name }, ' deleted']);
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t delete the template'));
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-templates">
  <div class="st-head">
    <h2 id="st-h-templates">Templates</h2>
    <p>A template fills in a new task. Pick one in quick add; anything typed there wins over the template.</p>
    <Button variant="tonal" icon="add" onclick={create}>New template</Button>
  </div>

  {#if templates.length}
    <ReorderList items={templates} label="Templates" name={(t) => t.name} {reduced} onreorder={(ids) => void app.reorderCatalog('template', ids)}>
      {#snippet row(t)}
        <button
          type="button"
          class="st-row sl"
          aria-expanded={open === t.id}
          aria-controls="st-template-{t.id}"
          onclick={() => (open = open === t.id ? null : t.id)}
        >
          <span class="st-lead"><Icon name="description" size={20} /></span>
          <span class="st-text">
            <span class="st-title"><span>{t.name}</span></span>
            <span class="st-sub">{summary(t)}</span>
          </span>
          <span></span>
          <span class="st-chev"><Icon name="keyboard_arrow_down" size={24} /></span>
        </button>

        {#if open === t.id}
          {@const timer = timerOf(t.defaults)}
          {@const alarms = beforeEtaAlarms(t.defaults)}
          {@const held = valueFields(t)}
          <div class="st-editor" id="st-template-{t.id}">
            <div class="st-grid">
              <TextField label="Name" value={t.name} maxlength={60} error={nameError[t.id] ?? null} onsave={(text) => rename(t, text)} />
              <TextField
                label="Title"
                value={t.titlePattern ?? ''}
                maxlength={200}
                supporting="The task’s title when none is typed; the template’s name when empty"
                onsave={(text) => void save(t, { titlePattern: text.trim() || null })}
              />
              <Select
                label="Board"
                value={boardOf(t) ?? ''}
                options={[
                  { value: '', label: 'The board it’s added on' },
                  ...boards.map((b) => ({ value: b.id, label: b.placement === 'standby' ? `${b.name} (standby)` : b.name })),
                ]}
                onchange={(id) => setBoard(t, id)}
              />
              <Select
                label="Sector"
                value={t.defaults.sectorId ?? ''}
                options={[{ value: '', label: 'No sector' }, ...sectors.map((s) => ({ value: s.id, label: s.name }))]}
                onchange={(id) => setSector(t, id)}
              />
            </div>

            <div class="st-group">
              <span class="st-cap">Priority</span>
              <Segmented label="Priority" options={PRIORITIES} value={priorityOf(t.defaults)} onchange={(p) => setPriority(t, p)} />
            </div>

            <div class="st-group">
              <span class="st-cap">Timer</span>
              <p class="st-hint">A timer sets the ETA from the moment the task is added.</p>
              <Segmented
                label="Timer"
                options={[
                  { value: false, label: 'No timer' },
                  { value: true, label: 'Start a timer' },
                ]}
                value={timer !== null}
                onchange={(on) => on !== (timer !== null) && void setDefaults(t, withTimer(t.defaults, on ? 30 * MIN : null))}
              />
              {#if timer !== null}
                <DurationInput
                  label="Timer length"
                  value={timer}
                  presets={[15 * MIN, 30 * MIN, 60 * MIN, 120 * MIN]}
                  onchange={(ms) => ms && ms !== timer && void setDefaults(t, withTimer(t.defaults, ms))}
                />
              {/if}
            </div>

            <div class="st-group">
              <span class="st-cap">Alarms</span>
              <p class="st-hint">Each rings this long before the task’s ETA.</p>
              {#if alarms.length}
                <ul class="st-plain-list tp-alarms">
                  {#each alarms as alarm, i (i)}
                    <li>
                      <DurationInput
                        label="Alarm {i + 1}, before the ETA"
                        value={alarm.offsetMs}
                        presets={[5 * MIN, 15 * MIN, 30 * MIN, 60 * MIN]}
                        onchange={(ms) => ms !== alarm.offsetMs && setAlarm(t, i, ms)}
                      />
                      <IconButton size="sm" icon="close" ariaLabel="Remove alarm {i + 1}" onclick={() => removeAlarm(t, i)} />
                    </li>
                  {/each}
                </ul>
              {/if}
              <div><Button variant="text" icon="add" small onclick={() => addAlarm(t)}>Add an alarm</Button></div>
            </div>

            <div class="st-group">
              <span class="st-cap">Field values</span>
              <p class="st-hint">A new task starts with these.</p>
              {#if held.length}
                <div class="tp-values">
                  {#each held as f (f.id)}
                    <TemplateValue
                      field={f}
                      value={t.defaults.values?.[f.id]}
                      onchange={(v) => void setDefaults(t, withValue(t.defaults, f.id, v))}
                      onremove={() => void setDefaults(t, withoutValue(t.defaults, f.id))}
                    />
                  {/each}
                </div>
              {/if}
              <div>
                <Button variant="text" icon="add" small onclick={(e) => {
                    picker = { template: t.id, anchor: e.currentTarget as HTMLElement };
                    pickerOpen = true;
                  }}>
                  Add a field value
                </Button>
              </div>
            </div>

            <div class="st-actions">
              <span></span>
              <Button variant="danger" icon="delete" onclick={() => void remove(t)}>Delete template…</Button>
            </div>
          </div>
        {/if}
      {/snippet}
    </ReorderList>
  {:else}
    <p class="st-empty">No templates yet. A template fills in a new task’s board, priority, sector and more.</p>
  {/if}
</section>

{#if picker && pickerOpen}
  <Menu anchor={picker.anchor} entries={pickerEntries} label="Add a field value" {reduced} onclose={() => (pickerOpen = false)} />
{/if}

<style>
  .tp-alarms {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .tp-alarms li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 40px;
    align-items: start;
    gap: 8px;
  }

  .tp-values {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
