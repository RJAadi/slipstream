/**
 * Local preferences (localStorage)
 */
import type { Id } from '@slipstream/shared';
interface Prefs {
    openStandby: Id[];
    splitRatio: number;
    browserNotifications: boolean;
}
export declare function getPrefs(): Prefs;
export declare function setPrefs(prefs: Partial<Prefs>): void;
export {};
