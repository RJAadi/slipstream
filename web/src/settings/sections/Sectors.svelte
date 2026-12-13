<!--
  Settings → Sectors: every sector in order (drag or arrow keys to reorder),
  each opening into its name, its colour (all 49 Fluent shared colours) and
  its icon (a curated Material Symbols set), and delete, which first says how
  many tasks use it.
-->
<script lang="ts">
  import { FLUENT_COLOR_KEYS, type FluentColorKey, type Id, type Sector } from '@slipstream/shared';
  import { api } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { errorWords } from '../../card/edits.ts';
  import { colourName } from '../../theme/fluent.ts';
  import { confirms } from '../../ui/confirm.svelte.ts';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import SwatchPicker from '../../ui/SwatchPicker.svelte';
  import TextField from '../../ui/TextField.svelte';
  import IconPicker from '../IconPicker.svelte';
  import ReorderList from '../ReorderList.svelte';
  import { iconName } from '../sectorIcons.ts';
  import { count, nextPosition, saveRow } from '../save.ts';

  interface Props {
    state: AppState;
    reduced: boolean;
  }

  let { state: app, reduced }: Props = $props();

  const sectors = $derived([...app.sectors].sort((a, b) => a.position - b.position));
  let open = $state<Id | null>(null);
  let nameError = $state<Record<Id, string>>({});

  const save = (sector: Sector, patch: Partial<Sector>) => saveRow(app, 'sector', sector.id, patch);

  function rename(sector: Sector, text: string) {
    const name = text.trim();
    if (!name) {
      nameError[sector.id] = 'A sector needs a name';
      return;
    }
    delete nameError[sector.id];
    if (name !== sector.name) void save(sector, { name });
  }

  /** A colour no sector has yet, else the first. */
  function freshColour(): FluentColorKey {
    const used = new Set(app.sectors.map((s) => s.color));
    return FLUENT_COLOR_KEYS.find((k) => !used.has(k)) ?? FLUENT_COLOR_KEYS[0];
  }

  async function create() {
    try {
      const sector = await api.sectors.create({ name: 'New sector', color: freshColour(), icon: 'sell', position: nextPosition(app.sectors) });
      app.apply({ type: 'upsert', entity: 'sector', data: sector });
      open = sector.id;
      app.toast('Sector added');
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t add the sector'));
    }
  }

  async function remove(sector: Sector) {
    let uses: number;
    try {
      uses = (await api.tasks.list({ scope: 'all' })).filter((t) => t.sectorId === sector.id).length;
    } catch {
      app.toast('Couldn’t count the tasks that use it');
      return;
    }
    const ok = await confirms.ask({
      title: `Delete ${sector.name}?`,
      message: uses
        ? `${count(uses, 'task')} ${uses === 1 ? 'uses' : 'use'} this sector, counting the archive and trash. ${uses === 1 ? 'It keeps' : 'They keep'} everything else and show no sector.`
        : 'No task uses this sector.',
      confirmLabel: 'Delete sector',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.sectors.delete(sector.id);
      app.apply({ type: 'delete', entity: 'sector', id: sector.id });
      app.toast([{ strong: sector.name }, ' deleted']);
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t delete the sector'));
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-sectors">
  <div class="st-head">
    <h2 id="st-h-sectors">Sectors</h2>
    <p>A sector says what kind of task it is. Its colour and icon show on every strip and card.</p>
    <Button variant="tonal" icon="add" onclick={create}>New sector</Button>
  </div>

  {#if sectors.length}
    <ReorderList items={sectors} label="Sectors" name={(s) => s.name} {reduced} onreorder={(ids) => void app.reorderCatalog('sector', ids)}>
      {#snippet row(sector)}
        <button
          type="button"
          class="st-row sl"
          aria-expanded={open === sector.id}
          aria-controls="st-sector-{sector.id}"
          onclick={() => (open = open === sector.id ? null : sector.id)}
        >
          <span class="st-lead" data-sc={sector.color}><Icon name={sector.icon || 'sell'} size={20} /></span>
          <span class="st-text">
            <span class="st-title"><span>{sector.name}</span></span>
            <span class="st-sub">{colourName(sector.color)} · {iconName(sector.icon || 'sell')}</span>
          </span>
          <span></span>
          <span class="st-chev"><Icon name="keyboard_arrow_down" size={24} /></span>
        </button>

        {#if open === sector.id}
          <div class="st-editor" id="st-sector-{sector.id}">
            <div class="st-grid">
              <TextField label="Name" value={sector.name} error={nameError[sector.id] ?? null} onsave={(t) => rename(sector, t)} />
            </div>
            <div class="st-line">
              <div class="st-group">
                <span class="st-cap">Colour</span>
                <SwatchPicker label="Colour of {sector.name}" value={sector.color} onchange={(color) => void save(sector, { color })} />
              </div>
              <div class="st-group">
                <span class="st-cap">Icon</span>
                <IconPicker
                  label="Icon of {sector.name}"
                  value={sector.icon || 'sell'}
                  color={sector.color}
                  onchange={(icon) => void save(sector, { icon })}
                />
              </div>
            </div>
            <div class="st-actions">
              <span></span>
              <Button variant="danger" icon="delete" onclick={() => void remove(sector)}>Delete sector…</Button>
            </div>
          </div>
        {/if}
      {/snippet}
    </ReorderList>
  {:else}
    <p class="st-empty">No sectors yet. A task without one shows in teal with a tag.</p>
  {/if}
</section>

<style>
  .st-line {
    gap: 32px;
  }
</style>
