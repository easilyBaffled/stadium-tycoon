// Staff as named people: levels from total xp, per-kind xp, specialties.
import type { Size, XpKind } from './kinds.ts';
import type { FixContext, QuirkId } from './quirks.ts';
import { quirkFixMult, quirkRunMult } from './quirks.ts';
import { postById, standingSpot } from './posts.ts';
import { pick } from './rng.ts';
import type { Rng } from './rng.ts';

export const LEVEL_XP = [0, 4, 10, 18, 30];
export const FIX_MULT = [1.8, 1.4, 1.0, 0.8, 0.65];
export const RUN_SPEED = [34, 40, 46, 51, 56];
export const WAGE = [400, 600, 900, 1300, 1800];
export const SPECIALTY_XP = 6;
export const SECOND_SPECIALTY = { level: 4, xp: 10 };
export const BASE_FIX = { small: 2, big: 5 } as const;

const XP_KINDS: XpKind[] = ['plumbing', 'grills', 'taps', 'netting', 'cannon', 'service'];

export interface StaffMember {
  id: number;
  name: string;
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

export function level(m: StaffMember): 1 | 2 | 3 | 4 | 5 {
  const t = totalXp(m);
  let lv = 1;
  for (let i = 1; i < LEVEL_XP.length; i++) if (t >= LEVEL_XP[i]) lv = i + 1;
  return lv as 1 | 2 | 3 | 4 | 5;
}

export function primarySpecialty(m: StaffMember): XpKind | 'generic' {
  return m.specialties[0] ?? 'generic';
}

export const wage = (m: StaffMember): number => WAGE[level(m) - 1];

export const runSpeed = (m: StaffMember): number => RUN_SPEED[level(m) - 1] * quirkRunMult(m.quirks);

export function fixSeconds(m: StaffMember, kind: XpKind, size: Size, ctx: FixContext): number {
  return BASE_FIX[size] * FIX_MULT[level(m) - 1] * (m.specialties.includes(kind) ? 0.5 : 1) * quirkFixMult(m.quirks, kind, ctx);
}

export function awardXp(m: StaffMember, kind: XpKind, amount: number): Growth[] {
  const out: Growth[] = [];
  const before = level(m);
  m.xp[kind] += amount;
  const after = level(m);
  for (let lv = before + 1; lv <= after; lv++) out.push({ type: 'levelup', level: lv });
  if (!m.specialties.includes(kind)) {
    const first = m.specialties.length === 0 && m.xp[kind] >= SPECIALTY_XP;
    const second = m.specialties.length === 1 && after >= SECOND_SPECIALTY.level && m.xp[kind] >= SECOND_SPECIALTY.xp;
    if (first || second) { m.specialties.push(kind); out.push({ type: 'specialty', kind }); }
  }
  return out;
}

export function makeStaff(id: number, seed: StaffSeed): StaffMember {
  const post = postById(seed.postId);
  const spot = standingSpot(post, 0);
  const m: StaffMember = {
    id, name: seed.name, xp: zeroXp(), specialties: [], quirks: [...(seed.quirks ?? [])],
    postId: seed.postId, state: 'posted', x: spot.x, z: spot.z, tx: spot.x, tz: spot.z,
    problemId: null, facilityId: null, workT: 0, hesitate: 0,
    career: { bigPlumbing: 0, gullFixesSinceFear: 0 },
    game: { halfFixes: 0, distance: 0, closeQ4Posted: 0 },
  };
  // Replay seeded xp through awardXp (largest first, ties by XP_KINDS order) so seeded and earned staff share one rule.
  const seeded = XP_KINDS.map((k, i) => ({ k, i, v: seed.xp?.[k] ?? 0 })).filter(e => e.v > 0)
    .sort((a, b) => b.v - a.v || a.i - b.i);
  for (const e of seeded) awardXp(m, e.k, e.v);
  return m;
}

const FIRST_NAMES = ['Dee', 'Sal', 'Bev', 'Marcus', 'Lupe', 'Gus', 'Tonya', 'Ruben', 'Maya', 'Hank', 'Priya', 'Walt'];
const NICKNAMES = ['Big', 'Sparky', 'Lefty', 'Doc', 'Rookie', 'Mama', 'Slick', 'Tiny'];

export function nameFor(rng: Rng): string {
  const first = pick(rng, FIRST_NAMES);
  return rng() < 0.4 ? `${pick(rng, NICKNAMES)} ${first}` : first;
}
