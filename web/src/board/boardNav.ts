/**
 * Moving between main boards from the keyboard: `[` / `]` step one board,
 * Shift+1–9 bring board N into view. The keys arrive in the app's shortcut
 * host (keyboard.ts); the boards row (BoardsArea) owns the scrolling, so it
 * provides the one function both go through.
 */

export type BoardShortcut = { kind: 'board'; index: number } | { kind: 'boardStep'; dir: -1 | 1 };

export interface BoardJump {
  /** The board brought into view. */
  board: HTMLElement;
  /** Whether the focused strip's board is still in view once the row has scrolled (true with none). */
  keepsFocus: boolean;
}

/** Bring a board into view; null when there's nothing to do (no such board, or none past that end). */
export type BoardNav = (to: BoardShortcut, focusedBoard: HTMLElement | null) => BoardJump | null;

let current: BoardNav | null = null;

/** The boards row registers its jump; returns the function that unregisters it. */
export function provideBoardNav(nav: BoardNav): () => void {
  current = nav;
  return () => {
    if (current === nav) current = null;
  };
}

export function boardNav(to: BoardShortcut, focusedBoard: HTMLElement | null): BoardJump | null {
  return current ? current(to, focusedBoard) : null;
}
