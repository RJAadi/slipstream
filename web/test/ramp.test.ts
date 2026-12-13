import { describe, it, expect } from 'vitest';
import { rampFromKey, contrast, hexToOklch } from '../src/theme/ramp.ts';

describe('ramp.test.ts', () => {
  it('key colour lands at step 80', () => {
    const key = '#0f6cbd';
    const ramp = rampFromKey(key);
    expect(ramp[80]).toBe(key);
  });

  it('16 steps monotonic in lightness', () => {
    const testKeys = ['#0f6cbd', '#037679', '#b6480e', '#af33a1', '#E3008C', '#498205'];
    const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160];

    for (const key of testKeys) {
      const ramp = rampFromKey(key);

      // Extract OKLCH L values for all steps
      const lValues = steps.map(step => {
        const [L] = hexToOklch(ramp[step]);
        return L;
      });

      // Assert strictly increasing lightness
      for (let i = 0; i < lValues.length - 1; i++) {
        expect(lValues[i + 1]).toBeGreaterThan(lValues[i]);
      }
    }
  });

  it('on-primary contrast ≥ 4.5 for presets and for keys #E3008C, #0F6CBD, #498205', () => {
    const testKeys = ['#E3008C', '#0F6CBD', '#498205'];

    for (const key of testKeys) {
      const ramp = rampFromKey(key);
      const bg = ramp[80];
      const fg = '#ffffff';
      const ratio = contrast(bg, fg);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
});
