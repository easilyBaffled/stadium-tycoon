import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSeason, type Season } from './season.ts';
import { COST, TRAIN_XP, BENCH_MAX, ORDER_SLOTS } from './economy.ts';
import {
  openBreak, addOrder, cancelOrder, canOrder, release, closeBreak, spent, available, orderCost,
  projectedWear, projectedSystem, orderIndex, canRelease, whyNot, type Break,
} from './break.ts';
import { makeStaff } from './staff.ts';

const HIRE_QUIRKS = ['hums', 'loudmouth', 'superstitious', 'speedDemon'];
function fresh(seed = 1, money = 10 * COST.upgrade[3]): Break { // default: enough for any three orders
  const s = newSeason(seed);
  s.game = 1;
  s.money = money;
  return openBreak(s);
}
const wornStands = (s: Season): number[] => s.infra.wear.flatMap((w, i) => (w === 'worn' ? [i] : []));

test('the board: two Lv1 generalists and one Lv2-3 specialist, each with one hire quirk', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const b = fresh(seed);
    assert.equal(b.board.length, 3);
    const gens = b.board.filter(c => c.member.lv === 1);
    const specs = b.board.filter(c => c.member.lv > 1);
    assert.equal(gens.length, 2);
    for (const g of gens) {
      assert.equal(g.member.specialties.length, 0);
      assert.equal(g.cost, COST.hireGeneralist);
    }
    assert.equal(specs.length, 1);
    const sp = specs[0];
    assert.ok(sp.member.lv === 2 || sp.member.lv === 3);
    assert.equal(sp.member.specialties.length, 1);
    assert.equal(sp.cost, COST.hireSpecialist[sp.member.lv as 2 | 3]);
    const names = [...b.season.crew, ...b.board].map(x => ('member' in x ? x.member : x).name);
    assert.equal(new Set(names).size, names.length);
    for (const c of b.board) {
      assert.equal(c.member.quirks.length, 1);
      assert.ok(HIRE_QUIRKS.includes(c.member.quirks[0]));
      assert.equal(c.member.postId, 'STAFF');
    }
  }
});

test('the board is seeded: same season, same board', () => {
  const a = fresh(3), b = fresh(3);
  assert.deepEqual(a.board.map(c => [c.member.name, c.member.lv, c.cost]), b.board.map(c => [c.member.name, c.member.lv, c.cost]));
});

test('three slots', () => {
  const b = fresh();
  const [a, c] = wornStands(b.season);
  assert.equal(addOrder(b, { kind: 'hire', candidate: 0 }), true);
  assert.equal(addOrder(b, { kind: 'patch', facility: a }), true);
  assert.equal(addOrder(b, { kind: 'patch', facility: c }), true);
  assert.equal(b.orders.length, ORDER_SLOTS);
  assert.equal(addOrder(b, { kind: 'upgrade', system: 'plumbing' }), 'slots');
  assert.equal(b.orders.length, ORDER_SLOTS);
});

test('money binds and nothing is charged on refusal', () => {
  const b = fresh(1, COST.patch.worn);
  const [a] = wornStands(b.season);
  assert.equal(addOrder(b, { kind: 'patch', facility: a }), true);
  assert.equal(addOrder(b, { kind: 'upgrade', system: 'plumbing' }), 'money');
  assert.equal(available(b), 0);
  assert.equal(spent(b), COST.patch.worn);
  assert.equal(b.orders.length, 1);
  assert.equal(b.season.money, COST.patch.worn);

  const broke = fresh(1, -500);
  const [w] = wornStands(broke.season);
  for (const o of [
    { kind: 'hire', candidate: 0 }, { kind: 'train', staff: broke.season.crew[1], xp: 'taps' },
    { kind: 'patch', facility: w }, { kind: 'upgrade', system: 'plumbing' },
  ] as const) assert.equal(addOrder(broke, o), 'money');
  assert.equal(broke.orders.length, 0);
});

test('refusal precedence: slots, then order checks, then money', () => {
  const b = fresh(1, 0);
  const [a] = wornStands(b.season);
  assert.equal(canOrder(b, { kind: 'patch', facility: a }), 'money');
  const good = b.season.infra.wear.findIndex(w => w === 'good');
  assert.equal(canOrder(b, { kind: 'patch', facility: good }), 'good');
  b.season.infra.systems.plumbing = 3;
  assert.equal(canOrder(b, { kind: 'upgrade', system: 'plumbing' }), 'maxed');
  const rich = fresh();
  for (let i = 0; i < ORDER_SLOTS; i++) rich.orders.push({ kind: 'train', staff: rich.season.crew[i], xp: 'taps' });
  rich.season.money = 0;
  assert.equal(canOrder(rich, { kind: 'upgrade', system: 'plumbing' }), 'slots');
});

test('cancel refunds', () => {
  const b = fresh();
  const [a] = wornStands(b.season);
  addOrder(b, { kind: 'patch', facility: a });
  assert.ok(spent(b) > 0);
  cancelOrder(b, 0);
  assert.equal(spent(b), 0);
  assert.equal(b.orders.length, 0);
  assert.equal(addOrder(b, { kind: 'patch', facility: a }), true);
});

test('one order per candidate, stand, system and trainee', () => {
  const b = fresh();
  const [a] = wornStands(b.season);
  assert.equal(addOrder(b, { kind: 'hire', candidate: 1 }), true);
  assert.equal(addOrder(b, { kind: 'hire', candidate: 1 }), 'dup');
  assert.equal(addOrder(b, { kind: 'patch', facility: a }), true);
  assert.equal(addOrder(b, { kind: 'patch', facility: a }), 'dup');
  const c = fresh();
  assert.equal(addOrder(c, { kind: 'upgrade', system: 'taps' }), true);
  assert.equal(addOrder(c, { kind: 'upgrade', system: 'taps' }), 'dup');
  const d = fresh();
  assert.equal(addOrder(d, { kind: 'train', staff: d.season.crew[1], xp: 'taps' }), true);
  assert.equal(addOrder(d, { kind: 'train', staff: d.season.crew[1], xp: 'grills' }), 'dup');
});

test('patch needs wear, upgrade stops at Lv3', () => {
  const b = fresh();
  const good = b.season.infra.wear.findIndex(w => w === 'good');
  assert.equal(addOrder(b, { kind: 'patch', facility: good }), 'good');
  b.season.infra.systems.grills = 3;
  assert.equal(addOrder(b, { kind: 'upgrade', system: 'grills' }), 'maxed');
});

test('failing stands cost more to patch', () => {
  const b = fresh();
  const [a] = wornStands(b.season);
  const worn = orderCost(b, { kind: 'patch', facility: a });
  b.season.infra.wear[a] = 'failing';
  assert.equal(worn, COST.patch.worn);
  assert.equal(orderCost(b, { kind: 'patch', facility: a }), COST.patch.failing);
});

test('the bench caps at 6', () => {
  const b = fresh();
  b.season.crew.push(makeStaff(10, { name: 'Extra', postId: 'STAFF' }));
  assert.equal(b.season.crew.length, BENCH_MAX - 1);
  assert.equal(addOrder(b, { kind: 'hire', candidate: 0 }), true);
  assert.equal(addOrder(b, { kind: 'hire', candidate: 1 }), 'bench');
});

test('someone has to play', () => {
  // training can't bench the whole crew (a staffer sitting out already doesn't count as active)
  const c = fresh();
  const cr = c.season.crew;
  c.season.sittingOut = [cr[3]];
  assert.equal(addOrder(c, { kind: 'train', staff: cr[0], xp: 'taps' }), true);
  assert.equal(addOrder(c, { kind: 'train', staff: cr[1], xp: 'taps' }), true);
  assert.equal(addOrder(c, { kind: 'train', staff: cr[2], xp: 'taps' }), 'lastActive');
  assert.equal(c.orders.length, 2);

  // releasing down to one active refuses the last
  const r = fresh();
  const [a, d, m, l] = r.season.crew;
  assert.equal(release(r, a), true);
  assert.equal(release(r, d), true);
  assert.equal(release(r, m), true);
  assert.equal(release(r, l), false);
  assert.deepEqual(r.season.crew, [l]);

  // a lone active staffer can't be trained either
  const t = fresh();
  t.season.crew = [t.season.crew[0]];
  assert.equal(addOrder(t, { kind: 'train', staff: t.season.crew[0], xp: 'taps' }), 'lastActive');
});

test('releasing drops his pending orders', () => {
  const b = fresh();
  const dee = b.season.crew[1];
  assert.equal(addOrder(b, { kind: 'train', staff: dee, xp: 'taps' }), true);
  assert.ok(spent(b) > 0);
  assert.equal(release(b, dee), true);
  assert.equal(b.orders.length, 0);
  assert.equal(spent(b), 0);
  assert.ok(!b.season.crew.includes(dee));
  closeBreak(b);
  assert.ok(!b.season.sittingOut.includes(dee));
});

test('closeBreak applies every order', () => {
  const b = fresh();
  const s = b.season;
  const marco = s.crew[2];
  const crewBefore = s.crew.length;
  const money0 = s.money;
  const xp0 = marco.xp.netting;
  const cand = b.board[0];
  addOrder(b, { kind: 'hire', candidate: 0 });
  addOrder(b, { kind: 'train', staff: marco, xp: 'netting' });
  addOrder(b, { kind: 'patch', facility: 3 });
  const first = spent(b);
  assert.equal(first, cand.cost + COST.train + COST.patch.worn);
  closeBreak(b);
  assert.equal(s.crew.length, crewBefore + 1);
  assert.equal(s.crew[s.crew.length - 1], cand.member);
  assert.equal(cand.member.postId, 'STAFF');
  assert.equal(new Set(s.crew.map(m => m.id)).size, s.crew.length);
  assert.equal(marco.xp.netting, xp0 + TRAIN_XP);
  assert.ok(s.sittingOut.includes(marco));
  assert.equal(s.infra.wear[3], 'good');

  const b2 = openBreak(s);
  addOrder(b2, { kind: 'upgrade', system: 'plumbing' });
  const second = spent(b2);
  closeBreak(b2);
  assert.equal(s.infra.systems.plumbing, 2);
  assert.equal(s.money, money0 - first - second);
});

test('projected state previews the orders', () => {
  const b = fresh();
  addOrder(b, { kind: 'patch', facility: 3 });
  addOrder(b, { kind: 'upgrade', system: 'netting' });
  assert.equal(projectedWear(b, 3), 'good');
  assert.equal(b.season.infra.wear[3], 'worn');
  assert.equal(projectedSystem(b, 'netting'), 2);
  assert.equal(b.season.infra.systems.netting, 1);
  assert.equal(projectedSystem(b, 'taps'), 1);
});

test('orderIndex finds the pending order for a candidate, stand, system or trainee', () => {
  const b = fresh();
  const [a] = wornStands(b.season);
  const dee = b.season.crew[1];
  assert.equal(orderIndex(b, { kind: 'patch', facility: a }), -1);
  addOrder(b, { kind: 'patch', facility: a });
  addOrder(b, { kind: 'hire', candidate: 2 });
  addOrder(b, { kind: 'train', staff: dee, xp: 'taps' });
  assert.equal(orderIndex(b, { kind: 'patch', facility: a }), 0);
  assert.equal(orderIndex(b, { kind: 'hire', candidate: 2 }), 1);
  assert.equal(orderIndex(b, { kind: 'hire', candidate: 0 }), -1);
  assert.equal(orderIndex(b, { kind: 'train', staff: dee, xp: 'grills' }), 2, 'a trainee matches whatever the kind');
  assert.equal(orderIndex(b, { kind: 'upgrade', system: 'taps' }), -1);
  cancelOrder(b, 0);
  assert.equal(orderIndex(b, { kind: 'hire', candidate: 2 }), 0);
  assert.equal(b.orders.length, 2, 'read-only');
});

test('canRelease says what release would do, without releasing', () => {
  const r = fresh();
  const [a, d, m, l] = r.season.crew;
  assert.equal(canRelease(r, a), true);
  assert.equal(r.season.crew.length, 4, 'read-only');
  release(r, a);
  assert.equal(canRelease(r, a), false, 'already gone');
  addOrder(r, { kind: 'train', staff: d, xp: 'taps' });
  addOrder(r, { kind: 'train', staff: m, xp: 'taps' });
  assert.equal(canRelease(r, l), false, 'the last one who would play');
  assert.equal(release(r, l), false);
  assert.equal(canRelease(r, d), true, 'a trainee is not playing anyway');
});

test('whyNot: the reason worth showing, which outlasts full slots (dup, maxed, good) before FULL', () => {
  const b = fresh();
  const s = b.season;
  const [a, c, d] = wornStands(s);
  const good = s.infra.wear.findIndex(w => w === 'good');
  s.infra.systems.grills = 3;
  assert.equal(whyNot(b, { kind: 'patch', facility: a }), null);
  assert.equal(whyNot(b, { kind: 'patch', facility: good }), 'good');
  assert.equal(whyNot(b, { kind: 'upgrade', system: 'grills' }), 'maxed');
  addOrder(b, { kind: 'patch', facility: a });
  addOrder(b, { kind: 'patch', facility: c });
  addOrder(b, { kind: 'hire', candidate: 0 });
  assert.equal(canOrder(b, { kind: 'upgrade', system: 'grills' }), 'slots', 'canOrder is unchanged');
  assert.equal(whyNot(b, { kind: 'upgrade', system: 'grills' }), 'maxed');
  assert.equal(whyNot(b, { kind: 'patch', facility: good }), 'good');
  assert.equal(whyNot(b, { kind: 'patch', facility: a }), 'dup');
  assert.equal(whyNot(b, { kind: 'patch', facility: d }), 'slots');
  assert.equal(whyNot(b, { kind: 'upgrade', system: 'taps' }), 'slots');
  assert.equal(b.orders.length, 3, 'read-only');
  const broke = fresh(1, 0);
  assert.equal(whyNot(broke, { kind: 'patch', facility: a }), 'money');
});
