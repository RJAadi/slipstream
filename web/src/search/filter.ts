/**
 * Client-side task filtering for search
 */

import type { Task, Sector, FieldDef, FluentColorKey } from '@slipstream/shared';

export interface FilterContext {
  sectors: Sector[];
  fields: FieldDef[];
}

/**
 * Filter tasks by a search query, matching title, notes, sector name and field
 * text values (including select and multiselect option labels), case-insensitively.
 */
export function filterTasks(tasks: Task[], q: string, ctx: FilterContext): Task[] {
  const query = q.trim().toLowerCase();
  if (!query) return tasks;

  const sectorsById = new Map(ctx.sectors.map((s) => [s.id, s]));
  const fieldsById = new Map(ctx.fields.map((f) => [f.id, f]));

  return tasks.filter((task) => {
    const haystack: string[] = [];

    // Title
    if (task.title) haystack.push(task.title.toLowerCase());

    // Notes
    if (task.notes) haystack.push(task.notes.toLowerCase());

    // Sector name
    if (task.sectorId) {
      const sector = sectorsById.get(task.sectorId);
      if (sector) haystack.push(sector.name.toLowerCase());
    }

    // Field values
    for (const [fieldId, value] of Object.entries(task.values)) {
      const field = fieldsById.get(fieldId);
      if (!field) continue;

      if (field.type === 'select' && typeof value === 'string') {
        // Select: match option label
        const option = field.config.options?.find((opt) => opt.id === value);
        if (option) haystack.push(option.label.toLowerCase());
      } else if (field.type === 'multiselect' && Array.isArray(value)) {
        // Multiselect: match all selected option labels
        for (const optId of value) {
          const option = field.config.options?.find((opt) => opt.id === optId);
          if (option) haystack.push(option.label.toLowerCase());
        }
      } else if (typeof value === 'string') {
        // Text fields (text, longtext, url, etc.)
        haystack.push(value.toLowerCase());
      }
    }

    // Check if query matches any part of the haystack
    const combined = haystack.join(' ');
    return combined.includes(query);
  });
}
