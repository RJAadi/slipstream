import { describe, it, expect } from 'vitest';
import { invert } from '../src/motion/flip.ts';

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
