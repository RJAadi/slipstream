/**
 * M3 motion tokens
 */

export const duration = {
  short1: 50,
  short2: 100,
  short3: 150,
  short4: 200,
  medium1: 250,
  medium2: 300,
  medium3: 350,
  medium4: 400,
  long1: 450,
  long2: 500,
  long3: 550,
  long4: 600,
  extraLong1: 700,
  extraLong2: 800,
  extraLong3: 900,
  extraLong4: 1000,
};

export const easing = {
  emphasized: 'cubic-bezier(0.2, 0, 0, 1)',
  emphasizedDecelerate: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
  emphasizedAccelerate: 'cubic-bezier(0.3, 0, 0.8, 0.15)',
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  standardDecelerate: 'cubic-bezier(0, 0, 0, 1)',
  standardAccelerate: 'cubic-bezier(0.3, 0, 1, 1)',
  linear: 'linear',
};

/**
 * M3 Expressive spatial spring, sampled into a CSS linear() easing
 * Damping 0.72, natural frequency 15 rad/s (~4% overshoot)
 * Settles in ~600ms
 */
export function springEasing(durationMs = 600): string {
  // Check for linear() support
  if (!(CSS && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)'))) {
    return easing.emphasized;
  }

  const zeta = 0.72; // damping ratio
  const w0 = 15; // natural frequency (rad/s)
  const wd = w0 * Math.sqrt(1 - zeta * zeta);
  const N = 48;
  const points: string[] = [];

  for (let i = 0; i <= N; i++) {
    const t = (i / N) * (durationMs / 1000);
    const value =
      1 -
      Math.exp(-zeta * w0 * t) *
        (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
    points.push(value.toFixed(4));
  }

  points[N] = '1'; // Ensure it ends at exactly 1

  return `linear(${points.join(', ')})`;
}
