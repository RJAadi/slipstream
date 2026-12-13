/**
 * Theme presets: Communication, Teal, Sunset, Berry
 */
export type PresetKey = 'communication' | 'teal' | 'sunset' | 'berry' | 'custom';
export interface ThemePreset {
    name: string;
    keyColor: string;
    ramp: Record<number, string>;
}
export declare const PRESETS: Record<PresetKey, ThemePreset | null>;
/**
 * Get a preset ramp, or generate a custom one from a key color
 */
export declare function getPreset(key: PresetKey, customKey?: string): ThemePreset;
