/**
 * How Settings saves: every edit goes out as it is made (on blur, change or
 * toggle) through `AppState.patchCatalog` — shown at once, a versioned PATCH,
 * refreshed on a 409 — and a refusal is said in the snackbar.
 */

import type { Id } from '@slipstream/shared';
import { errorWords } from '../card/edits.ts';
import type { AppState, CatalogEntity, CatalogRowOf } from '../lib/state.svelte.ts';

/** Save a change to a row; whether it was saved (a refusal is said in the snackbar). */
export function saveRow<E extends CatalogEntity>(
  app: AppState,
  entity: E,
  id: Id,
  patch: Partial<CatalogRowOf<E>>,
  words: (error: unknown) => string = (error) => errorWords(error)
): Promise<boolean> {
  return app.patchCatalog(entity, id, patch).catch((error) => {
    app.toast(words(error));
    return false;
  });
}

/** A name field's check (TextField `check`): "A board needs a name" while it's empty. */
export function nameRequired(what: string): (text: string) => string | null {
  return (text) => (text.trim() ? null : `${what} needs a name`);
}

/** Save a row's new name (a name field checked with nameRequired): trimmed, and only when it changed. */
export function saveName<E extends CatalogEntity>(app: AppState, entity: E, row: CatalogRowOf<E>, text: string): void {
  const key = entity === 'field' ? 'label' : 'name';
  const name = text.trim();
  if (name && name !== (row as unknown as Record<string, unknown>)[key]) {
    void saveRow(app, entity, row.id, { [key]: name } as Partial<CatalogRowOf<E>>);
  }
}

/** The position after every row's, for a new one at the end. */
export function nextPosition(rows: { position: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, row.position), -1) + 1;
}

/** An id for a select option (also off a secure context, where randomUUID is missing). */
export function newOptionId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** "1 task" or "3 tasks". */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
