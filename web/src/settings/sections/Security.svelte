<!--
  Settings → Security: set, change or remove the passcode, how long a sign-in
  lasts, and sign out everywhere. Setting or changing the passcode signs every
  other browser out and keeps this one signed in; removing it opens the app to
  anyone who can reach it, and signing out everywhere includes this browser,
  so both ask first.
-->
<script lang="ts">
  import { SESSION_DAYS } from '@slipstream/shared';
  import { api, ApiError } from '../../lib/api.ts';
  import { session, SIGNED_OUT_ALL } from '../../lib/session.svelte.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { errorWords } from '../../card/edits.ts';
  import Button from '../../ui/Button.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { confirms } from '../../ui/confirm.svelte.ts';
  import { saveSettings, wholeNumber } from '../save.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  const MIN_LENGTH = 4;
  const MAX_LENGTH = 128;

  const hasPasscode = $derived(app.auth.required);

  let current = $state('');
  let next = $state('');
  let again = $state('');
  let busy = $state(false);
  let currentError = $state<string | null>(null);
  /** Bumped to empty the fields after a change. */
  let round = $state(0);

  const nextError = $derived(
    next && next.length < MIN_LENGTH ? `At least ${MIN_LENGTH} characters` : next.length > MAX_LENGTH ? `At most ${MAX_LENGTH} characters` : null
  );
  const againError = $derived(again && next !== again ? 'Doesn’t match' : null);
  const ready = $derived(!busy && !!next && !nextError && next === again && (!hasPasscode || !!current));

  function clear() {
    current = next = again = '';
    currentError = null;
    round++;
  }

  function refused(error: unknown): void {
    if (error instanceof ApiError && error.code === 'invalid_current') currentError = 'That isn’t the current passcode';
    else if (error instanceof ApiError && error.code === 'current_required') currentError = 'Type the current passcode';
    else app.toast(errorWords(error, 'Couldn’t change the passcode'));
  }

  async function setPasscode() {
    if (!ready) return;
    busy = true;
    const had = hasPasscode;
    try {
      // Every stream ends, this tab's too; it comes back with the new cookie
      await session.renewing(() => api.security.passcode({ ...(had ? { current } : {}), next }));
      app.auth = { required: true, exposedWithoutPasscode: false };
      clear();
      app.toast(had ? 'Passcode changed. Other browsers have to sign in again.' : 'Passcode set. Other browsers have to sign in.');
    } catch (error) {
      refused(error);
    } finally {
      busy = false;
    }
  }

  async function removePasscode() {
    if (!current) {
      currentError = 'Type the current passcode';
      return;
    }
    const ok = await confirms.ask({
      title: 'Remove the passcode?',
      message: 'Anyone who can reach Slipstream can then open it and change anything, with no sign-in.',
      confirmLabel: 'Remove passcode',
      danger: true,
    });
    if (!ok) return;
    busy = true;
    try {
      await session.renewing(() => api.security.passcode({ current, next: null }));
      clear();
      // The app loads its sign-in state again (it may now be exposed)
      app.needsBootstrap = true;
      app.toast('Passcode removed');
    } catch (error) {
      refused(error);
    } finally {
      busy = false;
    }
  }

  async function signOutEverywhere() {
    const ok = await confirms.ask({
      title: 'Sign out everywhere?',
      message: 'Every browser signed in to Slipstream is signed out, this one too. Each has to sign in again with the passcode.',
      confirmLabel: 'Sign out everywhere',
      danger: true,
    });
    if (!ok) return;
    busy = true;
    try {
      await session.because(SIGNED_OUT_ALL, () => api.security.signOutAll());
      session.end(SIGNED_OUT_ALL);
    } catch (error) {
      if (!session.signedOut) app.toast(errorWords(error, 'Couldn’t sign out everywhere'));
    } finally {
      busy = false;
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-security">
  <div class="st-head">
    <h2 id="st-h-security">Security</h2>
    <p>
      {hasPasscode
        ? 'A passcode is set: every browser signs in with it.'
        : 'No passcode is set: anyone who can reach Slipstream can open it.'}
    </p>
  </div>

  <div class="st-block">
    <h3>{hasPasscode ? 'Change the passcode' : 'Set a passcode'}</h3>
    <p class="st-hint">
      {MIN_LENGTH} to {MAX_LENGTH} characters. {hasPasscode ? 'Changing it' : 'Setting it'} signs every other browser out; this one stays signed in.
    </p>
    {#key round}
      <form
        class="sc-form"
        onsubmit={(e) => {
          e.preventDefault();
          void setPasscode();
        }}
      >
        <!-- A hidden name field so password managers file the passcode under Slipstream -->
        <input class="sc-user" type="text" autocomplete="username" value="slipstream" readonly tabindex="-1" aria-hidden="true" />
        {#if hasPasscode}
          <TextField
            label="Current passcode"
            type="password"
            autocomplete="current-password"
            value=""
            error={currentError}
            oninput={(t) => {
              current = t;
              currentError = null;
            }}
            onsave={() => {}}
          />
        {/if}
        <TextField
          label="New passcode"
          type="password"
          autocomplete="new-password"
          value=""
          maxlength={MAX_LENGTH}
          error={nextError}
          oninput={(t) => (next = t)}
          onsave={() => {}}
        />
        <TextField
          label="New passcode again"
          type="password"
          autocomplete="new-password"
          value=""
          maxlength={MAX_LENGTH}
          error={againError}
          oninput={(t) => (again = t)}
          onsave={() => {}}
        />
        <div class="st-actions">
          {#if hasPasscode}
            <Button variant="danger" icon="key" disabled={busy} onclick={() => void removePasscode()}>Remove passcode</Button>
          {:else}
            <span></span>
          {/if}
          <Button variant="filled" type="submit" disabled={!ready}>{hasPasscode ? 'Change passcode' : 'Set passcode'}</Button>
        </div>
      </form>
    {/key}
  </div>

  <div class="st-block">
    <h3>Sign-in</h3>
    <div class="st-narrow sc-days">
      <TextField
        label="A sign-in lasts (days)"
        type="number"
        inputmode="numeric"
        value={String(app.settings.security.sessionDays)}
        check={wholeNumber(SESSION_DAYS.min, SESSION_DAYS.max, 'days')}
        supporting="Then the browser asks for the passcode again."
        onsave={(t) => void saveSettings(app, { security: { sessionDays: Number(t) } })}
      />
    </div>
    <div class="st-toggle">
      <span class="st-cap">Sign out everywhere</span>
      <p class="st-hint">
        {hasPasscode
          ? 'Ends every sign-in, in every browser, this one too.'
          : 'Only with a passcode set: without one, nobody signs in.'}
      </p>
      <Button variant="outlined" icon="logout" disabled={busy || !hasPasscode} onclick={() => void signOutEverywhere()}>Sign out everywhere</Button>
    </div>
  </div>
</section>

<style>
  .sc-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
    max-width: 420px;
  }

  .sc-user {
    display: none;
  }

  .sc-days {
    max-width: 280px;
  }
</style>
