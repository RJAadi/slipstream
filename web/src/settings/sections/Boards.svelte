<!--
  Settings → Boards: every board in order (drag or arrow keys to reorder), each
  opening into its editor: name and code, main or standby, sort, the fields on
  its card (in order) and on its strips (up to three, from the card's), its
  own due-soon window, landed linger and notify at ETA, and delete.
-->
<script lang="ts">
  import type { Board, Id, SortMode } from '@slipstream/shared';
  import { api } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import type { TimeStore } from '../../lib/time.svelte.ts';
  import { LINK_FACE_ID, MAX_FACE_FIELDS, resolveField } from '../../board/face.ts';
  import { SORT_LABELS } from '../../board/sort.ts';
  import { errorWords } from '../../card/edits.ts';
  import Button from '../../ui/Button.svelte';
  import Icon from '../../ui/Icon.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import Menu, { type MenuEntry } from '../../ui/Menu.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import TextField from '../../ui/TextField.svelte';
  import BoardDelete from '../BoardDelete.svelte';
  import DefaultOr from '../DefaultOr.svelte';
  import ReorderList from '../ReorderList.svelte';
  import { cardFieldChoices, faceFieldChoices, withoutCardField, type FieldChoice } from '../boardFields.ts';
  import { TYPE_ICONS, TYPE_LABELS } from '../fieldTypes.ts';
  import { count, nextPosition, saveRow } from '../save.ts';

  interface Props {
    state: AppState;
    time: TimeStore;
    reduced: boolean;
  }

  let { state: app, time, reduced }: Props = $props();

  const SORT_ORDER: SortMode[] = ['eta', 'priority', 'blend', 'manual'];
  const MIN = 60_000;
  const HOUR = 60 * MIN;

  const boards = $derived([...app.boards].sort((a, b) => a.position - b.position));
  let open = $state<Id | null>(null);
  let deleting = $state<Id | null>(null);
  const deletingBoard = $derived(app.boards.find((b) => b.id === deleting) ?? null);
  let picker = $state<{ kind: 'card' | 'face'; board: Id; anchor: HTMLElement } | null>(null);
  // Kept after the menu closes: it reads its props once more as it goes
  let pickerOpen = $state(false);
  let nameError = $state<Record<Id, string>>({});

  const save = (board: Board, patch: Partial<Board>) => saveRow(app, 'board', board.id, patch);

  const live = (id: Id) => app.tasks.filter((t) => t.boardId === id && !t.archivedAt && !t.trashedAt).length;

  function rename(board: Board, text: string) {
    const name = text.trim();
    if (!name) {
      nameError[board.id] = 'A board needs a name';
      return;
    }
    delete nameError[board.id];
    if (name !== board.name) void save(board, { name });
  }

  function sort(board: Board, mode: SortMode) {
    if (mode === board.sortMode) return;
    if (mode === 'manual') {
      // Manual starts from the order the board shows now, as the board's own sort chip does
      void app.setManualOrder(board.id, app.boardView(board.id, time.now).active.map((t) => t.id));
      return;
    }
    void save(board, { sortMode: mode });
  }

  /** What a card or strip entry stands for; a field turned off says so. */
  function entry(id: Id): FieldChoice & { off: boolean } {
    if (id === LINK_FACE_ID) return { id, label: 'Link', type: 'link', off: false };
    const field = resolveField(id, app.fieldsById);
    return field ? { id, label: field.label, type: field.type, off: !field.enabled } : { id, label: 'Removed field', type: 'text', off: true };
  }

  async function create() {
    const builtin = (key: string) => app.fields.find((f) => f.builtin && f.key === key)?.id ?? `builtin:${key}`;
    // A new board lists the fields the first boards start with
    const cardFields = ['priority', 'checklist', 'link', 'alarms', 'notes', 'progress', 'time_tracked'].map((k) =>
      k === 'link' ? LINK_FACE_ID : builtin(k)
    );
    const faceFields = ['checklist', 'progress', 'link'].map((k) => (k === 'link' ? LINK_FACE_ID : builtin(k)));
    try {
      const board = await api.boards.create({
        name: 'New board',
        placement: 'main',
        sortMode: 'eta',
        position: nextPosition(app.boards),
        cardFields,
        faceFields,
      });
      app.apply({ type: 'upsert', entity: 'board', data: board });
      open = board.id;
      app.toast('Board added');
    } catch (error) {
      app.toast(errorWords(error, 'Couldn’t add the board'));
    }
  }

  function openPicker(kind: 'card' | 'face', board: Id, e: MouseEvent) {
    picker = { kind, board, anchor: e.currentTarget as HTMLElement };
    pickerOpen = true;
  }

  const pickerEntries = $derived.by<MenuEntry[]>(() => {
    if (!picker || !pickerOpen) return [];
    const board = app.boards.find((b) => b.id === picker!.board);
    if (!board) return [];
    const { kind } = picker;
    const choices = kind === 'card' ? cardFieldChoices(board, app.fieldsById) : faceFieldChoices(board, app.fieldsById);
    if (!choices.length) return [{ kind: 'note', text: kind === 'card' ? 'The card lists every field' : 'No more card fields can show on a strip' }];
    return choices.map(
      (c): MenuEntry => ({
        kind: 'item',
        label: c.label,
        icon: TYPE_ICONS[c.type],
        onselect: () =>
          void save(board, kind === 'card' ? { cardFields: [...board.cardFields, c.id] } : { faceFields: [...board.faceFields, c.id] }),
      })
    );
  });
</script>

<section class="st-section" aria-labelledby="st-h-boards">
  <div class="st-head">
    <h2 id="st-h-boards">Boards</h2>
    <p>Main boards sit side by side; standby boards wait in the row below. Drag a board to change the order.</p>
    <Button variant="tonal" icon="add" onclick={create}>New board</Button>
  </div>

  <ReorderList items={boards} label="Boards" name={(b) => b.name} {reduced} onreorder={(ids) => void app.reorderCatalog('board', ids)}>
    {#snippet row(board)}
      <button
        type="button"
        class="st-row sl"
        aria-expanded={open === board.id}
        aria-controls="st-board-{board.id}"
        onclick={() => (open = open === board.id ? null : board.id)}
      >
        <span class="st-lead"><Icon name="view_kanban" size={22} /></span>
        <span class="st-text">
          <span class="st-title"><span>{board.name}</span>{#if board.code}<span class="st-code">{board.code}</span>{/if}</span>
          <span class="st-sub">{SORT_LABELS[board.sortMode]} · {count(live(board.id), 'task')}</span>
        </span>
        <span class="st-tag">{board.placement === 'main' ? 'Main' : 'Standby'}</span>
        <span class="st-chev"><Icon name="keyboard_arrow_down" size={24} /></span>
      </button>

      {#if open === board.id}
        <div class="st-editor" id="st-board-{board.id}">
          <div class="st-grid">
            <TextField label="Name" value={board.name} error={nameError[board.id] ?? null} onsave={(t) => rename(board, t)} />
            <TextField
              label="Code"
              value={board.code ?? ''}
              maxlength={6}
              supporting="A short tag beside the name, such as OPS"
              onsave={(t) => void save(board, { code: t.trim() || null })}
            />
          </div>

          <div class="st-grid">
            <div class="st-group">
              <span class="st-cap">Shows on</span>
              <Segmented
                label="{board.name} shows on"
                options={[
                  { value: 'main', label: 'Main' },
                  { value: 'standby', label: 'Standby' },
                ]}
                value={board.placement}
                onchange={(placement) => placement !== board.placement && void save(board, { placement })}
              />
            </div>
          </div>

          <div class="st-group">
            <span class="st-cap">Sort</span>
            <Segmented
              label="Sort {board.name}"
              options={SORT_ORDER.map((m) => ({ value: m, label: SORT_LABELS[m] }))}
              value={board.sortMode}
              onchange={(mode) => sort(board, mode)}
            />
            <p class="st-hint">Pinned tasks stay on top. Manual starts from the order the board shows now.</p>
          </div>

          <div class="st-group st-sublist">
            <span class="st-cap">On the strip</span>
            <p class="st-hint">Up to {MAX_FACE_FIELDS} of the card’s fields show on each task’s strip, when the task has a value.</p>
            {#if board.faceFields.length}
              <ReorderList
                dense
                items={board.faceFields.map(entry)}
                label="On the strip of {board.name}"
                name={(e) => e.label}
                {reduced}
                onreorder={(ids) => void save(board, { faceFields: ids })}
              >
                {#snippet row(e)}
                  <div class="st-subrow">
                    <span class="st-title"><span>{e.label}</span>{#if e.off}<span class="st-tag">Off</span>{/if}</span>
                    <IconButton
                      size="sm"
                      icon="close"
                      ariaLabel="Take {e.label} off the strip"
                      onclick={() => void save(board, { faceFields: board.faceFields.filter((f) => f !== e.id) })}
                    />
                  </div>
                {/snippet}
              </ReorderList>
            {/if}
            <div>
              <Button
                variant="text"
                icon="add"
                small
                disabled={board.faceFields.length >= MAX_FACE_FIELDS}
                onclick={(e) => openPicker('face', board.id, e)}
              >
                Add to the strip
              </Button>
            </div>
          </div>

          <div class="st-group st-sublist">
            <span class="st-cap">On the card</span>
            <p class="st-hint">The fields a task’s card offers, in this order.</p>
            {#if board.cardFields.length}
              <ReorderList
                dense
                items={board.cardFields.map(entry)}
                label="On the card of {board.name}"
                name={(e) => e.label}
                {reduced}
                onreorder={(ids) => void save(board, { cardFields: ids })}
              >
                {#snippet row(e)}
                  <div class="st-subrow">
                    <span class="st-title">
                      <Icon name={TYPE_ICONS[e.type]} size={18} />
                      <span>{e.label}</span>
                      {#if TYPE_LABELS[e.type] !== e.label}<span class="st-sub">{TYPE_LABELS[e.type]}</span>{/if}
                      {#if e.off}<span class="st-tag">Off</span>{/if}
                    </span>
                    <IconButton size="sm" icon="close" ariaLabel="Take {e.label} off the card" onclick={() => void save(board, withoutCardField(board, e.id))} />
                  </div>
                {/snippet}
              </ReorderList>
            {/if}
            <div>
              <Button variant="text" icon="add" small onclick={(e) => openPicker('card', board.id, e)}>
                Add a field
              </Button>
            </div>
          </div>

          <DefaultOr
            label="Due soon"
            hint="How long before its ETA a task shows as due soon."
            value={board.dueSoonWindowMs}
            fallback={app.settings.attention.dueSoonWindowMs}
            presets={[5 * MIN, 15 * MIN, 30 * MIN, HOUR]}
            onchange={(ms) => void save(board, { dueSoonWindowMs: ms })}
          />
          <DefaultOr
            label="Landed tasks stay"
            hint="How long a landed task stays on the board before it goes to the archive."
            value={board.landedLingerMs}
            fallback={app.settings.cleanup.landedLingerMs}
            presets={[30 * MIN, HOUR, 2 * HOUR, 8 * HOUR, 24 * HOUR]}
            onchange={(ms) => void save(board, { landedLingerMs: ms })}
          />
          <div class="st-group">
            <span class="st-cap">Notify at ETA</span>
            <p class="st-hint">Whether a task on this board sends a notification when its ETA comes.</p>
            <Segmented
              label="Notify at ETA"
              options={[
                { value: null, label: `Use default (${app.settings.attention.notifyAtEta ? 'On' : 'Off'})` },
                { value: true, label: 'On' },
                { value: false, label: 'Off' },
              ]}
              value={board.notifyAtEta}
              onchange={(v) => v !== board.notifyAtEta && void save(board, { notifyAtEta: v })}
            />
          </div>

          <div class="st-actions">
            <span></span>
            <Button variant="danger" icon="delete" onclick={() => (deleting = board.id)}>Delete board…</Button>
          </div>
        </div>
      {/if}
    {/snippet}
  </ReorderList>
</section>

{#if picker && pickerOpen}
  <Menu
    anchor={picker.anchor}
    entries={pickerEntries}
    label={picker.kind === 'card' ? 'Add a field to the card' : 'Add a field to the strip'}
    {reduced}
    onclose={() => (pickerOpen = false)}
  />
{/if}

{#if deletingBoard}
  {#key deletingBoard.id}
    <BoardDelete state={app} board={deletingBoard} {reduced} onclose={() => (deleting = null)} />
  {/key}
{/if}
