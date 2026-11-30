// Staff as named people: per-kind xp, an applied level, specialties. XP banks during a game;
// cashIn() turns it into levels and specialties (between games, and when a crew is seeded).
import type { Size, XpKind } from './kinds.ts';
import type { FixContext, QuirkId } from './quirks.ts';
import { quirkFixMult, quirkRunMult } from './quirks.ts';
import { postById, standingSpot } from './posts.ts';
import { pick } from './rng.ts';
import type { Rng } from './rng.ts';

// Growth, tuned by scripts/season.ts: a busy game banks ~10 xp for a generalist (~28 for Big Sal), so busy staff gain a level
// every game or two (S1, S9), and a specialty (SPECIALTY_XP in one kind) usually forms by game 2 or 3 (S2, S3, balance check 5).
export const LEVEL_XP = [0, 30, 90, 190, 340];
export const FIX_MULT = [1.8, 1.4, 1.0, 0.8, 0.65];
export const RUN_SPEED = [34, 40, 46, 51, 56];
export const WAGE = [600, 900, 1350, 1950, 2700]; // per game; a crew's wages run 10-15% of a game's revenue
export const SPECIALTY_XP = 6;
export const SECOND_SPECIALTY = { level: 4, xp: 20 };
export const BASE_FIX = { small: 2, big: 5 } as const;

export const XP_KINDS: XpKind[] = ['plumbing', 'grills', 'taps', 'netting', 'cannon', 'service'];

export type Level = 1 | 2 | 3 | 4 | 5;

export interface StaffMember {
  id: number;
  name: string;
  lv: Level; // applied level; xp past it is banked
  xp: Record<XpKind, number>;
  specialties: XpKind[];
  quirks: QuirkId[];
  postId: string;
  state: 'posted' | 'run' | 'work' | 'move';
  x: number; z: number; tx: number; tz: number;
  problemId: number | null;
  facilityId: number | null;
  workT: number;
  hesitate: number;
  career: { bigPlumbing: number; gullFixesSinceFear: number };
  game: { halfFixes: number; distance: number; closeQ4Posted: number };
}

export type Growth = { type: 'levelup'; level: number } | { type: 'specialty'; kind: XpKind };
export interface StaffSeed { name: string; xp?: Partial<Record<XpKind, number>>; quirks?: QuirkId[]; postId: string }

const zeroXp = (): Record<XpKind, number> => ({ plumbing: 0, grills: 0, taps: 0, netting: 0, cannon: 0, service: 0 });

export function totalXp(m: StaffMember): number {
  return XP_KINDS.reduce((s, k) => s + m.xp[k], 0);
}

export const level = (m: StaffMember): Level => m.lv;

/** The level total xp has earned, applied or not. */
export function xpLevel(m: StaffMember): Level {
  const t = totalXp(m);
  let lv = 1;
  for (let i = 1; i < LEVEL_XP.length; i++) if (t >= LEVEL_XP[i]) lv = i + 1;
  return lv as Level;
}

export function bankXp(m: StaffMember, kind: XpKind, amount: number): void {
  m.xp[kind] += amount;
}

/** The specialty cashing in would add at level `lv`: most xp first, ties in XP_KINDS order. */
export function nextSpecialty(m: StaffMember, lv: Level = m.lv): XpKind | null {
  const need = m.specialties.length === 0 ? SPECIALTY_XP
    : m.specialties.length === 1 && lv >= SECOND_SPECIALTY.level ? SECOND_SPECIALTY.xp : Infinity;
  let best: XpKind | null = null;
  for (const k of XP_KINDS) {
    if (m.specialties.includes(k) || m.xp[k] < need) continue;
    if (best === null || m.xp[k] > m.xp[best]) best = k;
  }
  return best;
}

/** Between games: banked levels first, then specialties. */
export function cashIn(m: StaffMember): Growth[] {
  const out: Growth[] = [];
  const target = xpLevel(m);
  while (m.lv < target) {
    m.lv = (m.lv + 1) as Level;
    out.push({ type: 'levelup', level: m.lv });
  }
  for (let k = nextSpecialty(m); k; k = nextSpecialty(m)) {
    m.specialties.push(k);
    out.push({ type: 'specialty', kind: k });
  }
  return out;
}

export const levelReady = (m: StaffMember): boolean => xpLevel(m) > m.lv;

export const specialtyReady = (m: StaffMember): XpKind | null => nextSpecialty(m, xpLevel(m));

/** 0..1 toward the next applied level; full once that level is banked, and at Lv5. */
export function levelProgress(m: StaffMember): number {
  if (m.lv >= 5) return 1;
  const lo = LEVEL_XP[m.lv - 1];
  return Math.min(1, (totalXp(m) - lo) / (LEVEL_XP[m.lv] - lo));
}

export function primarySpecialty(m: StaffMember): XpKind | 'generic' {
  return m.specialties[0] ?? 'generic';
}

export const wage = (m: StaffMember): number => WAGE[level(m) - 1];

export const runSpeed = (m: StaffMember): number => RUN_SPEED[level(m) - 1] * quirkRunMult(m.quirks);

export function fixSeconds(m: StaffMember, kind: XpKind, size: Size, ctx: FixContext): number {
  return BASE_FIX[size] * FIX_MULT[level(m) - 1] * (m.specialties.includes(kind) ? 0.5 : 1) * quirkFixMult(m.quirks, kind, ctx);
}

/** Readies a carried staffer for a new game: fresh per-game state, same person. */
export function resetForGame(m: StaffMember, id: number): void {
  m.id = id;
  m.state = 'posted';
  m.problemId = null;
  m.facilityId = null;
  m.workT = 0;
  m.hesitate = 0;
  m.game = { halfFixes: 0, distance: 0, closeQ4Posted: 0 };
}

export function makeStaff(id: number, seed: StaffSeed): StaffMember {
  const post = postById(seed.postId);
  const spot = standingSpot(post, 0);
  const m: StaffMember = {
    id, name: seed.name, lv: 1, xp: zeroXp(), specialties: [], quirks: [...(seed.quirks ?? [])],
    postId: seed.postId, state: 'posted', x: spot.x, z: spot.z, tx: spot.x, tz: spot.z,
    problemId: null, facilityId: null, workT: 0, hesitate: 0,
    career: { bigPlumbing: 0, gullFixesSinceFear: 0 },
    game: { halfFixes: 0, distance: 0, closeQ4Posted: 0 },
  };
  for (const k of XP_KINDS) bankXp(m, k, seed.xp?.[k] ?? 0);
  cashIn(m); // a seeded crew arrives with its xp already cashed in
  return m;
}

const FIRST_NAMES = ['Dee', 'Sal', 'Bev', 'Marcus', 'Lupe', 'Gus', 'Tonya', 'Ruben', 'Maya', 'Hank', 'Priya', 'Walt'];
const NICKNAMES = ['Big', 'Sparky', 'Lefty', 'Doc', 'Rookie', 'Mama', 'Slick', 'Tiny'];

export function nameFor(rng: Rng): string {
  const first = pick(rng, FIRST_NAMES);
  return rng() < 0.4 ? `${pick(rng, NICKNAMES)} ${first}` : first;
}
