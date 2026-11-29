import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakBot, ordersOnOffer } from './bots.ts';
import { newSeason } from './season.ts';
import { openBreak, orderCost, type Break } from './break.ts';
import { COST, ORDER_SLOTS } from './economy.ts';

function brk(money: number): Break {
  const s = newSeason(1);
  s.game = 1;
  s.money = money;
  s.infra.wear[5] = 'failing'; // worn: 0, 3; failing: 5
  return openBreak(s);
}
const rich = 10 * COST.upgrade[3];

test('breakBot none orders nothing', () => {
  const b = brk(rich);
  breakBot(b, 'none');
  assert.deepEqual(b.orders, []);
});

test('breakBot patch: failing stands first, then worn', () => {
  const b = brk(rich);
  breakBot(b, 'patch');
  assert.deepEqual(b.orders, [{ kind: 'patch', facility: 5 }, { kind: 'patch', facility: 0 }, { kind: 'patch', facility: 3 }]);
});

test('breakBot hire: the specialist if affordable, else a generalist; then patches', () => {
  const b = brk(rich);
  breakBot(b, 'hire');
  const spec = b.board.findIndex(c => c.member.lv > 1);
  assert.deepEqual(b.orders, [{ kind: 'hire', candidate: spec }, { kind: 'patch', facility: 5 }, { kind: 'patch', facility: 0 }]);
  const poor = brk(COST.hireGeneralist);
  breakBot(poor, 'hire');
  assert.equal(poor.orders.length, 1);
  const [o] = poor.orders;
  assert.ok(o.kind === 'hire' && poor.board[o.candidate].member.lv === 1);
});

test('breakBot upgrade: the lowest system, then patches', () => {
  const b = brk(rich);
  b.season.infra.systems.plumbing = 2;
  breakBot(b, 'upgrade');
  assert.deepEqual(b.orders, [{ kind: 'upgrade', system: 'grills' }, { kind: 'patch', facility: 5 }, { kind: 'patch', facility: 0 }]);
});

test('breakBot spender: each slot takes the priciest order it can afford', () => {
  const b = brk(COST.upgrade[2] + COST.patch.failing);
  breakBot(b, 'spender');
  assert.equal(b.orders.length, 2); // nothing left for a third
  assert.equal(orderCost(b, b.orders[0]), COST.upgrade[2]); // nothing on offer costs more yet: every system is Lv1
  assert.deepEqual(b.orders[1], { kind: 'patch', facility: 5 });
  const r = brk(rich);
  breakBot(r, 'spender');
  assert.equal(r.orders.length, ORDER_SLOTS);
  const costs = r.orders.map(o => orderCost(r, o));
  assert.deepEqual(costs, [...costs].sort((x, y) => y - x));
});

test('ordersOnOffer lists every hire, upgrade, patch and trainee, priciest first', () => {
  const b = brk(rich);
  const all = ordersOnOffer(b);
  const count = (k: string) => all.filter(o => o.kind === k).length;
  assert.deepEqual([count('hire'), count('upgrade'), count('patch'), count('train')], [3, 4, 3, b.season.crew.length]);
  const costs = all.map(o => orderCost(b, o));
  assert.deepEqual(costs, [...costs].sort((x, y) => y - x));
});
