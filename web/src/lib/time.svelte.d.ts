/**
 * Time store: 1 Hz ticking clock corrected by server offset
 */
export declare class TimeStore {
    clockOffset: number;
    now: any;
    private intervalId;
    constructor(clockOffset: number);
    private start;
    stop(): void;
    updateOffset(offset: number): void;
}
