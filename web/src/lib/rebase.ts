/**
 * Edits that can be replayed onto a newer copy of a task.
 *
 * An edit is made against the task as it is on screen, but it may reach the
 * server only after another tab (or the edit's own echo) has changed the task.
 * The whole-field values `values` and `checklist` are therefore recorded as the
 * changes the edit made, by key and by item, and replayed onto whatever copy is
 * current: a change elsewhere to another key or item survives.
 */

import type { Task } from '@slipstream/shared';

type Item = Task['checklist'][number];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** A plain copy (task fields are JSON; this also unwraps reactive proxies). */
const copy = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** The custom values the edit set and removed, applied onto any copy. */
function valuesChange(before: Task['values'], after: Task['values']): (values: Task['values']) => Task['values'] {
  const set = Object.entries(copy(after)).filter(([k, v]) => !(k in before) || !same(before[k], v));
  const removed = Object.keys(before).filter((k) => !(k in after));
  return (values) => {
    const out = { ...values };
    for (const [k, v] of set) out[k] = v;
    for (const k of removed) delete out[k];
    return out;
  };
}

/** The checklist items the edit added, changed, removed and moved, applied by item id. */
function checklistChange(before: Item[], after: Item[]): (list: Item[]) => Item[] {
  const was = new Map(before.map((i) => [i.id, i]));
  const now = new Set(after.map((i) => i.id));
  const removed = new Set(before.filter((i) => !now.has(i.id)).map((i) => i.id));
  const changed = new Map(after.filter((i) => was.has(i.id) && !same(was.get(i.id), i)).map((i) => [i.id, copy(i)]));
  const added = after
    .map((i, n) => ({ item: i, after: n > 0 ? after[n - 1].id : null }))
    .filter(({ item }) => !was.has(item.id));
  const kept = after.filter((i) => was.has(i.id)).map((i) => i.id);
  const order = new Map(kept.map((id, n) => [id, n]));
  const moved = !same(
    kept,
    before.filter((i) => now.has(i.id)).map((i) => i.id)
  );

  return (list) => {
    let out = list.filter((i) => !removed.has(i.id)).map((i) => ({ ...(changed.get(i.id) ?? i) }));
    if (moved) {
      // The edit's order for the items it knew; items added elsewhere follow
      const known = out.filter((i) => order.has(i.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
      out = [...known, ...out.filter((i) => !order.has(i.id))];
    }
    for (const { item, after: prev } of added) {
      if (out.some((i) => i.id === item.id)) continue;
      const at = prev === null ? 0 : out.findIndex((i) => i.id === prev) + 1 || out.length;
      out.splice(at, 0, { ...item });
    }
    return out;
  };
}

/**
 * The change `fields` makes to `before`, as a function that applies it to any
 * copy of the task: plain fields are set; custom values and checklist items are
 * replayed key by key and item by item.
 */
export function taskChange(before: Task, fields: Partial<Task>): (t: Task) => void {
  const values = fields.values ? valuesChange(before.values, fields.values) : null;
  const checklist = fields.checklist ? checklistChange(before.checklist, fields.checklist) : null;
  const { values: _v, checklist: _c, ...plain } = fields;
  return (t) => {
    Object.assign(t, copy(plain));
    if (values) t.values = values(t.values);
    if (checklist) t.checklist = checklist(t.checklist);
  };
}
