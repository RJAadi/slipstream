/**
 * Time store: 1 Hz ticking clock corrected by server offset
 */
export class TimeStore {
    clockOffset;
    now = $state(Date.now());
    intervalId = null;
    constructor(clockOffset) {
        this.clockOffset = clockOffset;
        this.start();
    }
    start() {
        this.intervalId = setInterval(() => {
            this.now = Date.now() + this.clockOffset;
        }, 1000);
    }
    stop() {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
    }
    updateOffset(offset) {
        this.clockOffset = offset;
        this.now = Date.now() + offset;
    }
}
