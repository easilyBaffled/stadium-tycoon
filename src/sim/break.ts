// The break between games: a seeded hiring board and up to ORDER_SLOTS pending work orders.
// Nothing touches the season until closeBreak(); releasing a staffer is the one immediate, free action.
import { gameSeed, type Season } from './season.ts';
import { makeStaff, nameFor, bankXp, LEVEL_XP, SPECIALTY_XP, type StaffMember } from './staff.ts';
import { mulberry32, pick } from './rng.ts';
import { COST, TRAIN_XP, ORDER_SLOTS, BENCH_MAX } from './economy.ts';
import type { System, XpKind } from './kinds.ts';
import type { QuirkId } from './quirks.ts';
import type { SysLevel, Wear } from './infra.ts';

export interface Candidate { member: StaffMember; cost: number }
export type Order =
  | { kind: 'hire'; candidate: number }
  | { kind: 'train'; staff: StaffMember; xp: XpKind }
  | { kind: 'patch'; facility: number }
  | { kind: 'upgrade'; system: System };
export type Refusal = 'slots' | 'money' | 'bench' | 'dup' | 'lastActive' | 'maxed' | 'good';
export interface Break { season: Season; board: Candidate[]; orders: Order[] }

const HIRE_QUIRKS: QuirkId[] = ['hums', 'loudmouth', 'superstitious', 'speedDemon'];
const SPECIALTIES: System[] = ['plumbing', 'grills', 'taps', 'netting'];

export function openBreak(s: Season): Break {
  const r = mulberry32(gameSeed(s) * 13 + 5);
  const taken = new Set(s.crew.map(m => m.name));
  let id = Math.max(-1, ...s.crew.map(m => m.id)) + 1;
  const hire = (lv: 1 | 2 | 3, kind?: XpKind): Candidate => {
    let name = nameFor(r);
    for (let tries = 0; taken.has(name) && tries < 100; tries++) name = nameFor(r);
    taken.add(name);
    const xp = kind ? { [kind]: Math.max(SPECIALTY_XP, LEVEL_XP[lv - 1]) } : {};
    const member = makeStaff(id++, { name, xp, quirks: [pick(r, HIRE_QUIRKS)], postId: 'STAFF' });
    return { member, cost: lv === 1 ? COST.hireGeneralist : COST.hireSpecialist[lv] };
  };
  const board = [hire(1), hire(1)];
  const lv = r() < 0.5 ? 2 : 3;
  board.push(hire(lv, pick(r, SPECIALTIES)));
  return { season: s, board, orders: [] };
}

export function orderCost(b: Break, o: Order): number {
  const { infra } = b.season;
  switch (o.kind) {
    case 'hire': return b.board[o.candidate].cost;
    case 'train': return COST.train;
    case 'patch': return infra.wear[o.facility] === 'failing' ? COST.patch.failing : COST.patch.worn;
    case 'upgrade': return COST.upgrade[(infra.systems[o.system] + 1) as 2 | 3] ?? 0;
  }
}

export const spent = (b: Break): number => b.orders.reduce((t, o) => t + orderCost(b, o), 0);
export const available = (b: Break): number => b.season.money - spent(b);

/** Crew who will play the next game: not already sitting out, not named by a pending train order. */
function activeCount(b: Break, extraTrainee?: StaffMember): number {
  const trainees = new Set<StaffMember>(b.orders.flatMap(o => (o.kind === 'train' ? [o.staff] : [])));
  if (extraTrainee) trainees.add(extraTrainee);
  return b.season.crew.filter(m => !b.season.sittingOut.includes(m) && !trainees.has(m)).length;
}

const same = (a: Order, o: Order): boolean => {
  switch (o.kind) {
    case 'hire': return a.kind === 'hire' && a.candidate === o.candidate;
    case 'train': return a.kind === 'train' && a.staff === o.staff;
    case 'patch': return a.kind === 'patch' && a.facility === o.facility;
    case 'upgrade': return a.kind === 'upgrade' && a.system === o.system;
  }
};

/** Index of the pending order for the same candidate, stand, system or trainee as `o`, or -1. Read-only. */
export function orderIndex(b: Break, o: Order): number {
  return b.orders.findIndex(x => same(x, o));
}

/** Refusals in order: slots, then what is wrong with the order itself, then money. */
export function canOrder(b: Break, o: Order): true | Refusal {
  if (b.orders.length >= ORDER_SLOTS) return 'slots';
  if (orderIndex(b, o) >= 0) return 'dup';
  const { infra, crew } = b.season;
  if (o.kind === 'upgrade' && infra.systems[o.system] >= 3) return 'maxed';
  if (o.kind === 'patch' && infra.wear[o.facility] === 'good') return 'good';
  if (o.kind === 'hire' && crew.length + b.orders.filter(x => x.kind === 'hire').length >= BENCH_MAX) return 'bench';
  if (o.kind === 'train' && activeCount(b, o.staff) < 1) return 'lastActive';
  if (orderCost(b, o) > available(b)) return 'money';
  return true;
}

/** The reason worth showing when canOrder refuses, or null when the order can be placed. Read-only. With the slots full,
 * an order already placed is 'dup', a system at Lv3 'maxed' and a good stand 'good': freeing a slot won't change those. */
export function whyNot(b: Break, o: Order): Refusal | null {
  const r = canOrder(b, o);
  if (r === true) return null;
  if (r !== 'slots') return r;
  if (orderIndex(b, o) >= 0) return 'dup';
  if (o.kind === 'upgrade' && b.season.infra.systems[o.system] >= 3) return 'maxed';
  if (o.kind === 'patch' && b.season.infra.wear[o.facility] === 'good') return 'good';
  return r;
}

export function addOrder(b: Break, o: Order): true | Refusal {
  const r = canOrder(b, o);
  if (r === true) b.orders.push(o);
  return r;
}

export function cancelOrder(b: Break, index: number): void {
  b.orders.splice(index, 1);
}

/** Whether release() would let him go: he is on the crew and not the last staffer who would play. Read-only. */
export function canRelease(b: Break, m: StaffMember): boolean {
  const s = b.season;
  if (!s.crew.includes(m)) return false;
  const active = !s.sittingOut.includes(m) && !b.orders.some(o => o.kind === 'train' && o.staff === m);
  return !(active && activeCount(b) <= 1);
}

/** Immediate and free. Refused if he is the last staffer who would play; drops any pending order naming him. */
export function release(b: Break, m: StaffMember): boolean {
  const s = b.season;
  if (!canRelease(b, m)) return false;
  s.crew = s.crew.filter(x => x !== m);
  s.sittingOut = s.sittingOut.filter(x => x !== m);
  b.orders = b.orders.filter(o => !(o.kind === 'train' && o.staff === m));
  return true;
}

export function projectedWear(b: Break, facility: number): Wear {
  return b.orders.some(o => o.kind === 'patch' && o.facility === facility) ? 'good' : b.season.infra.wear[facility];
}

export function projectedSystem(b: Break, system: System): SysLevel {
  const up = b.orders.some(o => o.kind === 'upgrade' && o.system === system);
  return Math.min(3, b.season.infra.systems[system] + (up ? 1 : 0)) as SysLevel;
}

export function closeBreak(b: Break): void {
  const s = b.season;
  s.money -= spent(b);
  let id = Math.max(-1, ...s.crew.map(m => m.id)) + 1;
  for (const o of b.orders) {
    if (o.kind === 'hire') {
      const m = b.board[o.candidate].member;
      m.id = id++;
      m.postId = 'STAFF';
      s.crew.push(m);
    } else if (o.kind === 'train') {
      bankXp(o.staff, o.xp, TRAIN_XP);
      s.sittingOut.push(o.staff);
    } else if (o.kind === 'patch') s.infra.wear[o.facility] = 'good';
    else s.infra.systems[o.system] = (s.infra.systems[o.system] + 1) as SysLevel;
  }
  b.orders = [];
}
