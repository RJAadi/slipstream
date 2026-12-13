/**
 * Global application state store
 */
import type { Bootstrap, ServerEvent, Task, Id } from '@slipstream/shared';
export declare class AppState {
    serverTime: any;
    version: any;
    clockOffset: any;
    boards: any;
    sectors: any;
    fields: any;
    tasks: any;
    alarms: any;
    templates: any;
    channels: any;
    notifications: any;
    settings: any;
    tasksById: any;
    alarmsById: any;
    alarmsByTask: any;
    needsBootstrap: any;
    snackbarMessage: any;
    constructor(bootstrap: Bootstrap);
    private loadBootstrap;
    /**
     * Apply a server event to the state
     */
    apply(event: ServerEvent): void;
    private getCollection;
    /**
     * Optimistic update: apply locally, call API, revert on 409
     */
    optimistic(id: Id, patchFn: (task: Task) => void, apiCall: () => Promise<Task>): Promise<void>;
    /**
     * Board view: partition and sort tasks
     */
    boardView(boardId: Id, now: number): {
        holding: Task[];
        active: Task[];
        landed: Task[];
    };
}
