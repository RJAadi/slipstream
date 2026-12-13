<!--
  Settings → Backup & restore: the schedule, how many backups are kept, and
  whether they hold secrets; "Back up now"; the list, each to download,
  restore or delete; and restoring an uploaded file. A restore replaces all
  data after the server takes a safety backup, so it asks first; then the app
  loads the restored data (or goes to Login when the restore signs it out).
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { BackupEntry } from '@slipstream/shared';
  import { api } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { clockOpts } from '../../board/when.ts';
  import { errorWords } from '../../card/edits.ts';
  import { dayAndTime } from '../../card/format.ts';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Switch from '../../ui/Switch.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { confirms } from '../../ui/confirm.svelte.ts';
  import { restoreAndReload } from '../restore.ts';
  import { count, saveSettings, sizeWords, timeOfDay, wholeNumber } from '../save.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  const MAX_KEPT = 365;
  const REPLACES = 'It replaces all data; a safety backup is taken first.';

  const uid = $props.id();
  const backup = $derived(app.settings.backup);
  const clock = $derived(clockOpts(app.settings));

  let list = $state<BackupEntry[] | null>(null);
  let loadFailed = $state(false);
  let busy = $state(false);
  let fileInput = $state<HTMLInputElement>();

  async function load() {
    try {
      list = await api.backups.list();
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }

  onMount(() => void load());

  async function backUpNow() {
    busy = true;
    try {
      const made = await api.backups.create();
      app.toast(['Backed up to ', { strong: made.name }]);
      await load();
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t back up'));
    } finally {
      busy = false;
    }
  }

  async function remove(entry: BackupEntry) {
    const ok = await confirms.ask({
      title: 'Delete this backup?',
      message: [{ strong: entry.name }, ' is deleted from the server for good.'],
      confirmLabel: 'Delete backup',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.backups.remove(entry.name);
      app.toast(['Deleted ', { strong: entry.name }]);
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t delete the backup'));
    }
    await load();
  }

  async function restore(entry: BackupEntry) {
    const ok = await confirms.ask({
      title: 'Restore this backup?',
      message: [`Restore `, { strong: entry.name }, ` (${when(entry)}). ${REPLACES}`],
      confirmLabel: 'Restore backup',
      danger: true,
    });
    if (!ok) return;
    busy = true;
    await restoreAndReload(app, () => api.backups.restore({ name: entry.name }));
    busy = false;
  }

  async function restoreFile(file: File) {
    const ok = await confirms.ask({
      title: 'Restore from this file?',
      message: [`Restore `, { strong: file.name }, `. ${REPLACES}`],
      confirmLabel: 'Restore file',
      danger: true,
    });
    if (!ok) return;
    busy = true;
    let text: string;
    try {
      text = await file.text();
    } catch {
      app.toast('Couldn’t read that file');
      busy = false;
      return;
    }
    await restoreAndReload(app, () => api.backups.restoreFile(text));
    busy = false;
  }

  function picked(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void restoreFile(file);
  }

  const when = (entry: BackupEntry) => dayAndTime(Date.parse(entry.createdAt), Date.now(), clock);
</script>

<section class="st-section" aria-labelledby="st-h-backup">
  <div class="st-head">
    <h2 id="st-h-backup">Backup & restore</h2>
    <p>A backup is one JSON file of everything: boards, tasks, settings and, if you choose, secrets. They are kept on the server, in the data directory.</p>
    <Button variant="filled" icon="backup" disabled={busy} onclick={() => void backUpNow()}>Back up now</Button>
  </div>

  <div class="st-block">
    <h3>Schedule</h3>
    <div class="st-group" role="group" aria-labelledby="bk-sc-{uid}">
      <span class="st-cap" id="bk-sc-{uid}">Back up</span>
      <Segmented
        label="Back up"
        options={[
          { value: 'off', label: 'Off' },
          { value: 'daily', label: 'Every day' },
          { value: 'weekly', label: 'Every week' },
        ]}
        value={backup.schedule}
        onchange={(schedule) => void saveSettings(app, { backup: { schedule } })}
      />
      {#if backup.schedule === 'weekly'}
        <p class="st-hint">On the first day of the week ({app.settings.display.weekStart === 0 ? 'Sunday' : 'Monday'}).</p>
      {/if}
    </div>
    <div class="st-grid">
      <div class="st-narrow">
        <TextField
          label="At"
          value={backup.at}
          inputmode="numeric"
          supporting="24-hour time, such as 03:00"
          check={(t) => (timeOfDay(t) ? null : 'A time such as 03:00')}
          onsave={(t) => void saveSettings(app, { backup: { at: timeOfDay(t)! } })}
        />
      </div>
      <div class="st-narrow">
        <TextField
          label="Backups kept"
          type="number"
          inputmode="numeric"
          value={String(backup.retention)}
          check={wholeNumber(1, MAX_KEPT, 'backups')}
          supporting="Keeps the newest {count(backup.retention, 'backup')}; older ones are deleted"
          onsave={(t) => void saveSettings(app, { backup: { retention: Number(t) } })}
        />
      </div>
    </div>
    <div class="st-toggle">
      <span class="st-cap" id="bk-se-{uid}">Include secrets</span>
      <p class="st-hint" id="bk-se-h-{uid}">
        The passcode and the ntfy token go in the backup too. Restoring one with secrets signs every browser out.
      </p>
      <Switch
        checked={backup.includeSecrets}
        labelledby="bk-se-{uid}"
        describedby="bk-se-h-{uid}"
        onchange={(includeSecrets) => void saveSettings(app, { backup: { includeSecrets } })}
      />
    </div>
  </div>

  <div class="st-block">
    <h3>Backups</h3>
    {#if list === null}
      {#if loadFailed}<p class="st-hint err">Couldn’t load the backups.</p>{/if}
    {:else if list.length === 0}
      <p class="st-empty">No backups yet. Back up now, or turn on a schedule.</p>
    {:else}
      <ul class="st-plain-list bk-list">
        {#each list as entry (entry.name)}
          <li>
            <Icon name="description" size={20} />
            <span class="bk-text">
              <span class="bk-name">{entry.name}</span>
              <span class="st-hint">{when(entry)} · {sizeWords(entry.size)}</span>
            </span>
            <Button variant="text" icon="download" small href={api.backups.downloadUrl(entry.name)} download={entry.name}>Download</Button>
            <Button variant="text" icon="settings_backup_restore" small disabled={busy} onclick={() => void restore(entry)}>Restore</Button>
            <Button variant="text" icon="delete" small disabled={busy} onclick={() => void remove(entry)}>Delete</Button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <div class="st-block">
    <h3>Restore from a file</h3>
    <p class="st-hint">A backup downloaded from this or another Slipstream. {REPLACES}</p>
    <div>
      <input bind:this={fileInput} class="bk-file" type="file" accept=".json,application/json" onchange={picked} tabindex="-1" aria-hidden="true" />
      <Button variant="outlined" icon="upload" disabled={busy} onclick={() => fileInput?.click()}>Choose a backup file…</Button>
    </div>
  </div>
</section>

<style>
  .bk-list > li {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--md-sys-color-on-surface-variant);
  }

  .bk-text {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    margin-left: 4px;
  }

  .bk-name {
    overflow: hidden;
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-on-surface);
    white-space: nowrap;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }

  .bk-file {
    display: none;
  }
</style>
