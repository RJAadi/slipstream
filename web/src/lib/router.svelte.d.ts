/**
 * Hash-based router
 */
import type { Id } from '@slipstream/shared';
export type Route = {
    name: 'board';
} | {
    name: 'task';
    id: Id;
} | {
    name: 'settings';
    section: string;
} | {
    name: 'search';
    q: string;
};
export declare class Router {
    route: any;
    constructor();
    private parseHash;
    navigate(route: Route): void;
}
export declare const router: Router;
