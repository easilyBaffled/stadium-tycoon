// Stadium systems (levels 1-3) and per-stand wear set how often each stand rolls trouble.
import type { ProblemKind, System } from './kinds.ts';
import type { FacilityType } from './layout.ts';
import type { Phase } from './sim.ts';

export type Wear = 'good' | 'worn' | 'failing';
export type SysLevel = 1 | 2 | 3;
export interface Infra { systems: Record<System, SysLevel>; wear: Wear[] }

export const SYSTEM_MULT: Record<SysLevel, number> = { 1: 1.0, 2: 0.7, 3: 0.45 };
export const WEAR_MULT: Record<Wear, number> = { good: 0.6, worn: 1.0, failing: 1.8 };
export const BIG_CHANCE: Record<Wear, number> = { good: 0.15, worn: 0.3, failing: 0.6 };
export const PHASE_TROUBLE: Record<Phase, number> = {
  title: 0, pregame: 0.6, q1: 0.9, q2: 1.0, half: 2.2, q3: 1.0, q4: 1.1, final: 0, relocated: 0,
};
// Per stand, per kind, per second. Tuned in Task 8 (was 0.006).
export const BASE_RATE = 0.024;

const SYSTEM_OF: Record<ProblemKind, System | null> = {
  geyser: 'plumbing', fire: 'grills', foam: 'taps', gulls: 'netting', cannon: null, line: null,
};

export function systemOf(kind: ProblemKind): System | null {
  return SYSTEM_OF[kind];
}

export function troubleRate(
  infra: Infra, facilityId: number, kind: ProblemKind, phase: Phase, pressure: number,
): number {
  const sys = systemOf(kind);
  const sysMult = sys ? SYSTEM_MULT[infra.systems[sys]] : 1;
  return BASE_RATE * sysMult * WEAR_MULT[infra.wear[facilityId]] * PHASE_TROUBLE[phase] * pressure;
}

export function bigChance(infra: Infra, facilityId: number): number {
  return BIG_CHANCE[infra.wear[facilityId]];
}

export function cloneInfra(i: Infra): Infra {
  return { systems: { ...i.systems }, wear: [...i.wear] };
}

/** Wear between games. Tuned by scripts/season.ts (S8): big trouble already drops a median 5 stands in game 1, so only the busiest stands (45+) add to it. */
export const WEAR_RULE = { served: 45 };

const STAND_SYSTEM: Record<FacilityType, System | null> = { bath: 'plumbing', dogs: 'grills', beer: 'taps', merch: null };
const WEAR_STEP: Record<Wear, Wear> = { good: 'worn', worn: 'failing', failing: 'failing' };

/** Each stand drops one step when busy (served >= WEAR_RULE.served) or hit by a big problem; a Lv3 system needs both. Merch never wears. */
export function wearAfterGame(
  infra: Infra, stands: { type: FacilityType; served: number; bigSeen: boolean }[],
): Wear[] {
  return infra.wear.map((w, i) => {
    const st = stands[i];
    const sys = st ? STAND_SYSTEM[st.type] : null;
    if (!st || !sys) return w;
    const busy = st.served >= WEAR_RULE.served;
    const hit = infra.systems[sys] === 3 ? busy && st.bigSeen : busy || st.bigSeen;
    return hit ? WEAR_STEP[w] : w;
  });
}
