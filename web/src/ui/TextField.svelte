<!--
  M3 outlined text field with a floating label. It saves as you go: `onsave`
  gets the text when it changes and the field is left (blur) or Enter is
  pressed. Escape puts back the saved text, keeping focus (and goes no
  further); with nothing changed it is left to the surface around it (a sheet
  closes). `error`
  replaces the supporting text and outlines the field in the danger colour.
  The label's backdrop is `--tf-bg`, the colour of the surface it sits on.
-->
<script lang="ts">
  interface Props {
    label: string;
    value: string;
    onsave: (text: string) => void;
    /** Every keystroke, for a form that needs the text as it is typed (a dialog's Create button). */
    oninput?: (text: string) => void;
    type?: 'text' | 'number' | 'url';
    placeholder?: string;
    maxlength?: number;
    /** A hint under the field. */
    supporting?: string;
    error?: string | null;
    /** For a number: step, as the input takes it. */
    step?: number | 'any';
    inputmode?: 'text' | 'decimal' | 'numeric' | 'url';
    autofocus?: boolean;
    el?: HTMLInputElement;
  }

  let {
    label,
    value,
    onsave,
    oninput,
    type = 'text',
    placeholder,
    maxlength,
    supporting,
    error = null,
    step,
    inputmode,
    autofocus = false,
    el = $bindable(),
  }: Props = $props();

  const uid = $props.id();
  let text = $state('');
  let focused = $state(false);

  // Follows the saved value, except while it is being typed in
  $effect(() => {
    if (!focused) text = value;
  });

  function commit() {
    focused = false;
    if (text !== value) onsave(text);
  }

  function onkeydown(e: KeyboardEvent) {
    const input = e.currentTarget as HTMLInputElement;
    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
    } else if (e.key === 'Escape' && text !== value) {
      // Back to the saved text, staying in the field; a second Escape goes on to the surface around it
      e.preventDefault();
      e.stopPropagation();
      text = value;
    }
  }

  const note = $derived(error ?? supporting ?? null);
</script>

<div class="tf" class:filled={text !== '' || !!placeholder} class:has-error={!!error}>
  <input
    bind:this={el}
    bind:value={text}
    id="tf-{uid}"
    {type}
    {placeholder}
    {maxlength}
    {step}
    {inputmode}
    aria-invalid={error ? 'true' : undefined}
    aria-describedby={note ? `tf-note-${uid}` : undefined}
    data-autofocus={autofocus || undefined}
    onfocus={() => (focused = true)}
    onblur={commit}
    oninput={(e) => oninput?.((e.currentTarget as HTMLInputElement).value)}
    {onkeydown}
  />
  <label for="tf-{uid}">{label}</label>
  {#if note}<span class="tf-note" id="tf-note-{uid}" class:err={!!error}>{note}</span>{/if}
</div>

<style>
  .tf {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  input {
    width: 100%;
    height: 56px;
    padding: 0 16px;
    border: 1px solid var(--md-sys-color-outline-strong);
    border-radius: var(--shape-xs);
    background: transparent;
    font: 400 16px/24px var(--font-ui);
    color: var(--md-sys-color-on-surface);
    outline: 0;
  }

  input[type='number'] {
    font-variant-numeric: tabular-nums;
  }

  input::placeholder {
    color: var(--md-sys-color-on-surface-3);
  }

  input:hover {
    border-color: var(--md-sys-color-on-surface);
  }

  input:focus {
    border-color: var(--md-sys-color-primary);
    box-shadow: inset 0 0 0 1px var(--md-sys-color-primary);
  }

  label {
    position: absolute;
    top: 16px;
    left: 12px;
    max-width: calc(100% - 24px);
    padding: 0 4px;
    overflow: hidden;
    background: var(--tf-bg, var(--card-bg));
    font: 400 16px/24px var(--font-ui);
    color: var(--md-sys-color-on-surface-variant);
    white-space: nowrap;
    text-overflow: ellipsis;
    pointer-events: none;
    transform-origin: left top;
    transition:
      transform var(--dur-short4) var(--ease-standard),
      color var(--dur-short4) linear;
  }

  /* Floated onto the outline once there is text (or a hint), or the field has focus */
  .filled label,
  .tf:focus-within label {
    transform: translateY(-24px) scale(0.75);
  }

  .tf:focus-within label {
    color: var(--md-sys-color-primary);
  }

  .has-error input,
  .has-error input:focus {
    border-color: var(--over-text);
    box-shadow: inset 0 0 0 1px var(--over-text);
  }

  .has-error label,
  .has-error:focus-within label {
    color: var(--over-text);
  }

  .tf-note {
    padding: 4px 16px 0;
    font: 400 12px/16px var(--font-ui);
    color: var(--md-sys-color-on-surface-3);
  }

  .tf-note.err {
    color: var(--over-text);
  }

  @media (prefers-reduced-motion: reduce) {
    label {
      transition: none;
    }
  }
</style>
