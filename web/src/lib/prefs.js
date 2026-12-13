/**
 * Local preferences (localStorage)
 */
const DEFAULTS = {
    openStandby: [],
    splitRatio: 0.5,
    browserNotifications: false,
};
export function getPrefs() {
    try {
        const stored = localStorage.getItem('slipstream:prefs');
        if (stored) {
            return { ...DEFAULTS, ...JSON.parse(stored) };
        }
    }
    catch {
        // Ignore parse errors
    }
    return DEFAULTS;
}
export function setPrefs(prefs) {
    try {
        const current = getPrefs();
        const updated = { ...current, ...prefs };
        localStorage.setItem('slipstream:prefs', JSON.stringify(updated));
    }
    catch {
        // Ignore storage errors
    }
}
