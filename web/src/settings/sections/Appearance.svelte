<!--
  Settings → Appearance: the theme (four presets, or a custom one from any key
  colour), light / dark / auto, high contrast, and the display settings:
  density, motion, text scale, clock, week start and time zone. A preset saves
  as it is picked. A custom key previews live while this section is open; it
  saves only with Save, which stays off while any of its text fails AA, and the
  saved theme comes back if you leave without saving.
-->
<script lang="ts">
  import { FLUENT_COLOR_KEYS, type FluentColorKey, type Settings } from '@slipstream/shared';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { AA, customTheme, keyFromText } from '../../theme/custom.ts';
  import { FLUENT_PRIMARY } from '../../theme/fluent.ts';
  import { themePreview } from '../../theme/live.svelte.ts';
  import { PRESETS } from '../../theme/presets.ts';
  import { contrast } from '../../theme/ramp.ts';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Select from '../../ui/Select.svelte';
  import Switch from '../../ui/Switch.svelte';
  import SwatchPicker from '../../ui/SwatchPicker.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { saveSettings } from '../save.ts';
  import { zoneHint, zoneLabel } from '../zoneHint.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  type Preset = Settings['theme']['preset'];
  const PRESET_KEYS = ['communication', 'teal', 'sunset', 'berry'] as const;
  const STEPS = Array.from({ length: 16 }, (_, i) => (i + 1) * 10);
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

  const custom = $derived(candidate ? customTheme(candidate) : null);
  const savedCustom = $derived(theme.preset === 'custom' && theme.customKey === candidate);
  const swatch = $derived(
    (FLUENT_COLOR_KEYS.find((k) => FLUENT_PRIMARY[k] === candidate) as FluentColorKey | undefined) ?? null
  );
  const failing = $derived(custom?.checks.filter((c) => !c.pass).length ?? 0);

  // While a key is being tried, the whole app shows it; leaving puts the saved theme back
  $effect(() => {
    themePreview.theme = editing && candidate && !savedCustom ? { ...theme, preset: 'custom', customKey: candidate } : null;
  });
  $effect(() => () => {
    themePreview.theme = null;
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

  async function saveCustom() {
    if (!custom?.saveable) return;
    await saveSettings(app, { theme: { preset: 'custom', customKey: custom.key } });
  }

  function revert() {
    candidate = theme.customKey;
    editing = theme.preset === 'custom';
  }

  const shown = $derived<Preset>(editing ? 'custom' : theme.preset);
  const onColour = (bg: string) => (contrast('#ffffff', bg) >= contrast('#000000', bg) ? '#ffffff' : '#000000');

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
      <div class="ap-custom" role="group" aria-labelledby="ap-cu-{uid}">
        <span class="st-cap" id="ap-cu-{uid}">Custom theme</span>
        <p class="st-hint">Pick a Fluent colour or type any colour. The app shows it while you try it; it is kept only when you save it.</p>
        <div class="st-line">
          <SwatchPicker label="Key colour" value={swatch} onchange={(k) => (candidate = FLUENT_PRIMARY[k])} />
          <div class="ap-hex">
            <TextField
              label="Hex"
              value={candidate ?? ''}
              maxlength={7}
              placeholder="#0f6cbd"
              check={(t) => (keyFromText(t) ? null : 'A colour such as #0f6cbd')}
              oninput={(t) => {
                const key = keyFromText(t);
                if (key) candidate = key;
              }}
              onsave={(t) => (candidate = keyFromText(t) ?? candidate)}
            />
          </div>
        </div>

        {#if custom}
          <div class="ap-ramp" aria-label="Its 16 steps, from darkest to lightest" role="img">
            {#each STEPS as step (step)}
              <span class="ap-step" style:background={custom.ramp[step]} style:color={onColour(custom.ramp[step])}>{step}</span>
            {/each}
          </div>

          <ul class="ap-checks" aria-label="Text contrast">
            {#each custom.checks as c (c.mode + c.label)}
              <li class:fail={!c.pass}>
                <span class="ap-sample" style:background={c.bg} style:color={c.fg} aria-hidden="true">Aa</span>
                <span class="ap-what">
                  <span>{c.label}</span>
                  <span class="st-hint">{c.mode === 'light' ? 'Light' : 'Dark'} · {c.ratio.toFixed(2)}:1</span>
                </span>
                <span class="ap-badge">
                  <Icon name={c.pass ? 'check' : 'close'} size={16} />{c.pass ? 'AA' : 'Fails AA'}
                </span>
              </li>
            {/each}
          </ul>

          <div class="st-actions">
            <p class="st-hint" class:err={failing > 0} role="status">
              {#if failing > 0}
                {failing === 1 ? 'One pair is' : `${failing} pairs are`} under {AA}:1, so this colour can’t be saved. Try a darker or lighter one.
              {:else if savedCustom}
                This is your saved theme.
              {:else}
                Every pair passes AA.
              {/if}
            </p>
            {#if !savedCustom}
              <Button variant="text" onclick={revert}>Cancel</Button>
            {/if}
            <Button variant="filled" disabled={!custom.saveable || savedCustom} onclick={() => void saveCustom()}>Save theme</Button>
          </div>
        {/if}
      </div>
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
      <p class="st-hint">Scales the whole app.</p>
      <Segmented
        label="Text size"
        options={(SCALES.includes(display.textScale) ? SCALES : [...SCALES, display.textScale].sort()).map((s) => ({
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

  .ap-custom {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
    border-radius: var(--shape-lg);
    background: var(--card-bg);
    --tf-bg: var(--card-bg);
  }

  .ap-hex {
    width: 180px;
  }

  .ap-ramp {
    display: grid;
    grid-template-columns: repeat(16, minmax(0, 1fr));
    overflow: hidden;
    border-radius: var(--shape-md);
  }

  .ap-step {
    display: grid;
    place-items: center;
    height: 40px;
    font: 500 calc(11px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .ap-checks {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ap-checks li {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    padding: 8px 12px 8px 8px;
    border-radius: var(--shape-md);
    background: var(--md-sys-color-surface-container);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .ap-sample {
    display: grid;
    place-items: center;
    height: 36px;
    border-radius: var(--shape-sm);
    font: 600 calc(16px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
  }

  .ap-what {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .ap-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 10px 2px 6px;
    border-radius: var(--shape-full);
    background: var(--ok-bg);
    color: var(--ok-fg);
    font: 600 calc(12px * var(--text-scale))/calc(16px * var(--text-scale)) var(--font-ui);
  }

  .fail .ap-badge {
    background: var(--over-bg);
    color: var(--over-fg);
  }

  .ap-custom .st-actions .st-hint {
    flex: 1 1 auto;
    margin: 0;
  }

  .ap-zone {
    max-width: 420px;
  }
</style>
