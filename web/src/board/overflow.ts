/**
 * When there are more main boards than columns, the extra ones sit to the
 * side and the row scrolls. Each side with boards out of view gets a cue: an
 * edge fade and a button that names the nearest hidden board.
 */

export interface Span {
  left: number;
  right: number;
}

/** The nearest board out of view on one side, and how many are out of view there. */
export interface Edge {
  name: string;
  count: number;
}

/**
 * The boards out of view before (left of) and after (right of) `view`. A
 * board counts as out of view when its middle is past the edge, so a board
 * that only peeks in still gets a cue.
 */
export function offBoards(boards: readonly (Span & { name: string })[], view: Span): { before: Edge | null; after: Edge | null } {
  const mid = (b: Span) => (b.left + b.right) / 2;
  const before = boards.filter((b) => mid(b) < view.left);
  const after = boards.filter((b) => mid(b) > view.right);
  return {
    before: before.length ? { name: before[before.length - 1].name, count: before.length } : null,
    after: after.length ? { name: after[0].name, count: after.length } : null,
  };
}

/** The cue's name: the board it brings into view, and how many more lie beyond it, on the cue's side. */
export function edgeLabel(edge: Edge, side: 'before' | 'after'): string {
  return edge.count > 1 ? `Show ${edge.name} (${edge.count - 1} more ${side} it)` : `Show ${edge.name}`;
}
