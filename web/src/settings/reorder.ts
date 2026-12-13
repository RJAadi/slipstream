/**
 * Reordering a list in Settings: by dragging a row's handle, or with the arrow
 * keys on it. The list on screen moves as the pointer or the key goes; the new
 * order is saved when the drag ends (or at once, for a key).
 */

/** `list` with the entry at `from` moved to `to` (kept within the list). A new array. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (from < 0 || from >= list.length || from === target) return out;
  const [item] = out.splice(from, 1);
  out.splice(target, 0, item);
  return out;
}
