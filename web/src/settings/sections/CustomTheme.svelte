<!--
  Settings → Appearance → Custom: a key colour from the Fluent swatches or as
  hex, its 16-step ramp, and the contrast of each text pair. Shown while the
  Custom card is picked. The key previews live across the app while it is
  tried; it saves only with Save, which stays off while any pair fails AA, and
  the saved theme comes back with Cancel or on leaving without saving.
-->
<script lang="ts">
  import { FLUENT_COLOR_KEYS, type FluentColorKey } from '@slipstream/shared';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { AA, customTheme, keyFromText } from '../../theme/custom.ts';
  import { FLUENT_PRIMARY } from '../../theme/fluent.ts';
  import { themePreview } from '../../theme/live.svelte.ts';
  import { contrast } from '../../theme/ramp.ts';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import SwatchPicker from '../../ui/SwatchPicker.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { saveSettings } from '../save.ts';

  interface Props {
    state: AppState;
    /** The key being tried; null until one is picked or typed. */
    candidate: string | null;
    /** The editor is open; Cancel closes it unless a custom theme is saved. */
    editing: boolean;
  }

  let { state: app, candidate = $bindable(), editing = $bindable() }: Props = $props();

  const STEPS = Array.from({ length: 16 }, (_, i) => (i + 1) * 10);
  const uid = $props.id();
  const theme = $derived(app.settings.theme);

  const custom = $derived(candidate ? customTheme(candidate) : null);
  const savedCustom = $derived(theme.preset === 'custom' && theme.customKey === candidate);
  const swatch = $derived(
    (FLUENT_COLOR_KEYS.find((k) => FLUENT_PRIMARY[k] === candidate) as FluentColorKey | undefined) ?? null
  );
  const failing = $derived(custom?.checks.filter((c) => !c.pass).length ?? 0);

  // While a key is being tried, the whole app shows it; closing the editor or leaving puts the saved theme back
  $effect(() => {
    themePreview.theme = candidate && !savedCustom ? { ...theme, preset: 'custom', customKey: candidate } : null;
  });
  $effect(() => () => {
    themePreview.theme = null;
  });

  async function saveCustom() {
    if (!custom?.saveable) return;
    await saveSettings(app, { theme: { preset: 'custom', customKey: custom.key } });
  }

  function revert() {
    candidate = theme.customKey;
    editing = theme.preset === 'custom';
  }

  const onColour = (bg: string) => (contrast('#ffffff', bg) >= contrast('#000000', bg) ? '#ffffff' : '#000000');
</script>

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

<style>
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
</style>
