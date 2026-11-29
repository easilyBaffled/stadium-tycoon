// Where the final card's parts go. Buttons always fit; when room runs out the card gives up, in order, roomy chips
// (down to 34 px), then the stat lines (the top HUD already shows mood and money), then the crew section.
export type FinalTier = 'full' | 'compact' | 'bare';

export interface FinalLayout {
  tier: FinalTier;
  py: number; // card top
  ph: number; // card height
  chipH: number; // 0 when bare
  crewTop: number; // first chip row
  buttonY: number; // NEXT GAME DAY centre
  altY: number; // SAME GAME, NEW CREW centre
}

const GAP = 5;
const CHIP = { max: 42, min: 34 };
const ABOVE = { full: 276, compact: 150 } as const; // card top to the first chip row (with / without stat lines)
const BELOW = 147; // last chip row to card bottom: both buttons and a margin
const BARE = { ph: 408, buttonY: 300, altY: 366 }; // the pre-crew card

export function finalLayout(o: { h: number; topBottom: number; safeBottom: number; staff: number }): FinalLayout {
  const rows = Math.ceil(o.staff / 2);
  const crewH = (ch: number) => rows * (ch + GAP) - GAP;
  const place = (ph: number) => Math.max(o.topBottom + 10, o.h / 2 - ph / 2 - 20);
  const limit = o.h - o.safeBottom - 4; // lowest the card may reach
  for (const tier of ['full', 'compact'] as const) {
    const above = ABOVE[tier];
    let chipH: number = CHIP.max;
    let ph = above + crewH(chipH) + BELOW;
    let py = place(ph);
    if (py + ph > limit) {
      chipH = Math.min(CHIP.max, Math.floor((limit - py - above - BELOW + GAP) / rows) - GAP);
      if (chipH < CHIP.min) continue;
      ph = above + crewH(chipH) + BELOW;
      py = place(ph);
    }
    const crewBottom = py + above + crewH(chipH);
    return { tier, py, ph, chipH, crewTop: py + above, buttonY: crewBottom + 43, altY: crewBottom + 109 };
  }
  const py = place(BARE.ph);
  return { tier: 'bare', py, ph: BARE.ph, chipH: 0, crewTop: py + ABOVE.full, buttonY: py + BARE.buttonY, altY: py + BARE.altY };
}
