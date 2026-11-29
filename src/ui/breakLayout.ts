// The break screen's frame on a portrait phone, and what its order slots say. Top: the title, the fan mood and the
// money, three order slots. Bottom: the bench and its buttons (HIRE, UPGRADES, KICK OFF). Between them the stage:
// the stadium in its cutaway, where an open card (staff card, hiring board, upgrades) also goes.
import { FACILITIES } from '../sim/layout.ts';
import type { Break, Order, Refusal } from '../sim/break.ts';
import type { StaffMember } from '../sim/staff.ts';

export interface Box { x: number; y: number; w: number; h: number }

export const BREAK = { title: 44, mood: 32, slot: 58, kick: 58, button: 48, gap: 8 } as const;

export interface BreakLayout {
  title: Box;
  mood: Box;
  money: Box;
  slots: Box[];
  stage: { top: number; bottom: number }; // the stadium's room
  bench: Box; // the bench panel's body; its STAFF tab straddles the top edge
  token: { y: number; w: number; h: number };
  hire: Box;
  upgrades: Box;
  kickoff: Box;
  card: { top: number; bottom: number }; // an open card's body; its tab and CLOSE straddle the top edge
}

export function breakLayout(o: { w: number; h: number; safeTop: number; safeBottom: number }): BreakLayout {
  const g = BREAK.gap;
  const W = Math.min(o.w - 16, 400);
  const x0 = (o.w - W) / 2;
  const y0 = o.safeTop + g;
  const title = { x: x0, y: y0, w: W, h: BREAK.title };
  const my = y0 + BREAK.title + g;
  const moneyW = Math.min(124, W * 0.32);
  const mood = { x: x0, y: my, w: W - moneyW - g, h: BREAK.mood };
  const money = { x: x0 + W - moneyW, y: my, w: moneyW, h: BREAK.mood };
  const sy = my + BREAK.mood + g;
  const sw = (W - 2 * g) / 3;
  const slots = [0, 1, 2].map((i) => ({ x: x0 + i * (sw + g), y: sy, w: sw, h: BREAK.slot }));
  // bottom up: the buttons, then the bench (its tokens sized like game day's)
  const ky = o.h - o.safeBottom - 12 - BREAK.kick;
  const kickW = Math.round(W * 0.39);
  const hireW = Math.round(W * 0.245);
  const kickoff = { x: x0 + W - kickW, y: ky, w: kickW, h: BREAK.kick };
  const by = ky + (BREAK.kick - BREAK.button) / 2;
  const hire = { x: x0, y: by, w: hireW, h: BREAK.button };
  const upgrades = { x: x0 + hireW + g, y: by, w: W - kickW - hireW - 2 * g, h: BREAK.button };
  const tw = Math.max(44, Math.min(56, (W - 7 * 8) / 6));
  const th = Math.max(44, tw - 6);
  const benchH = Math.ceil(16 + th + 44 + 8); // tab clearance, token, pips, two 14 px lines, padding
  const bench = { x: x0, y: ky - 10 - benchH, w: W, h: benchH };
  const stage = { top: sy + BREAK.slot + 10, bottom: bench.y - 18 };
  return {
    title, mood, money, slots, stage, bench, token: { y: bench.y + 16, w: tw, h: th }, hire, upgrades, kickoff,
    card: { top: stage.top + 22, bottom: ky - 10 },
  };
}

// ---- the stadium on the break's stage ----
/** What the break camera frames, in its view plane: the bowl and the scoreboard (the staff room and the lot go under
 * the bench). */
export const BREAK_EXT = { l: -57, r: 57, b: -71, t: 92 };
const PITCH = (55 * Math.PI) / 180; // the camera looks down the field at 55 degrees
export interface Ext { l: number; r: number; b: number; t: number }
export interface Fit { w: number; ppw: number; sy: number; cyv: number }

/** How the orthographic camera fits `ext` between screen y `top` and `bottom` on a w-wide screen: pixels per world
 * unit, the screen y it centres on, and the view-plane height that lands there. */
export function fitStage(w: number, top: number, bottom: number, ext: Ext = BREAK_EXT): Fit {
  return { w, ppw: Math.min(w / (ext.r - ext.l), (bottom - top) / (ext.t - ext.b)), sy: (top + bottom) / 2, cyv: (ext.t + ext.b) / 2 };
}

/** Where a world point (x across, y up, z toward the viewer) lands on screen under a fit. */
export function toScreen(f: Fit, x: number, y: number, z: number) {
  const v = y * Math.cos(PITCH) - z * Math.sin(PITCH);
  return { x: f.w / 2 + x * f.ppw, y: f.sy + (f.cyv - v) * f.ppw };
}

export interface StandPoint { x: number; y: number; top: number }
/** Each stand on the break's stage: its kiosk (counter height), and the y of the spot above it. */
export function standPoints(w: number, stage: { top: number; bottom: number }): StandPoint[] {
  const f = fitStage(w, stage.top, stage.bottom);
  return FACILITIES.map((fc) => ({ ...toScreen(f, fc.x, 2, fc.z), top: toScreen(f, fc.x, 11, fc.z).y }));
}

// Where each stand's badge goes and what a tap on it hits: a 44x44 target per stand that needs work. On a tall stage
// the badge sits at its stand (outside a side stand, above an end stand), and good stands get a target there too where
// it fits (a tap says GOOD). When stands crowd (a short phone) the badges fan out into the side margins, a grid per
// side in north-to-south order, each with a leader to its stand.
export const TARGET = 44;
const TARGET_GAP = 4;
export interface Area { left: number; right: number; top: number; bottom: number }
export interface StandTarget extends Box { facility: number; bx: number; by: number } // hit box, badge centre
export interface StandLayout { targets: StandTarget[]; fanned: boolean }

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inArea = (a: Box, r: Area) => a.x >= r.left && a.x + a.w <= r.right && a.y >= r.top && a.y + a.h <= r.bottom;
const outward = (i: number) => (FACILITIES[i].side === 'west' ? -1 : FACILITIES[i].side === 'east' ? 1 : 0);
const target = (facility: number, bx: number, by: number): StandTarget => ({
  facility, bx, by, x: bx - TARGET / 2, y: by - TARGET / 2, w: TARGET, h: TARGET,
});

export function standTargets(pts: StandPoint[], marked: boolean[], area: Area): StandLayout {
  const clampX = (x: number) => Math.max(area.left + TARGET / 2, Math.min(area.right - TARGET / 2, x));
  const clampY = (y: number) => Math.max(area.top + TARGET / 2, Math.min(area.bottom - TARGET / 2, y));
  const at = pts.map((p, i) => (outward(i)
    ? target(i, clampX(p.x + outward(i) * 22), clampY(p.y - 2))
    : target(i, clampX(p.x), clampY(p.top - 12))));
  // a target at its stand must stay on the stage and off every other stand, so a tap on a stand is never another's
  const fits = (t: StandTarget) => inArea(t, area) && pts.every((p, j) => j === t.facility || !(p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h));
  const need = at.filter((t) => marked[t.facility]);
  if (need.every((t) => fits(t) && need.every((u) => u === t || !overlap(t, u)))) {
    const targets = [...need];
    for (const t of at) if (!marked[t.facility] && fits(t) && targets.every((u) => !overlap(t, u))) targets.push(t);
    return { targets, fanned: false };
  }
  const cx = (area.left + area.right) / 2;
  const step = TARGET + TARGET_GAP;
  const rows = Math.max(1, Math.floor((area.bottom - area.top + TARGET_GAP) / step));
  const targets: StandTarget[] = [];
  for (const dir of [-1, 1]) {
    // this side's stands that need work (an end stand goes to its own half), north first
    const members = pts.map((_, i) => i)
      .filter((i) => marked[i] && (outward(i) || Math.sign(pts[i].x - cx)) === dir)
      .sort((a, b) => pts[a].y - pts[b].y);
    if (!members.length) continue;
    const sideXs = pts.flatMap((p, i) => (outward(i) === dir ? [p.x] : []));
    const cols = Math.ceil(members.length / rows);
    const blockW = cols * step - TARGET_GAP;
    const blockH = Math.ceil(members.length / cols) * step - TARGET_GAP;
    const meanY = members.reduce((a, i) => a + pts[i].y, 0) / members.length;
    const top = Math.max(area.top, Math.min(area.bottom - blockH, meanY - blockH / 2));
    // the inner column hugs the side stands; the block moves in over them only if the margin is too narrow
    const inner = dir < 0
      ? Math.max(Math.min(...sideXs) - 6, area.left + blockW)
      : Math.min(Math.max(...sideXs) + 6, area.right - blockW);
    members.forEach((i, k) => {
      const r = Math.floor(k / cols), c = k % cols;
      targets.push(target(i, inner + dir * (TARGET / 2 + c * step), top + TARGET / 2 + r * step));
    });
  }
  return { targets, fanned: true };
}

/** The stand a tap at (x, y) is for: the target it lands in; or, with the badges fanned out, a good stand right under
 * the finger (a tap there can only be refused: GOOD). */
export function standAt(L: StandLayout, pts: StandPoint[], x: number, y: number): number | null {
  const t = L.targets.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  if (t) return t.facility;
  if (!L.fanned) return null;
  let best: number | null = null;
  pts.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= 14 && !L.targets.some((u) => u.facility === i) && (best === null || d < Math.hypot(pts[best].x - x, pts[best].y - y))) best = i;
  });
  return best;
}

/** The one word shown on (or popped over) anything an order can't be placed on. */
export const REFUSAL_WORD: Record<Refusal, string> = {
  slots: 'FULL', money: 'NO CASH', bench: 'BENCH FULL', maxed: 'MAXED', good: 'GOOD', dup: 'ORDERED', lastActive: 'NEEDED',
};

/** What a staffer is called on a slot, in one word: his first name, without the nickname ("Big Sal" is SAL). */
export function callName(name: string): string {
  const w = name.toUpperCase().split(' ');
  const last = w[w.length - 1];
  return w.length === 1 || last.includes('-') ? w[0] : last;
}

// His call name, unless someone else on the crew or the board answers to it too: then his full name (the one whose
// whole name it is keeps it).
function nameOnSlot(b: Break, m: StaffMember): string {
  const n = callName(m.name);
  if (m.name.toUpperCase() === n) return n;
  const shared = [...b.season.crew, ...b.board.map((c) => c.member)].some((p) => p !== m && callName(p.name) === n);
  return shared ? m.name.toUpperCase() : n;
}

/** A slot's two-word label: PATCH 104, TRAIN DEE, HIRE SAL, PLUMBING 2 (the level the system goes to). */
export function slotLabel(b: Break, o: Order): string {
  switch (o.kind) {
    case 'patch': return `PATCH ${101 + FACILITIES[o.facility].sectionId}`;
    case 'train': return `TRAIN ${nameOnSlot(b, o.staff)}`;
    case 'hire': return `HIRE ${nameOnSlot(b, b.board[o.candidate].member)}`;
    case 'upgrade': return `${o.system.toUpperCase()} ${b.season.infra.systems[o.system] + 1}`;
  }
}
