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
