/**
 * Map Fluent ramps to M3 color roles, as the reference's tokens do. High
 * contrast takes the primary further from the surface (a darker step in
 * light, a lighter one in dark) and the secondary text and outlines up to the
 * main text, so text reads at 7:1 or more and outlines at 3:1.
 */

type ColorRoles = Record<string, string>;

export function rolesFor(
  ramp: Record<number, string>,
  neutrals: Record<number, string>,
  mode: 'light' | 'dark',
  highContrast: boolean
): ColorRoles {
  const roles = baseRoles(ramp, neutrals, mode);
  if (!highContrast) return roles;
  const on = (role: string, value: string) => (roles[`--md-sys-color-${role}`] = value);
  if (mode === 'light') {
    on('primary', ramp[40]);
    on('on-primary-container', ramp[10]);
    on('on-secondary-container', ramp[10]);
    on('on-surface-variant', neutrals[14]);
    on('on-surface-3', neutrals[26]);
    on('outline', neutrals[38]);
    on('outline-variant', neutrals[68]);
    on('outline-strong', neutrals[14]);
  } else {
    on('primary', ramp[120]);
    on('on-surface-variant', '#ffffff');
    on('on-surface-3', neutrals[84]);
    on('outline', neutrals[68]);
    on('outline-variant', neutrals[40]);
    on('outline-strong', '#ffffff');
  }
  return roles;
}

function baseRoles(ramp: Record<number, string>, neutrals: Record<number, string>, mode: 'light' | 'dark'): ColorRoles {
  if (mode === 'light') {
    return {
      '--md-sys-color-primary': ramp[80],
      '--md-sys-color-on-primary': '#ffffff',
      '--md-sys-color-primary-container': ramp[150],
      '--md-sys-color-on-primary-container': ramp[30],
      '--md-sys-color-secondary-container': ramp[150],
      '--md-sys-color-on-secondary-container': ramp[30],

      '--md-sys-color-surface-lowest': neutrals[100],
      '--md-sys-color-surface': neutrals[98],
      '--md-sys-color-surface-low': neutrals[96],
      '--md-sys-color-surface-container': neutrals[94],
      '--md-sys-color-surface-high': neutrals[92],
      '--md-sys-color-surface-highest': neutrals[90],

      '--md-sys-color-on-surface': neutrals[14],
      '--md-sys-color-on-surface-variant': neutrals[26],
      '--md-sys-color-on-surface-3': neutrals[38],

      '--md-sys-color-outline': neutrals[82],
      '--md-sys-color-outline-variant': neutrals[88],
      '--md-sys-color-outline-strong': neutrals[38],

      '--md-sys-color-inverse-surface': neutrals[16],
      '--md-sys-color-inverse-on-surface': '#ffffff',
      '--md-sys-color-inverse-primary': ramp[100],

      '--md-sys-color-scrim': 'rgba(0, 0, 0, 0.4)',
    };
  } else {
    // Dark mode
    return {
      '--md-sys-color-primary': ramp[100],
      '--md-sys-color-on-primary': ramp[10],
      '--md-sys-color-primary-container': ramp[40],
      '--md-sys-color-on-primary-container': ramp[150],
      '--md-sys-color-secondary-container': ramp[40],
      '--md-sys-color-on-secondary-container': ramp[150],

      '--md-sys-color-surface-lowest': neutrals[4],
      '--md-sys-color-surface': neutrals[8],
      '--md-sys-color-surface-low': neutrals[12],
      '--md-sys-color-surface-container': neutrals[16],
      '--md-sys-color-surface-high': neutrals[20],
      '--md-sys-color-surface-highest': neutrals[24],

      '--md-sys-color-on-surface': '#ffffff',
      '--md-sys-color-on-surface-variant': neutrals[84],
      '--md-sys-color-on-surface-3': neutrals[68],

      '--md-sys-color-outline': neutrals[40],
      '--md-sys-color-outline-variant': neutrals[24],
      '--md-sys-color-outline-strong': neutrals[68],

      '--md-sys-color-inverse-surface': '#ffffff',
      '--md-sys-color-inverse-on-surface': neutrals[14],
      '--md-sys-color-inverse-primary': ramp[80],

      '--md-sys-color-scrim': 'rgba(0, 0, 0, 0.5)',
    };
  }
}
