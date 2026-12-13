<!--
  Settings → Appearance: the theme (four presets, or a custom one from any key
  colour, edited in CustomTheme), light / dark / auto, high contrast, and the
  display settings: density, motion, text scale, clock, week start and time
  zone. A preset saves as it is picked.
-->
<script lang="ts">
  import type { Settings } from '@slipstream/shared';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { customTheme } from '../../theme/custom.ts';
  import { FLUENT_PRIMARY } from '../../theme/fluent.ts';
  import { PRESETS } from '../../theme/presets.ts';
  import Icon from '../../ui/Icon.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Select from '../../ui/Select.svelte';
  import Switch from '../../ui/Switch.svelte';
  import { saveSettings } from '../save.ts';
  import { withCurrent } from '../withCurrent.ts';
  import CustomTheme from './CustomTheme.svelte';
  import { zoneHint, zoneLabel } from '../zoneHint.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  type Preset = Settings['theme']['preset'];
  const PRESET_KEYS = ['communication', 'teal', 'sunset', 'berry'] as const;
  const SCALES = [0.9, 1, 1.1, 1.25];
  const SYSTEM_ZONE = '';

  const uid = $props.id();
  const theme = $derived(app.settings.theme);
  const display = $derived(app.settings.display);

  // ---- Custom theme ----

  /** The custom editor is open (the Custom card picked, saved or not). */
  let editing = $state(false);
  /** The key being tried; null until one is picked or typed. */
  let candidate = $state<string | null>(null);
  let opened = false;
  $effect(() => {
    if (opened) return;
    opened = true;
    editing = theme.preset === 'custom';
    candidate = theme.customKey;
  });

  function pickPreset(preset: Preset) {
    if (preset === 'custom') {
      editing = true;
      candidate ??= theme.customKey ?? FLUENT_PRIMARY.blue;
      return;
    }
    editing = false;
    candidate = theme.customKey;
    if (preset !== theme.preset) void saveSettings(app, { theme: { preset } });
  }

  const shown = $derived<Preset>(editing ? 'custom' : theme.preset);

  // ---- Time zone ----

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones: string[] = (() => {
    try {
      return Intl.supportedValuesOf('timeZone');
    } catch {
      return [browserZone];
    }
  })();
  const zoneOptions = $derived([
    { value: SYSTEM_ZONE, label: 'System' },
    ...(display.timeZone && !zones.includes(display.timeZone) ? [display.timeZone] : []).concat(zones).map((z) => ({
      value: z,
      label: zoneLabel(z),
    })),
  ]);
</script>

<section class="st-section" aria-labelledby="st-h-appearance">
  <div class="st-head">
    <h2 id="st-h-appearance">Appearance</h2>
    <p>The theme and how the boards are laid out, move and tell the time.</p>
  </div>

  <div class="st-block">
    <h3>Theme</h3>
    <div class="ap-themes" role="radiogroup" aria-label="Theme">
      {#each PRESET_KEYS as key (key)}
        {@const p = PRESETS[key]!}
        <button type="button" class="ap-theme" role="radio" aria-checked={shown === key} onclick={() => pickPreset(key)}>
          <span class="ap-sw" aria-hidden="true">
            <span style:background={p.ramp[80]}></span>
            <span style:background={p.ramp[120]}></span>
            <span style:background={p.ramp[150]}></span>
          </span>
          <span class="ap-name">{p.name}</span>
          {#if shown === key}<Icon name="check" size={18} />{/if}
        </button>
      {/each}
      <button type="button" class="ap-theme" role="radio" aria-checked={shown === 'custom'} onclick={() => pickPreset('custom')}>
        <span class="ap-sw" aria-hidden="true">
          {#if theme.customKey}
            {@const r = customTheme(theme.customKey).ramp}
            <span style:background={r[80]}></span>
            <span style:background={r[120]}></span>
            <span style:background={r[150]}></span>
          {:else}
            <span class="ap-sw-none"></span>
          {/if}
        </span>
        <span class="ap-name">Custom</span>
        {#if shown === 'custom'}<Icon name="check" size={18} />{/if}
      </button>
    </div>

    {#if editing}
      <CustomTheme state={app} bind:candidate bind:editing />
    {/if}

    <div class="st-group" role="group" aria-labelledby="ap-md-{uid}">
      <span class="st-cap" id="ap-md-{uid}">Mode</span>
      <Segmented
        label="Mode"
        options={[
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
          { value: 'auto', label: 'Same as the system' },
        ]}
        value={theme.mode}
        onchange={(mode) => void saveSettings(app, { theme: { mode } })}
      />
    </div>

    <div class="st-toggle">
      <span class="st-cap" id="ap-hc-{uid}">High contrast</span>
      <p class="st-hint">Darker text and stronger outlines in light mode, brighter ones in dark.</p>
      <Switch
        checked={theme.highContrast}
        labelledby="ap-hc-{uid}"
        onchange={(highContrast) => void saveSettings(app, { theme: { highContrast } })}
      />
    </div>
  </div>

  <div class="st-block">
    <h3>Display</h3>
    <div class="st-group" role="group" aria-labelledby="ap-dn-{uid}">
      <span class="st-cap" id="ap-dn-{uid}">Density</span>
      <Segmented
        label="Density"
        options={[
          { value: 'compact', label: 'Compact' },
          { value: 'normal', label: 'Normal' },
          { value: 'comfortable', label: 'Comfortable' },
        ]}
        value={display.density}
        onchange={(density) => void saveSettings(app, { display: { density } })}
      />
    </div>

    <div class="st-group" role="group" aria-labelledby="ap-mo-{uid}">
      <span class="st-cap" id="ap-mo-{uid}">Motion</span>
      <p class="st-hint">“Same as the system” follows the system’s reduce-motion setting.</p>
      <Segmented
        label="Motion"
        options={[
          { value: 'system', label: 'Same as the system' },
          { value: 'full', label: 'Full' },
          { value: 'reduced', label: 'Reduced' },
          { value: 'off', label: 'Off' },
        ]}
        value={display.motion}
        onchange={(motion) => void saveSettings(app, { display: { motion } })}
      />
    </div>

    <div class="st-group" role="group" aria-labelledby="ap-ts-{uid}">
      <span class="st-cap" id="ap-ts-{uid}">Text size</span>
      <p class="st-hint">Scales the text.</p>
      <Segmented
        label="Text size"
        options={withCurrent(SCALES, display.textScale).map((s) => ({
          value: s,
          label: `${Math.round(s * 100)}%`,
        }))}
        value={display.textScale}
        onchange={(textScale) => void saveSettings(app, { display: { textScale } })}
      />
    </div>
  </div>

  <div class="st-block">
    <h3>Time</h3>
    <div class="st-grid">
      <div class="st-group" role="group" aria-labelledby="ap-ck-{uid}">
        <span class="st-cap" id="ap-ck-{uid}">Clock</span>
        <Segmented
          label="Clock"
          options={[
            { value: false, label: '24-hour' },
            { value: true, label: '12-hour' },
          ]}
          value={display.clock.hour12}
          onchange={(hour12) => void saveSettings(app, { display: { clock: { hour12 } } })}
        />
      </div>
      <div class="st-group" role="group" aria-labelledby="ap-cs-{uid}">
        <span class="st-cap" id="ap-cs-{uid}">The clock shows</span>
        <Segmented
          label="The clock shows"
          options={[
            { value: 'local', label: 'Local' },
            { value: 'utc', label: 'UTC' },
            { value: 'both', label: 'Both' },
          ]}
          value={display.clock.show}
          onchange={(show) => void saveSettings(app, { display: { clock: { show } } })}
        />
      </div>
    </div>

    <div class="st-group" role="group" aria-labelledby="ap-ws-{uid}">
      <span class="st-cap" id="ap-ws-{uid}">Week starts on</span>
      <Segmented
        label="Week starts on"
        options={[
          { value: 1, label: 'Monday' },
          { value: 0, label: 'Sunday' },
        ]}
        value={display.weekStart}
        onchange={(weekStart) => void saveSettings(app, { display: { weekStart } })}
      />
    </div>

    <div class="ap-zone">
      <Select
        label="Time zone"
        value={display.timeZone ?? SYSTEM_ZONE}
        options={zoneOptions}
        supporting={zoneHint(display.timeZone, browserZone, app.serverTimeZone)}
        onchange={(z) => void saveSettings(app, { display: { timeZone: z === SYSTEM_ZONE ? null : z } })}
      />
    </div>
  </div>
</section>

<style>
  .ap-themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 12px;
  }

  .ap-theme {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: var(--shape-lg);
    background-color: var(--card-bg);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
    text-align: left;
  }

  .ap-theme[aria-checked='true'] {
    border-color: var(--md-sys-color-primary);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-primary);
  }

  .ap-theme > :global(svg) {
    position: absolute;
    top: 12px;
    right: 12px;
    color: var(--md-sys-color-primary);
  }

  .ap-sw {
    display: flex;
    width: 72px;
    height: 28px;
    overflow: hidden;
    border-radius: var(--shape-full);
  }

  .ap-sw > span {
    flex: 1 1 0;
  }

  .ap-sw > .ap-sw-none {
    border: 2px dashed var(--md-sys-color-outline);
    border-radius: var(--shape-full);
  }

  .ap-zone {
    max-width: 420px;
  }
</style>
