import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TapGate, viewKey, SETTLE_MS } from './tapGate.ts';
import { newSeason } from '../sim/season.ts';
import { openBreak, addOrder } from '../sim/break.ts';
import type { BreakView } from './hud.ts';

test('a view that has been drawn and has held still for SETTLE_MS takes taps', () => {
  const g = new TapGate();
  g.see('report', 0);
  assert.equal(g.open('report', 'report', SETTLE_MS - 1), false);
  assert.equal(g.open('report', 'report', SETTLE_MS), true);
  assert.equal(g.open('report', 'report', 60_000), true);
});

test('a double tap 250 ms apart: the screen changes after the 160 ms squash, and the second tap is dropped', () => {
  const g = new TapGate();
  g.see('report', 0);
  assert.equal(g.open('report', 'report', 5000), true); // TO THE BREAK
  g.see('break:none:-1', 5160); // later() runs the screen change
  assert.equal(g.open('break:none:-1', 'break:none:-1', 5250), false); // the second tap, where KICK OFF now is
  assert.equal(g.open('break:none:-1', 'break:none:-1', 5160 + SETTLE_MS), true); // a deliberate tap after it settles
});

test('a tap is never matched against rects drawn for a view that is gone, however long ago it changed', () => {
  const g = new TapGate();
  g.see('break:none:-1', 0);
  assert.equal(g.open('break:none:-1', 'report', 60_000), false);
  assert.equal(g.open('break:staff:2', 'break:none:-1', 60_000), false);
});

test('noting the same view again keeps its settle time; a change no one noted settles from the tap that finds it', () => {
  const g = new TapGate();
  g.see('summary', 1000);
  g.see('summary', 1300);
  assert.equal(g.open('summary', 'summary', 1000 + SETTLE_MS), true);
  assert.equal(g.open('intro', 'intro', 9000), false); // the screen changed unseen: it settles from 9000
  assert.equal(g.open('intro', 'intro', 9000 + SETTLE_MS), true);
});

const breakView = (): BreakView => ({ brk: openBreak(newSeason(5)), panel: 'none', staff: null, picking: false, sure: 0 });

test('viewKey tells the break apart by its open card, whose it is, and TRAIN\'s picker', () => {
  const v = breakView();
  const crew = v.brk.season.crew;
  const keys = [
    viewKey('break', v),
    viewKey('break', { ...v, panel: 'hire' }),
    viewKey('break', { ...v, panel: 'upgrades' }),
    viewKey('break', { ...v, panel: 'staff', staff: crew[0] }),
    viewKey('break', { ...v, panel: 'staff', staff: crew[3] }),
    viewKey('break', { ...v, panel: 'staff', staff: crew[0], picking: true }),
  ];
  assert.equal(new Set(keys).size, keys.length, keys.join(' | '));
});

test('viewKey: SURE? and a new order change targets in place and leave the key alone; off the break it is the screen', () => {
  const v: BreakView = { ...breakView(), panel: 'staff' };
  v.staff = v.brk.season.crew[1];
  const before = viewKey('break', v);
  v.sure = 2;
  assert.equal(addOrder(v.brk, { kind: 'patch', facility: 3 }), true);
  assert.equal(viewKey('break', v), before);
  assert.equal(viewKey('report', null), 'report');
  assert.equal(viewKey('posting', v), 'posting');
  assert.notEqual(viewKey('summary', null), viewKey('report', null));
});
