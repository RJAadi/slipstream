/**
 * FLIP animation utilities for re-sort animations
 *
 * FLIP: First, Last, Invert, Play
 * - First: capture initial positions
 * - Last: let the DOM update to final positions
 * - Invert: apply transforms to make elements appear at their initial positions
 * - Play: animate from inverted state to natural state
 */

import { duration, easing, springEasing } from './tokens.ts';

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

/**
 * FLIP animation for a list of nodes.
 * Captures initial positions, runs the mutate callback (which updates the DOM),
 * then animates each node from its old position to its new position.
 *
 * @param nodes - Array of HTML elements to animate
 * @param mutate - Callback that updates the DOM (e.g., re-sorts the list)
 * @param options - Animation options
 */
export function flip(
  nodes: HTMLElement[],
  mutate: () => void,
  options?: {
    durationMs?: number;
    easing?: string;
    useSpring?: boolean;
  }
): void {
  const durationMs = options?.durationMs ?? duration.medium2;
  const easingValue = options?.useSpring
    ? springEasing(options?.durationMs ?? 600)
    : options?.easing ?? easing.emphasized;

  // First: capture initial positions
  const firstRects = new Map<HTMLElement, Rect>();
  for (const node of nodes) {
    const rect = node.getBoundingClientRect();
    firstRects.set(node, {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }

  // Last: mutate the DOM
  mutate();

  // Invert and Play: for each node, calculate the inverse transform and animate
  for (const node of nodes) {
    const first = firstRects.get(node);
    if (!first) continue;

    const last = node.getBoundingClientRect();
    const lastRect: Rect = {
      x: last.left,
      y: last.top,
      width: last.width,
      height: last.height,
    };

    const transform = invert(first, lastRect);

    // Skip animation if nothing changed
    if (
      transform.translate.x === 0 &&
      transform.translate.y === 0 &&
      transform.scale.x === 1 &&
      transform.scale.y === 1
    ) {
      continue;
    }

    // Apply the inverted transform instantly
    node.style.transform = `translate(${transform.translate.x}px, ${transform.translate.y}px) scale(${transform.scale.x}, ${transform.scale.y})`;

    // Use requestAnimationFrame to let the transform apply before animating
    requestAnimationFrame(() => {
      node.style.transition = `transform ${durationMs}ms ${easingValue}`;
      node.style.transform = '';

      // Clean up after animation
      const cleanup = () => {
        node.style.transition = '';
        node.removeEventListener('transitionend', cleanup);
      };
      node.addEventListener('transitionend', cleanup);
    });
  }
}

/**
 * Svelte action for FLIP re-sort animation.
 * Usage: <li use:flipSort>
 *
 * This creates a Svelte action compatible with the `animate:` directive pattern.
 */
export function flipSort(node: HTMLElement): {
  update?: () => void;
  destroy?: () => void;
} {
  // This is a simple wrapper that can be used with Svelte's animation system
  // The actual FLIP logic is in the `flip` function above
  return {
    destroy() {
      // Clean up if needed
      node.style.transform = '';
      node.style.transition = '';
    },
  };
}
