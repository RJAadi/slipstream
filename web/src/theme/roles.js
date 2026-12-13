/**
 * Map Fluent ramps to M3 color roles
 * Follows the mapping in mockup tokens.css
 */
export function rolesFor(ramp, neutrals, mode, highContrast) {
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
    }
    else {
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
