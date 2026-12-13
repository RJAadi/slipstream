import { describe, it, expect, vi } from 'vitest';
import { invert, flip, reorder } from '../src/motion/flip.ts';
import { easing } from '../src/motion/tokens.ts';

describe('flip › invert', () => {
  it('computes inverse transforms from first/last rects', () => {
    const first = { x: 100, y: 200, width: 300, height: 80 };
    const last = { x: 150, y: 250, width: 300, height: 80 };

    const result = invert(first, last);

    // The element moved from (100,200) to (150,250)
    // So the inverse translate is (100-150, 200-250) = (-50, -50)
    expect(result.translate).toEqual({ x: -50, y: -50 });

    // Size didn't change
    expect(result.scale).toEqual({ x: 1, y: 1 });
  });

  it('computes scale when dimensions change', () => {
    const first = { x: 100, y: 200, width: 300, height: 80 };
    const last = { x: 100, y: 200, width: 600, height: 160 };

    const result = invert(first, last);

    // No position change
    expect(result.translate).toEqual({ x: 0, y: 0 });

    // Width doubled (300 -> 600), height doubled (80 -> 160)
    // Inverse scale is first/last
    expect(result.scale).toEqual({ x: 0.5, y: 0.5 });
  });

  it('handles both position and size changes', () => {
    const first = { x: 50, y: 100, width: 200, height: 60 };
    const last = { x: 100, y: 150, width: 400, height: 90 };

    const result = invert(first, last);

    // Position: (50,100) -> (100,150), inverse = (-50, -50)
    expect(result.translate).toEqual({ x: -50, y: -50 });

    // Width: 200 -> 400 (inverse 0.5), height: 60 -> 90 (inverse ~0.667)
    expect(result.scale.x).toBeCloseTo(0.5);
    expect(result.scale.y).toBeCloseTo(0.6667, 3);
  });
});

/** A stand-in element: a rect that `mutate` can move, and a recorded animate(). */
function fakeNode(rect: { x: number; y: number; width: number; height: number }) {
  const node = {
    rect,
    getBoundingClientRect: () => ({ ...node.rect, left: node.rect.x, top: node.rect.y }),
    animate: vi.fn(),
  };
  return node;
}

describe('flip', () => {
  it('measures, mutates, then plays each moved node back from its old place', () => {
    const a = fakeNode({ x: 0, y: 0, width: 300, height: 78 });
    const b = fakeNode({ x: 0, y: 86, width: 300, height: 78 });
    const mutate = vi.fn(() => {
      a.rect = { ...a.rect, y: 86 };
      b.rect = { ...b.rect, y: 0 };
    });

    flip([a, b] as unknown as HTMLElement[], mutate);

    expect(mutate).toHaveBeenCalledOnce();
    const [keyframes, options] = a.animate.mock.calls[0];
    expect(keyframes[0].transform).toBe('translate(0px, -86px) scale(1, 1)');
    expect(keyframes[1].transform).toBe('none');
    expect(options).toMatchObject({ duration: 420, easing: easing.standard });
    expect(b.animate.mock.calls[0][0][0].transform).toBe('translate(0px, 86px) scale(1, 1)');
  });

  it('leaves nodes that did not move alone', () => {
    const still = fakeNode({ x: 0, y: 0, width: 300, height: 78 });
    flip([still] as unknown as HTMLElement[], () => {});
    expect(still.animate).not.toHaveBeenCalled();
  });

  it('only mutates under reduced motion', () => {
    const a = fakeNode({ x: 0, y: 0, width: 300, height: 78 });
    const mutate = vi.fn(() => {
      a.rect = { ...a.rect, y: 86 };
    });
    flip([a] as unknown as HTMLElement[], mutate, { reduced: true });
    expect(mutate).toHaveBeenCalledOnce();
    expect(a.animate).not.toHaveBeenCalled();
  });
});

describe('reorder (animate: directive)', () => {
  const from = new DOMRect(0, 0, 300, 78);
  const to = new DOMRect(0, 172, 300, 78);
  const node = {} as Element;

  it('slides a re-sorted task from its old slot with M3 standard easing', () => {
    const config = reorder(node, { from, to });
    expect(config.duration).toBe(420);
    expect(config.css?.(0, 1)).toBe('transform: translate(0px, -172px);');
    expect(config.css?.(1, 0)).toBe('transform: translate(0px, 0px);');
    expect(config.easing?.(0.5)).toBeGreaterThan(0.8);
  });

  it('does not animate under reduced motion or when nothing moved', () => {
    expect(reorder(node, { from, to }, { reduced: true }).duration).toBe(0);
    expect(reorder(node, { from, to: from }).duration).toBe(0);
  });

  it('takes a shorter duration when asked (neighbours making room for a drag)', () => {
    expect(reorder(node, { from, to }, { duration: 240 }).duration).toBe(240);
  });

  it('does not slide a strip that was not laid out (hidden while it was dragged)', () => {
    expect(reorder(node, { from: new DOMRect(0, 0, 0, 0), to }).duration).toBe(0);
  });
});
