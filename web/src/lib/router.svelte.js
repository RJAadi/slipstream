/**
 * Hash-based router
 */
export class Router {
    route = $state({ name: 'board' });
    constructor() {
        this.parseHash();
        window.addEventListener('hashchange', () => this.parseHash());
    }
    parseHash() {
        const hash = window.location.hash.slice(1); // Remove #
        if (!hash || hash === '/') {
            this.route = { name: 'board' };
            return;
        }
        // /task/<id>
        const taskMatch = hash.match(/^\/task\/([^/]+)$/);
        if (taskMatch) {
            this.route = { name: 'task', id: taskMatch[1] };
            return;
        }
        // /settings/<section>
        const settingsMatch = hash.match(/^\/settings\/([^/]+)$/);
        if (settingsMatch) {
            this.route = { name: 'settings', section: settingsMatch[1] };
            return;
        }
        // /search?q=...
        if (hash.startsWith('/search')) {
            const url = new URL(window.location.href);
            const q = url.searchParams.get('q') || '';
            this.route = { name: 'search', q };
            return;
        }
        // Default to board
        this.route = { name: 'board' };
    }
    navigate(route) {
        switch (route.name) {
            case 'board':
                window.location.hash = '';
                break;
            case 'task':
                window.location.hash = `/task/${route.id}`;
                break;
            case 'settings':
                window.location.hash = `/settings/${route.section}`;
                break;
            case 'search':
                window.location.hash = `/search?q=${encodeURIComponent(route.q)}`;
                break;
        }
    }
}
export const router = new Router();
