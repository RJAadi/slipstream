/**
 * Map Fluent ramps to M3 color roles
 * Follows the mapping in mockup tokens.css
 */
type ColorRoles = Record<string, string>;
export declare function rolesFor(ramp: Record<number, string>, neutrals: Record<number, string>, mode: 'light' | 'dark', highContrast: boolean): ColorRoles;
export {};
