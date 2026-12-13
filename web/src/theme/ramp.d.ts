/**
 * OKLCH ramp generator for Fluent → M3 theme system
 * Generates perceptually uniform color ramps by varying lightness in OKLCH space
 */
/** Convert RGB to OKLCH */
export declare function rgbToOklch(r: number, g: number, b: number): [number, number, number];
/** Convert OKLCH to RGB */
export declare function oklchToRgb(L: number, C: number, H: number): [number, number, number];
/** Convert hex to OKLCH */
export declare function hexToOklch(hex: string): [number, number, number];
/** Convert OKLCH to hex */
export declare function oklchToHex(L: number, C: number, H: number): string;
/**
 * Generate a 16-step ramp from a key color (placed at step 80)
 * Steps: 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160
 */
export declare function rampFromKey(keyHex: string): Record<number, string>;
/**
 * Calculate WCAG contrast ratio between two colors
 */
export declare function contrast(hexA: string, hexB: string): number;
