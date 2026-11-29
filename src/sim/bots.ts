// Computer players for headless balancing and the ?bot= verification runs: game day and the break.
import type { Sim } from './sim.ts';
import { KIND_OF, type System, type XpKind } from './kinds.ts';
import { addOrder, orderCost, type Break, type Order } from './break.ts';
import { ORDER_SLOTS } from './economy.ts';
import type { Wear } from './infra.ts';
import type { StaffMember } from './staff.ts';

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

// ---- the break ----
export type BreakStrategy = 'none' | 'patch' | 'hire' | 'upgrade' | 'spender';

const SYSTEMS: System[] = ['plumbing', 'grills', 'taps', 'netting'];
const WORST: Record<Wear, number> = { failing: 0, worn: 1, good: 2 };

/** Patch orders for every stand that needs one, worst first (failing, then worn; ties by stand). */
function patches(b: Break): Order[] {
  return b.season.infra.wear.flatMap((w, facility) => (w === 'good' ? [] : [{ w, facility }]))
    .sort((x, y) => WORST[x.w] - WORST[y.w] || x.facility - y.facility)
    .map(({ facility }): Order => ({ kind: 'patch', facility }));
}

/** The kind he'd train in: his most xp without a specialty in it (ties in XpKind order). */
function trainKind(m: StaffMember): XpKind {
  const open = (Object.keys(m.xp) as XpKind[]).filter((k) => !m.specialties.includes(k));
  return open.reduce((a, k) => (m.xp[k] > m.xp[a] ? k : a), open[0] ?? 'service');
}

/** Every order on offer this break, priciest first; some may be refused (maxed, bench, money...). */
export function ordersOnOffer(b: Break): Order[] {
  const all: Order[] = [
    ...b.board.map((_, candidate): Order => ({ kind: 'hire', candidate })),
    ...SYSTEMS.map((system): Order => ({ kind: 'upgrade', system })),
    ...patches(b),
    ...b.season.crew.map((staff): Order => ({ kind: 'train', staff, xp: trainKind(staff) })),
  ];
  return all.sort((x, y) => orderCost(b, y) - orderCost(b, x));
}

const first = (b: Break, orders: Order[]): boolean => orders.some((o) => addOrder(b, o) === true);
const patchRest = (b: Break): void => { for (const o of patches(b)) addOrder(b, o); };

/** Fills the break's work orders for headless season runs. */
export function breakBot(b: Break, s: BreakStrategy): void {
  if (s === 'none') return;
  if (s === 'spender') {
    for (let i = 0; i < ORDER_SLOTS; i++) first(b, ordersOnOffer(b));
    return;
  }
  if (s === 'hire') {
    const spec = b.board.findIndex((c) => c.member.lv > 1);
    const gens = b.board.flatMap((c, i) => (c.member.lv === 1 ? [i] : []));
    first(b, [spec, ...gens].filter((i) => i >= 0).map((candidate): Order => ({ kind: 'hire', candidate })));
  }
  if (s === 'upgrade') {
    const sys = b.season.infra.systems;
    const lowest = [...SYSTEMS].sort((x, y) => sys[x] - sys[y])[0];
    addOrder(b, { kind: 'upgrade', system: lowest });
  }
  patchRest(b);
}
