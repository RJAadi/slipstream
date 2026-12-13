/**
 * Search: what a query finds a task by. The web filters its loaded tasks with
 * it (the strips it dims and rings, the results' On boards group) and the
 * server its archive and trash (`GET /api/tasks?q=`), so both find the same.
 */

import type { FieldDef, FieldType, Sector, Task } from './types.ts';

export interface FilterContext {
  sectors: readonly Sector[];
  fields: readonly FieldDef[];
}

/** Field types whose values are text a person typed (dates, times and numbers aren't searched). */
const TEXT_TYPES: ReadonlySet<FieldType> = new Set(['text', 'longtext', 'url']);

/** The words a task can be found by, lower-cased: title, notes, sector name, text values and option labels. */
function haystack(task: Task, sectors: ReadonlyMap<string, Sector>, fields: ReadonlyMap<string, FieldDef>): string {
  const words: string[] = [task.title];
  if (task.notes) words.push(task.notes);
  const sector = task.sectorId ? sectors.get(task.sectorId) : undefined;
  if (sector) words.push(sector.name);

  for (const [fieldId, value] of Object.entries(task.values)) {
    const field = fields.get(fieldId);
    if (!field) continue;
    const label = (id: unknown) => field.config.options?.find((o) => o.id === id)?.label;
    if (field.type === 'select') {
      words.push(label(value) ?? '');
    } else if (field.type === 'multiselect' && Array.isArray(value)) {
      for (const id of value) words.push(label(id) ?? '');
    } else if (TEXT_TYPES.has(field.type) && typeof value === 'string') {
      words.push(value);
    }
  }
  return words.join(' ').toLowerCase();
}

/**
 * The tasks that match `q`, in their order: case-insensitively, in the title,
 * notes, sector name or a text field's value, including select and
 * multiselect option labels. A blank query matches every task.
 */
export function filterTasks(tasks: readonly Task[], q: string, ctx: FilterContext): Task[] {
  const query = q.trim().toLowerCase();
  if (!query) return [...tasks];
  const sectors = new Map(ctx.sectors.map((s) => [s.id, s]));
  const fields = new Map(ctx.fields.map((f) => [f.id, f]));
  return tasks.filter((task) => haystack(task, sectors, fields).includes(query));
}
