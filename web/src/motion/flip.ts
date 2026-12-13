/**
 * FLIP animation for re-sorting tasks: First, Last, Invert, Play.
 * - First: measure where each element is.
 * - Last: let the DOM change, then measure again.
 * - Invert: transform each element back to where it was.
 * - Play: animate the transform away, so it slides into its new place.
 *
 * Two entry points share the maths:
 * - `reorder` is for Svelte's `animate:` directive on keyed lists
 *   (`{#each tasks as t (t.id)}<li animate:reorder={{ reduced }}>`);
 * - `flip` wraps an imperative DOM change for elements Svelte does not reorder.
 */

import type { AnimationConfig } from 'svelte/animate';
import { RESORT_MS, easing, standardEase } from './tokens.ts';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Transform {
  translate: { x: number; y: number };
  scale: { x: number; y: number };
}

/**
 * Compute the inverse transform needed to make an element at `last` position
 * appear to be at its `first` position.
 */
export function invert(first: Rect, last: Rect): Transform {
  return {
    translate: {
      x: first.x - last.x,
      y: first.y - last.y,
    },
    scale: {
      x: last.width > 0 ? first.width / last.width : 1,
      y: last.height > 0 ? first.height / last.height : 1,
    },
  };
}

function isIdentity(t: Transform): boolean {
  return (
    Math.abs(t.translate.x) < 0.5 &&
    Math.abs(t.translate.y) < 0.5 &&
    Math.abs(t.scale.x - 1) < 0.001 &&
    Math.abs(t.scale.y - 1) < 0.001
  );
}

function rectOf(node: Element): Rect {
  const r = node.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/**
 * Run `mutate` (a DOM change that moves `nodes`) and animate each moved node from
 * its old position to its new one with M3 standard easing. Under reduced motion
 * the change simply happens.
 */
export function flip(
  nodes: HTMLElement[],
  mutate: () => void,
  options: { durationMs?: number; easing?: string; reduced?: boolean } = {}
): void {
  if (options.reduced) {
    mutate();
    return;
  }

  const first = new Map(nodes.map((node) => [node, rectOf(node)]));
  mutate();

  for (const node of nodes) {
    const before = first.get(node);
    if (!before) continue;
    const t = invert(before, rectOf(node));
    if (isIdentity(t)) continue;
    node.animate(
      [
        {
          transformOrigin: '0 0',
          transform: `translate(${t.translate.x}px, ${t.translate.y}px) scale(${t.scale.x}, ${t.scale.y})`,
        },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      { duration: options.durationMs ?? RESORT_MS, easing: options.easing ?? easing.standard }
    );
  }
}

/**
 * Svelte `animate:` function: when a keyed list re-sorts, slide each task from its
 * old slot to the new one (translate only, so text never stretches).
 */
export function reorder(
  _node: Element,
  { from, to }: { from: DOMRect; to: DOMRect },
  params: { reduced?: boolean; duration?: number } = {}
): AnimationConfig {
  const t = invert(from, to);
  // A strip that wasn't laid out (hidden while it was dragged) has no old slot to slide from
  const unplaced = from.width === 0 && from.height === 0;
  if (params.reduced || unplaced || isIdentity({ ...t, scale: { x: 1, y: 1 } })) return { duration: 0 };
  const { x, y } = t.translate;
  return {
    duration: params.duration ?? RESORT_MS,
    easing: standardEase,
    css: (_t, u) => `transform: translate(${u * x}px, ${u * y}px);`,
  };
}
