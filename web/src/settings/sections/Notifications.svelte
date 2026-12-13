<!--
  Settings → Notifications: the app-wide defaults for when tasks call for
  attention, the chime, browser notifications for this browser (its own
  choice, kept in this browser), the ntfy channel for other devices, and
  quiet hours. Each saves as it is changed; the ntfy token is write-only.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { Priority } from '@slipstream/shared';
  import { api, ApiError, type NtfyChannel, type NtfyPut } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { errorWords } from '../../card/edits.ts';
  import {
    browserNotifyOn,
    notifyStatus,
    requestNotifyPermission,
    setBrowserNotifyOn,
    showTestNotification,
  } from '../../notify/browser.ts';
  import { playChime } from '../../notify/chime.ts';
  import Button from '../../ui/Button.svelte';
  import DurationInput from '../../ui/DurationInput.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Select from '../../ui/Select.svelte';
  import Switch from '../../ui/Switch.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { saveSettings, timeOfDay } from '../save.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const PRIORITIES: { p: Priority; label: string }[] = [
    { p: 0, label: 'Low' },
    { p: 1, label: 'Normal' },
    { p: 2, label: 'High' },
    { p: 3, label: 'Urgent' },
  ];
  const NTFY_LEVELS = [
    { value: '1', label: '1 · Min' },
    { value: '2', label: '2 · Low' },
    { value: '3', label: '3 · Default' },
    { value: '4', label: '4 · High' },
    { value: '5', label: '5 · Max' },
  ];

  const uid = $props.id();
  const attention = $derived(app.settings.attention);
  const quiet = $derived(app.settings.quietHours);

  // ---- Defaults ----

  function lead(p: Priority, ms: number | null) {
    const leads = [...attention.priorityLeadsMs] as [number, number, number, number];
    leads[p] = ms ?? 0;
    void saveSettings(app, { attention: { priorityLeadsMs: leads } });
  }

  // ---- Chime ----

  let volume = $state(0);
  $effect(() => {
    volume = attention.volume;
  });

  // ---- Browser notifications (this browser) ----

  let status = $state(notifyStatus());
  let on = $state(browserNotifyOn());
  const usable = $derived(status.state === 'granted' || status.state === 'default');

  async function turn(next: boolean) {
    if (!next) {
      setBrowserNotifyOn(false);
      on = false;
      return;
    }
    const answer = await requestNotifyPermission();
    status = notifyStatus();
    if (answer === 'granted') {
      setBrowserNotifyOn(true);
      on = true;
    }
  }

  function test() {
    if (!showTestNotification()) app.toast('Couldn’t show a notification here');
  }

  // ---- ntfy ----

  let channel = $state<NtfyChannel | null>(null);
  let loadFailed = $state(false);
  /** The channel's saves, one after another (each goes with the version the one before came back with). */
  let saving: Promise<unknown> = Promise.resolve();

  onMount(() => {
    api.channels.ntfy
      .get()
      .then((c) => (channel = c))
      .catch(() => (loadFailed = true));
  });

  // A change made elsewhere arrives as an upsert
  $effect(() => {
    const pushed = app.channels.find((c) => c.type === 'ntfy') as NtfyChannel | undefined;
    if (pushed && channel && pushed.id === channel.id && pushed.version > channel.version) channel = pushed;
  });

  type NtfyChange = { enabled?: boolean; config?: Partial<NtfyPut['config']> };

  function putNtfy(change: NtfyChange): Promise<void> {
    const run = saving.then(async () => {
      const current = channel;
      if (!current) return;
      const { server, topic, priorityMap } = current.config;
      const body: NtfyPut = {
        enabled: change.enabled ?? current.enabled,
        version: current.version,
        config: { server, topic, priorityMap, ...change.config },
      };
      try {
        channel = await api.channels.ntfy.put(body);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          channel = await api.channels.ntfy.get().catch(() => current);
          app.toast('Updated elsewhere — refreshed');
        } else {
          app.toast(errorWords(error));
        }
      }
    });
    saving = run;
    return run;
  }

  const isHttpUrl = (text: string) => {
    try {
      const { protocol } = new URL(text.trim());
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  };

  function setPriority(p: Priority, level: string) {
    if (!channel) return;
    const priorityMap = [...channel.config.priorityMap] as [number, number, number, number];
    priorityMap[p] = Number(level);
    void putNtfy({ config: { priorityMap } });
  }

  let testing = $state(false);
  async function testNtfy() {
    testing = true;
    try {
      await saving;
      const result = await api.channels.ntfy.test();
      if (result.ok) app.toast(`Test sent to ${channel?.config.topic}`);
      else app.toast(`ntfy didn’t take it: ${result.error}`, { ms: 8000 });
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t send the test'));
    } finally {
      testing = false;
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-notifications">
  <div class="st-head">
    <h2 id="st-h-notifications">Notifications</h2>
    <p>When tasks call for attention, and where you hear about it: in the app, in this browser, and on other devices through ntfy.</p>
  </div>

  <div class="st-block">
    <h3>Defaults</h3>
    <p class="st-hint">Boards and tasks can set their own; these apply everywhere else.</p>
    <div class="st-grid">
      <div class="st-group" role="group" aria-labelledby="nt-ds-{uid}">
        <span class="st-cap" id="nt-ds-{uid}">Due soon</span>
        <p class="st-hint">How long before its ETA a task shows as due soon.</p>
        <DurationInput
          label="Due soon"
          value={attention.dueSoonWindowMs}
          presets={[5 * MIN, 15 * MIN, 30 * MIN, HOUR]}
          onchange={(ms) => ms && void saveSettings(app, { attention: { dueSoonWindowMs: ms } })}
        />
      </div>
      <div class="st-group" role="group" aria-labelledby="nt-al-{uid}">
        <span class="st-cap" id="nt-al-{uid}">Before an alarm</span>
        <p class="st-hint">How long before an alarm its task shows as due soon.</p>
        <DurationInput
          label="Before an alarm"
          value={attention.alarmLeadMs}
          presets={[MIN, 5 * MIN, 10 * MIN, 15 * MIN]}
          onchange={(ms) => ms && void saveSettings(app, { attention: { alarmLeadMs: ms } })}
        />
      </div>
    </div>

    <div class="st-toggle">
      <span class="st-cap" id="nt-eta-{uid}">Notify at ETA</span>
      <p class="st-hint">Send a notification when a task’s ETA passes and it hasn’t landed.</p>
      <Switch
        checked={attention.notifyAtEta}
        labelledby="nt-eta-{uid}"
        onchange={(notifyAtEta) => void saveSettings(app, { attention: { notifyAtEta } })}
      />
    </div>

    <div class="st-group" role="group" aria-labelledby="nt-pl-{uid}">
      <span class="st-cap" id="nt-pl-{uid}">Priority leads for “ETA + priority”</span>
      <p class="st-hint">A board sorted by ETA + priority treats a task as due this much earlier, by its priority.</p>
      <div class="st-grid">
        {#each PRIORITIES as { p, label } (p)}
          <div class="st-group" role="group" aria-labelledby="nt-pl-{uid}-{p}">
            <span class="st-hint" id="nt-pl-{uid}-{p}">{label}</span>
            <DurationInput label="{label} lead" value={attention.priorityLeadsMs[p]} onchange={(ms) => lead(p, ms)} />
          </div>
        {/each}
      </div>
    </div>

    <div class="st-group" role="group" aria-labelledby="nt-rp-{uid}">
      <span class="st-cap" id="nt-rp-{uid}">Repeat an alarm</span>
      <p class="st-hint">Until it is acknowledged, an alarm that went off goes off again this often.</p>
      <Segmented
        label="Repeat an alarm"
        options={[
          { value: false, label: 'Don’t repeat' },
          { value: true, label: 'Repeat' },
        ]}
        value={attention.alarmRepeatMs !== null}
        onchange={(repeat) => void saveSettings(app, { attention: { alarmRepeatMs: repeat ? 10 * MIN : null } })}
      />
      {#if attention.alarmRepeatMs !== null}
        <div class="st-narrow-dur">
          <DurationInput
            label="Repeat every"
            value={attention.alarmRepeatMs}
            presets={[5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN]}
            onchange={(ms) => ms && void saveSettings(app, { attention: { alarmRepeatMs: ms } })}
          />
        </div>
      {/if}
    </div>
  </div>

  <div class="st-block">
    <h3>Chime</h3>
    <div class="st-toggle">
      <span class="st-cap" id="nt-ch-{uid}">Play a chime</span>
      <p class="st-hint">When an alarm goes off, one open tab plays a short chime.</p>
      <Switch checked={attention.chime} labelledby="nt-ch-{uid}" onchange={(chime) => void saveSettings(app, { attention: { chime } })} />
    </div>
    <div class="st-line">
      <label class="st-cap" for="nt-vol-{uid}">Volume</label>
      <input
        id="nt-vol-{uid}"
        class="st-range"
        type="range"
        min="0"
        max="1"
        step="0.05"
        bind:value={volume}
        aria-valuetext="{Math.round(volume * 100)}%"
        onchange={() => void saveSettings(app, { attention: { volume: Number(volume) } })}
      />
      <span class="st-hint st-num">{Math.round(volume * 100)}%</span>
      <Button variant="outlined" icon="volume_up" small onclick={() => playChime(Number(volume))}>Play</Button>
    </div>
  </div>

  <div class="st-block">
    <h3>Browser notifications</h3>
    <p class="st-hint">For this browser only: turning them on here doesn’t turn them on in other browsers.</p>
    <p class="st-status" class:err={!usable} data-state={status.state}>{status.words}</p>
    <div class="st-toggle">
      <span class="st-cap" id="nt-bn-{uid}">Show notifications in this browser</span>
      <p class="st-hint">One tab shows each one. Clicking it opens the task.</p>
      <Switch checked={on && status.state === 'granted'} labelledby="nt-bn-{uid}" disabled={!usable} onchange={(next) => void turn(next)} />
    </div>
    <div>
      <Button variant="outlined" icon="send" small disabled={status.state !== 'granted'} onclick={test}>Send a test</Button>
    </div>
  </div>

  <div class="st-block">
    <h3>ntfy</h3>
    <p class="st-hint">Notifications on your phone or other computers, through an ntfy server and topic. The only thing Slipstream sends out.</p>
    {#if channel}
      {@const c = channel}
      <div class="st-grid">
        <TextField
          label="Server"
          type="url"
          value={c.config.server}
          check={(t) => (isHttpUrl(t) ? null : 'An http:// or https:// address')}
          onsave={(t) => void putNtfy({ config: { server: t.trim() } })}
        />
        <TextField
          label="Topic"
          value={c.config.topic}
          maxlength={64}
          check={(t) => (/^[-_A-Za-z0-9]{0,64}$/.test(t.trim()) ? null : 'Letters, digits, - and _ only')}
          supporting="Anyone who knows the topic can read it on a public server"
          onsave={(t) => void putNtfy({ config: { topic: t.trim() } })}
        />
      </div>
      <div class="st-grid">
        <TextField
          label="Access token"
          type="password"
          autocomplete="off"
          value=""
          placeholder={c.config.hasToken ? '••••••••' : undefined}
          supporting={c.config.hasToken ? 'Saved. Type a new one to replace it.' : 'Only for a server that needs one'}
          onsave={(t) => t.trim() && void putNtfy({ config: { token: t.trim() } })}
        />
        {#if c.config.hasToken}
          <div class="st-line"><Button variant="text" small onclick={() => void putNtfy({ config: { token: null } })}>Remove token</Button></div>
        {/if}
      </div>
      <div class="st-group" role="group" aria-labelledby="nt-pm-{uid}">
        <span class="st-cap" id="nt-pm-{uid}">ntfy priority</span>
        <p class="st-hint">The ntfy priority each task priority is sent with.</p>
        <div class="st-grid st-four">
          {#each PRIORITIES as { p, label } (p)}
            <Select label={label} value={String(c.config.priorityMap[p])} options={NTFY_LEVELS} onchange={(v) => setPriority(p, v)} />
          {/each}
        </div>
      </div>
      <div class="st-toggle">
        <span class="st-cap" id="nt-on-{uid}">Send to ntfy</span>
        <p class="st-hint">{c.config.topic ? `Alarms and at-ETA notifications go to ${c.config.topic}.` : 'Set a topic first.'}</p>
        <Switch
          checked={c.enabled}
          labelledby="nt-on-{uid}"
          disabled={!c.config.topic && !c.enabled}
          onchange={(enabled) => void putNtfy({ enabled })}
        />
      </div>
      <div>
        <Button variant="outlined" icon="send" small disabled={!c.config.topic || testing} onclick={() => void testNtfy()}>Send test</Button>
      </div>
    {:else if loadFailed}
      <p class="st-hint err">Couldn’t load the ntfy settings.</p>
    {/if}
  </div>

  <div class="st-block">
    <h3>Quiet hours</h3>
    <p class="st-hint">Inside these hours ntfy and browser notifications stay silent, and so does the chime. The app still shows them.</p>
    <div class="st-toggle">
      <span class="st-cap" id="nt-qh-{uid}">Quiet hours</span>
      <p class="st-hint">{quiet.enabled ? `From ${quiet.start} to ${quiet.end}, every day.` : 'Off'}</p>
      <Switch checked={quiet.enabled} labelledby="nt-qh-{uid}" onchange={(enabled) => void saveSettings(app, { quietHours: { enabled } })} />
    </div>
    <div class="st-grid st-times">
      <TextField
        label="From"
        value={quiet.start}
        inputmode="numeric"
        supporting="24-hour time, such as 22:00"
        check={(t) => (timeOfDay(t) ? null : 'A time such as 22:00')}
        onsave={(t) => void saveSettings(app, { quietHours: { start: timeOfDay(t)! } })}
      />
      <TextField
        label="Until"
        value={quiet.end}
        inputmode="numeric"
        supporting="Past midnight is fine, such as 08:00"
        check={(t) => (timeOfDay(t) ? null : 'A time such as 08:00')}
        onsave={(t) => void saveSettings(app, { quietHours: { end: timeOfDay(t)! } })}
      />
    </div>
    <div class="st-toggle">
      <span class="st-cap" id="nt-au-{uid}">Urgent tasks still notify</span>
      <p class="st-hint">An Urgent task’s notifications get through quiet hours.</p>
      <Switch
        checked={quiet.allowUrgent}
        labelledby="nt-au-{uid}"
        onchange={(allowUrgent) => void saveSettings(app, { quietHours: { allowUrgent } })}
      />
    </div>
  </div>
</section>

<style>
  .st-narrow-dur {
    max-width: 360px;
  }

  .st-four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .st-times {
    max-width: 480px;
  }

  .st-range {
    flex: 1 1 200px;
    max-width: 320px;
    accent-color: var(--md-sys-color-primary);
  }

  .st-num {
    min-width: 4ch;
    font-variant-numeric: tabular-nums;
  }

  .st-status {
    margin: 0;
    padding: 10px 14px;
    border-radius: var(--shape-md);
    background: var(--md-sys-color-surface-container);
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
  }

  .st-status.err {
    background: var(--due-bg);
    color: var(--due-fg);
  }
</style>
