<!--
  Settings → Cleanup rules: how long a landed task stays on its board before
  it goes to the archive, when the archive moves to the trash, when the trash
  is deleted, and how long the notification log is kept; cleanup runs daily at
  the set time. "Clean up now" counts what it would do and asks first.
-->
<script lang="ts">
  import type { CleanupCounts } from '@slipstream/shared';
  import { api } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import { errorWords } from '../../card/edits.ts';
  import Button from '../../ui/Button.svelte';
  import DurationInput from '../../ui/DurationInput.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import TextField from '../../ui/TextField.svelte';
  import { confirms } from '../../ui/confirm.svelte.ts';
  import { count, saveSettings, timeOfDay, wholeNumber } from '../save.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const MAX_DAYS = 3650;

  const uid = $props.id();
  const cleanup = $derived(app.settings.cleanup);
  const days = (ms: number) => String(Math.max(1, Math.round(ms / DAY)));
  const daysCheck = wholeNumber(1, MAX_DAYS, 'days');

  let busy = $state(false);

  function what(c: CleanupCounts): string[] {
    const lines: string[] = [];
    if (c.archivedToTrash) lines.push(`${count(c.archivedToTrash, 'task')} from the archive go to the trash.`);
    if (c.deleted) lines.push(`${count(c.deleted, 'task')} in the trash ${c.deleted === 1 ? 'is' : 'are'} deleted for good.`);
    if (c.notificationsDeleted) lines.push(`${count(c.notificationsDeleted, 'old notification')} ${c.notificationsDeleted === 1 ? 'is' : 'are'} cleared from the log.`);
    return lines;
  }

  async function cleanUpNow() {
    busy = true;
    try {
      const preview = await api.cleanup.run(true);
      const lines = what(preview);
      if (!lines.length) {
        app.toast('Nothing to clean up right now');
        return;
      }
      const ok = await confirms.ask({ title: 'Clean up now?', message: lines.join(' '), confirmLabel: 'Clean up now', danger: true });
      if (!ok) return;
      const done = await api.cleanup.run(false);
      const n = done.archivedToTrash + done.deleted + done.notificationsDeleted;
      app.toast(n ? `Cleaned up: ${what(done).join(' ')}` : 'Nothing to clean up right now', { ms: 6000 });
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t clean up'));
    } finally {
      busy = false;
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-cleanup">
  <div class="st-head">
    <h2 id="st-h-cleanup">Cleanup rules</h2>
    <p>Landed tasks leave the boards for the archive, the archive empties into the trash, and the trash empties for good.</p>
    <Button variant="tonal" icon="cleaning_services" disabled={busy} onclick={() => void cleanUpNow()}>Clean up now</Button>
  </div>

  <div class="st-block">
    <div class="st-group" role="group" aria-labelledby="cl-ln-{uid}">
      <span class="st-cap" id="cl-ln-{uid}">Landed tasks stay on the board for</span>
      <p class="st-hint">Then they go to the archive. A board can set its own.</p>
      <div class="cl-dur">
        <DurationInput
          label="Landed tasks stay on the board for"
          value={cleanup.landedLingerMs}
          presets={[30 * 60_000, HOUR, 2 * HOUR, 8 * HOUR, DAY]}
          onchange={(ms) => ms && void saveSettings(app, { cleanup: { landedLingerMs: ms } })}
        />
      </div>
    </div>

    <div class="st-group" role="group" aria-labelledby="cl-at-{uid}">
      <span class="st-cap" id="cl-at-{uid}">Archived tasks go to the trash</span>
      <Segmented
        label="Archived tasks go to the trash"
        options={[
          { value: true, label: 'After a while' },
          { value: false, label: 'Never' },
        ]}
        value={cleanup.archiveToTrashMs !== null}
        onchange={(after) => void saveSettings(app, { cleanup: { archiveToTrashMs: after ? 90 * DAY : null } })}
      />
      {#if cleanup.archiveToTrashMs !== null}
        <div class="st-narrow">
          <TextField
            label="Days"
            type="number"
            inputmode="numeric"
            value={days(cleanup.archiveToTrashMs)}
            check={daysCheck}
            onsave={(t) => void saveSettings(app, { cleanup: { archiveToTrashMs: Number(t) * DAY } })}
          />
        </div>
      {/if}
    </div>

    <div class="cl-rules">
      <div class="st-group" role="group" aria-labelledby="cl-td-{uid}">
        <span class="st-cap" id="cl-td-{uid}">The trash is deleted after</span>
        <p class="st-hint">Counted from when a task went in.</p>
        <div class="st-narrow">
          <TextField
            label="Days"
            type="number"
            inputmode="numeric"
            value={days(cleanup.trashDeleteMs)}
            check={daysCheck}
            onsave={(t) => void saveSettings(app, { cleanup: { trashDeleteMs: Number(t) * DAY } })}
          />
        </div>
      </div>
      <div class="st-group" role="group" aria-labelledby="cl-nl-{uid}">
        <span class="st-cap" id="cl-nl-{uid}">The notification log keeps</span>
        <p class="st-hint">Older notifications are cleared from it.</p>
        <div class="st-narrow">
          <TextField
            label="Days"
            type="number"
            inputmode="numeric"
            value={days(cleanup.notificationRetentionMs)}
            check={daysCheck}
            onsave={(t) => void saveSettings(app, { cleanup: { notificationRetentionMs: Number(t) * DAY } })}
          />
        </div>
      </div>
      <div class="st-group" role="group" aria-labelledby="cl-da-{uid}">
        <span class="st-cap" id="cl-da-{uid}">Cleanup runs every day at</span>
        <p class="st-hint">24-hour time, such as 03:00.</p>
        <div class="st-narrow">
          <TextField
            label="Time"
            value={cleanup.dailyAt}
            inputmode="numeric"
            check={(t) => (timeOfDay(t) ? null : 'A time such as 03:00')}
            onsave={(t) => void saveSettings(app, { cleanup: { dailyAt: timeOfDay(t)! } })}
          />
        </div>
      </div>
    </div>
  </div>
</section>

<style>
  .cl-dur {
    max-width: 520px;
  }

  .cl-rules {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
  }

  /* The fields line up along the bottom, whatever their hints' length */
  .cl-rules .st-narrow {
    margin-top: auto;
  }
</style>
