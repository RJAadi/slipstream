/**
 * Time store: 1 Hz ticking clock corrected by server offset
 */

export class TimeStore {
  now = $state(Date.now());
  private intervalId: ReturnType<typeof setInterval> | null = null;

  constructor(public clockOffset: number) {
    this.start();
  }

  private start(): void {
    this.intervalId = setInterval(() => {
      this.now = Date.now() + this.clockOffset;
    }, 1000);
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  updateOffset(offset: number): void {
    this.clockOffset = offset;
    this.now = Date.now() + offset;
  }
}
