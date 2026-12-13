/**
 * Focus after an inline editor in a card tile closes by a key or a button
 * (save, cancel, Escape): back on the tile's control that opens it, marked
 * `data-opener`. That is the same button when it stays (a pencil), or the one
 * that takes its place once the editor has gone (Add link, then the pencil
 * once the link is set). Leaving an editor by clicking elsewhere doesn't come
 * here: focus stays where the click put it.
 */

import { tick } from 'svelte';

/** Focus the opener of the tile `inside` sits in, once the editor has gone (call while `inside` is still there). */
export function refocusOpener(inside: Element | null | undefined): void {
  const tile = inside?.closest('.tile');
  if (!tile) return;
  void tick().then(() => tile.querySelector<HTMLElement>('[data-opener]')?.focus({ preventScroll: true }));
}
