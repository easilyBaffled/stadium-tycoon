// Small toasts wait their turn: at most 2 on screen, at most 1 new one every 0.8 s, none dropped.
// Big centre toasts (TOUCHDOWN!, HALFTIME RUSH!...) don't come through here; the HUD shows those one at a time.

export interface ToastSpec {
  text: string;
  color: number;
  big?: boolean;
  dur?: number; // seconds on screen, default TOAST_DUR
}

export const TOAST_DUR = 1.8;
export const MAX_VISIBLE = 2;
export const SHOW_GAP = 0.8;

export interface ShownToast {
  spec: ToastSpec;
  t: number; // seconds since shown
}

export class ToastQueue {
  private waiting: ToastSpec[] = [];
  private live: ShownToast[] = [];
  private sinceShow = Infinity;

  push(t: ToastSpec): void {
    this.waiting.push(t);
  }

  /** Advances time and returns the visible toasts, oldest first. */
  update(dt: number): ToastSpec[] {
    this.sinceShow += dt;
    for (const l of this.live) l.t += dt;
    this.live = this.live.filter((l) => l.t < (l.spec.dur ?? TOAST_DUR));
    if (this.waiting.length && this.live.length < MAX_VISIBLE && this.sinceShow >= SHOW_GAP) {
      this.live.push({ spec: this.waiting.shift()!, t: 0 });
      this.sinceShow = 0;
    }
    return this.live.map((l) => l.spec);
  }

  /** The visible toasts with their ages, for drawing. */
  get shown(): readonly ShownToast[] {
    return this.live;
  }

  clear(): void {
    this.waiting = [];
    this.live = [];
    this.sinceShow = Infinity;
  }
}
