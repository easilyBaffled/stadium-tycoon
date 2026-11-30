// Taps wait for a fresh view. When the screen changes, or a card opens, closes or changes on the break, taps are dropped
// until the new view has been drawn and has held still for SETTLE_MS. Otherwise the second tap of a double tap would
// act on whatever took the first one's place (RUN IT BACK under SEASON WRAP-UP, KICK OFF under TO THE BREAK, TRAIN
// under a token's name), and until the next frame is drawn the hit rects are still the old view's.
// Pure (no DOM), so the rules can be tested headless.
import type { BreakView, Screen } from './hud.ts';

export const SETTLE_MS = 400;

/** What's showing, as far as taps go: the screen, and on the break which card is open, whose card it is, and whether
 * TRAIN's picker shows. SURE? and the orders change a target in place, and the break's per-target settle covers those. */
export function viewKey(screen: Screen, v: BreakView | null): string {
  if (screen !== 'break' || !v) return screen;
  const who = v.staff ? v.brk.season.crew.indexOf(v.staff) : -1;
  return `break:${v.panel}:${who}${v.picking ? ':picking' : ''}`;
}

export class TapGate {
  private shown = '';
  private since = -Infinity;

  /** Note the view showing at `now` (ms). A new view starts its settle. */
  see(view: string, now: number) {
    if (view === this.shown) return;
    this.shown = view;
    this.since = now;
  }

  /** Whether a tap at `now` may act on `view`: the view has held still for SETTLE_MS, and the hit rects were drawn
   * for it (`drawnFor`). */
  open(view: string, drawnFor: string, now: number) {
    this.see(view, now);
    return drawnFor === view && now - this.since >= SETTLE_MS;
  }
}
