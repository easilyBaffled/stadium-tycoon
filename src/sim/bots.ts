// Computer players for headless balancing and the ?bot= verification runs.
import type { Sim } from './sim.ts';
import { KIND_OF } from './kinds.ts';

export type Strategy = 'nearest' | 'specialist' | 'lazy';

const REACTION_S = 1.2; // human reaction time
const IMPATIENT_S = 6; // specialist gives up waiting on big trouble after this long

export function botAct(sim: Sim, s: Strategy): void {
  if (s === 'lazy') return;
  const open = sim.problems.filter((p) => p.staffId == null).sort((a, b) => b.age - a.age);
  for (const p of open) {
    if (p.age < REACTION_S) continue;
    const avail = sim.staff.filter((m) => sim.canAssign(m.id));
    if (!avail.length) return;
    const byEta = () => avail.reduce((a, b) => (sim.etaTo(b.id, p.id) < sim.etaTo(a.id, p.id) ? b : a));
    let pick = null as (typeof avail)[number] | null;
    if (s === 'nearest') pick = byEta();
    else {
      const match = avail.filter((m) => m.specialties.includes(KIND_OF[p.kind]));
      if (match.length) pick = match.reduce((a, b) => (sim.etaTo(b.id, p.id) < sim.etaTo(a.id, p.id) ? b : a));
      else if (p.size === 'big' && p.age >= IMPATIENT_S) pick = byEta();
    }
    if (pick) sim.assign(pick.id, p.id);
  }
}
