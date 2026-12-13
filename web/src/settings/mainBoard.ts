/**
 * There is always a board on main: the only one can't be deleted or put on
 * standby (the server refuses both with `last_main_board`), and Settings says
 * so in these words before it's tried.
 */

import type { Board } from '@slipstream/shared';
import { ApiError } from '../lib/api.ts';
import { errorWords } from '../card/edits.ts';

export const LAST_MAIN = errorWords(new ApiError(400, 'last_main_board'));

/** Whether `board` is the one board on main. */
export function isOnlyMain(board: Board, boards: Board[]): boolean {
  const mains = boards.filter((b) => b.placement === 'main');
  return mains.length === 1 && mains[0].id === board.id;
}
