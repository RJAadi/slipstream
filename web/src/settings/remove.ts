/**
 * Deleting a sector, field or template from Settings: first count the tasks
 * it touches when that matters (every scope, the archive and trash too), ask
 * in words that give the count, then delete it, take it off the screen and
 * say so. A refusal is said in the snackbar.
 */

import type { Id, Task } from '@slipstream/shared';
import { api } from '../lib/api.ts';
import type { AppState } from '../lib/state.svelte.ts';
import { errorWords } from '../card/edits.ts';
import { confirms } from '../ui/confirm.svelte.ts';

export type Removable = 'sector' | 'field' | 'template';

export interface RemoveOptions {
  /** The tasks it touches; how many there are goes to `message`. Left out, nothing is counted. */
  uses?: (task: Task) => boolean;
  /** What the question says, given that count (0 when nothing is counted). */
  message: (uses: number) => string;
}

function removeApi(entity: Removable): (id: Id) => Promise<unknown> {
  switch (entity) {
    case 'sector':
      return api.sectors.delete;
    case 'field':
      return api.fields.delete;
    case 'template':
      return api.templates.delete;
  }
}

/** Ask, then delete `row` (named `name`); whether it was deleted. */
export async function askAndRemove(app: AppState, entity: Removable, row: { id: Id }, name: string, options: RemoveOptions): Promise<boolean> {
  let uses = 0;
  if (options.uses) {
    try {
      uses = (await api.tasks.list({ scope: 'all' })).filter(options.uses).length;
    } catch {
      app.toast('Couldn’t count the tasks that use it');
      return false;
    }
  }
  const ok = await confirms.ask({ title: `Delete ${name}?`, message: options.message(uses), confirmLabel: `Delete ${entity}`, danger: true });
  if (!ok) return false;
  try {
    await removeApi(entity)(row.id);
    app.apply({ type: 'delete', entity, id: row.id });
    app.toast([{ strong: name }, ' deleted']);
    return true;
  } catch (error) {
    app.toast(errorWords(error, `Couldn’t delete the ${entity}`));
    return false;
  }
}
