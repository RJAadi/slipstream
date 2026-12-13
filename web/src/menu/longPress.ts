/**
 * Long-press on touch and pen, the touchscreen's right-click: it fires once the
 * pointer has stayed down for the long-press time, unless it moved more than
 * 8 px (a scroll or a drag) or lifted first. A mouse has right-click instead.
 */

export const LONG_PRESS_SLOP_PX = 8;

export interface PointerLike {
  pointerType: string;
  clientX: number;
  clientY: number;
}

export class LongPress {
  private press: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;

  constructor(private opts: { delay: () => number; onpress: (target: HTMLElement, x: number, y: number) => void }) {}

  down(e: PointerLike, target: HTMLElement): void {
    this.cancel();
    if (e.pointerType === 'mouse') return;
    const { clientX: x, clientY: y } = e;
    this.press = {
      x,
      y,
      timer: setTimeout(() => {
        this.press = null;
        this.opts.onpress(target, x, y);
      }, this.opts.delay()),
    };
  }

  move(e: PointerLike): void {
    if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > LONG_PRESS_SLOP_PX) this.cancel();
  }

  cancel(): void {
    if (this.press) clearTimeout(this.press.timer);
    this.press = null;
  }
}
