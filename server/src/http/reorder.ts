/**
 * Reorder validation and execution helper
 */

/**
 * Validates that `ids` is a permutation of `existing`: same length, no duplicates,
 * all present. Returns true if valid, false otherwise.
 */
export function isValidReorder(ids: string[], existing: string[]): boolean {
  if (ids.length !== existing.length) return false;
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) return false; // duplicate
    seen.add(id);
  }
  for (const id of ids) {
    if (!existing.includes(id)) return false; // unknown id
  }
  return true;
}

/**
 * Puts rows in the order `ids` gives (a valid reorder, see isValidReorder), at
 * positions 0, 1, 2…: `write` gives each row whose place changes its new
 * position; rows already in place are left alone, so their version stays. The
 * rows that moved, as `write` returned them.
 */
export function reorderRows<T extends { id: string; position: number }>(
  ids: string[],
  existing: T[],
  write: (row: T, position: number) => T
): T[] {
  const byId = new Map(existing.map((row) => [row.id, row]));
  return ids.flatMap((id, position) => {
    const row = byId.get(id)!;
    return row.position === position ? [] : [write(row, position)];
  });
}
