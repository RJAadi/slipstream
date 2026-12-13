<!--
  Settings → Notifications → ntfy: the server, topic and write-only access
  token, the ntfy priority each task priority goes with, the switch that
  sends to it, and a test. Each saves as it is changed, one save after
  another; a save that meets a newer version fetches the channel again.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { Priority } from '@slipstream/shared';
  import { api, ApiError, type NtfyChannel, type NtfyPut } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { errorWords } from '../../card/edits.ts';
  import Button from '../../ui/Button.svelte';
  import Select from '../../ui/Select.svelte';
  import Switch from '../../ui/Switch.svelte';
  import TextField from '../../ui/TextField.svelte';

  interface Props {
    state: AppState;
    /** The task priorities, low first, with their names. */
    priorities: { p: Priority; label: string }[];
  }

  let { state: app, priorities }: Props = $props();

  const NTFY_LEVELS = [
    { value: '1', label: '1 · Min' },
    { value: '2', label: '2 · Low' },
    { value: '3', label: '3 · Default' },
    { value: '4', label: '4 · High' },
    { value: '5', label: '5 · Max' },
  ];

  const uid = $props.id();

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
        supporting={c.config.hasToken ? 'Saved. Type a new one to replace it; a new server removes it.' : 'Only for a server that needs one'}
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
        {#each priorities as { p, label } (p)}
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

<style>
  .st-four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
</style>
