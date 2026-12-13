/**
 * API client with typed wrappers for existing routes (Ruling R3)
 */
import type { Bootstrap, Board, Sector, FieldDef, Task, Template, Settings } from '@slipstream/shared';
export declare class ApiError extends Error {
    status: number;
    code: string;
    current?: number | undefined;
    constructor(status: number, code: string, current?: number | undefined);
}
export declare const api: {
    bootstrap: {
        get: () => Promise<Bootstrap>;
    };
    boards: {
        list: () => Promise<Board[]>;
        get: (id: string) => Promise<Board>;
        create: (data: unknown) => Promise<Board>;
        patch: (id: string, patch: unknown) => Promise<Board>;
        delete: (id: string, moveTasksTo?: string) => Promise<{
            ok: boolean;
        }>;
        reorder: (ids: string[]) => Promise<{
            ok: boolean;
        }>;
    };
    sectors: {
        list: () => Promise<Sector[]>;
        get: (id: string) => Promise<Sector>;
        create: (data: unknown) => Promise<Sector>;
        patch: (id: string, patch: unknown) => Promise<Sector>;
        delete: (id: string) => Promise<{
            ok: boolean;
        }>;
        reorder: (ids: string[]) => Promise<{
            ok: boolean;
        }>;
    };
    fields: {
        list: () => Promise<FieldDef[]>;
        get: (id: string) => Promise<FieldDef>;
        create: (data: unknown) => Promise<FieldDef>;
        patch: (id: string, patch: unknown) => Promise<FieldDef>;
        delete: (id: string) => Promise<{
            ok: boolean;
        }>;
        reorder: (ids: string[]) => Promise<{
            ok: boolean;
        }>;
    };
    tasks: {
        get: (id: string) => Promise<Task>;
        patch: (id: string, patch: unknown) => Promise<Task>;
    };
    templates: {
        list: () => Promise<Template[]>;
        get: (id: string) => Promise<Template>;
        create: (data: unknown) => Promise<Template>;
        patch: (id: string, patch: unknown) => Promise<Template>;
        delete: (id: string) => Promise<{
            ok: boolean;
        }>;
        reorder: (ids: string[]) => Promise<{
            ok: boolean;
        }>;
    };
    settings: {
        get: () => Promise<Settings>;
        patch: (patch: unknown) => Promise<Settings>;
    };
    demo: {
        load: () => Promise<{
            ok: boolean;
        }>;
    };
};
