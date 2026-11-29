import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakLayout, callName, slotLabel, REFUSAL_WORD, BREAK, type Box } from './breakLayout.ts';
import { newSeason } from '../sim/season.ts';
import { openBreak, addOrder } from '../sim/break.ts';
import { COST } from '../sim/economy.ts';

const phone = { w: 375, safeTop: 0, safeBottom: 0 };
const notch = { w: 375, safeTop: 47, safeBottom: 34 };
const bottom = (r: Box) => r.y + r.h;

test('every height from 548 (640 with a notch) to 1000: slots, bench and buttons on screen, in order, never overlapping', () => {
  for (const [frame, from] of [[phone, 548], [notch, 640]] as const) {
    for (let h = from; h <= 1000; h += 2) {
      const L = breakLayout({ ...frame, h });
      const at = `${h}${frame.safeTop ? ' notch' : ''}`;
      assert.ok(L.title.y >= frame.safeTop, `${at}: title under the safe area`);
      assert.ok(bottom(L.title) < L.mood.y && L.mood.y === L.money.y && bottom(L.mood) < L.slots[0].y, `${at}: title, mood row, slots`);
      assert.equal(L.slots.length, 3);
      for (const s of L.slots) assert.ok(s.h >= 44 && s.w >= 44 && s.x >= 0 && s.x + s.w <= frame.w, `${at}: slot ${JSON.stringify(s)}`);
      assert.ok(bottom(L.slots[0]) + 8 <= L.stage.top, `${at}: the stage starts under the slots`);
      assert.ok(L.stage.bottom + 12 <= L.bench.y, `${at}: the bench tab clears the stage`);
      assert.ok(L.token.y >= L.bench.y + 12 && L.token.y + L.token.h + 40 <= bottom(L.bench), `${at}: tokens, pips and two lines inside the bench`);
      assert.ok(bottom(L.bench) + 8 <= L.kickoff.y && bottom(L.bench) + 8 <= L.hire.y, `${at}: the buttons under the bench`);
      for (const b of [L.hire, L.upgrades, L.kickoff]) assert.ok(b.h >= 44 && b.w >= 44 && bottom(b) <= h - frame.safeBottom - 8, `${at}: button ${JSON.stringify(b)}`);
      assert.ok(L.hire.x + L.hire.w < L.upgrades.x && L.upgrades.x + L.upgrades.w < L.kickoff.x, `${at}: HIRE, UPGRADES, KICK OFF left to right`);
      assert.ok(L.card.top - 22 >= L.stage.top && L.card.bottom <= L.kickoff.y - 8, `${at}: a card stays between the slots and the buttons`);
      assert.ok(L.card.bottom - L.card.top >= 270, `${at}: a card gets at least 270 px`);
    }
  }
});

test('the stage gets what is left: most of a tall phone, a strip on a short one', () => {
  const tall = breakLayout({ ...phone, h: 812 });
  const short = breakLayout({ ...phone, h: 548 });
  assert.ok(tall.stage.bottom - tall.stage.top >= 400, `812: ${tall.stage.bottom - tall.stage.top}`);
  assert.ok(short.stage.bottom - short.stage.top >= 140, `548: ${short.stage.bottom - short.stage.top}`);
  assert.equal(tall.kickoff.h, BREAK.kick);
});

test('call names: one word per staffer', () => {
  assert.equal(callName('Dee'), 'DEE');
  assert.equal(callName('Big Sal'), 'SAL');
  assert.equal(callName('Lil Ricky'), 'RICKY');
  assert.equal(callName('Marco Two-Mops'), 'MARCO');
  assert.equal(callName('Sparky Walt'), 'WALT');
});

test('slot labels are two words: PATCH 104, TRAIN DEE, HIRE <name>, PLUMBING 2', () => {
  const s = newSeason(5);
  s.money = 10 * COST.upgrade[3];
  const b = openBreak(s);
  b.board[0].member.name = 'Lupe';
  b.board[1].member.name = 'Hank';
  b.board[2].member.name = 'Doc Gus';
  const dee = s.crew[1];
  assert.equal(slotLabel(b, { kind: 'patch', facility: 3 }), 'PATCH 104');
  assert.equal(slotLabel(b, { kind: 'train', staff: dee, xp: 'service' }), 'TRAIN DEE');
  assert.equal(slotLabel(b, { kind: 'train', staff: s.crew[0], xp: 'service' }), 'TRAIN SAL');
  assert.equal(slotLabel(b, { kind: 'hire', candidate: 0 }), 'HIRE LUPE');
  assert.equal(slotLabel(b, { kind: 'hire', candidate: 2 }), 'HIRE GUS');
  assert.equal(slotLabel(b, { kind: 'upgrade', system: 'plumbing' }), 'PLUMBING 2');
  addOrder(b, { kind: 'upgrade', system: 'plumbing' });
  assert.equal(slotLabel(b, b.orders[0]), 'PLUMBING 2', 'the level it goes to, while pending');
  for (const o of [{ kind: 'patch', facility: 3 }, { kind: 'hire', candidate: 2 }, { kind: 'upgrade', system: 'netting' }] as const) {
    assert.equal(slotLabel(b, o).split(' ').length, 2, slotLabel(b, o));
  }
});

test('every refusal has its one word', () => {
  assert.deepEqual(REFUSAL_WORD, {
    slots: 'FULL', money: 'NO CASH', bench: 'BENCH FULL', maxed: 'MAXED', good: 'GOOD', dup: 'ORDERED', lastActive: 'NEEDED',
  });
});

test('a call name two people share gives way to the full name, so a slot never means two people', () => {
  const s = newSeason(5);
  const b = openBreak(s);
  b.board[0].member.name = 'Big Bev';
  b.board[2].member.name = 'Bev';
  s.crew[1].name = 'Sparky Dee';
  assert.equal(slotLabel(b, { kind: 'hire', candidate: 0 }), 'HIRE BIG BEV');
  assert.equal(slotLabel(b, { kind: 'hire', candidate: 2 }), 'HIRE BEV', 'the one whose name is the call name keeps it');
  assert.equal(slotLabel(b, { kind: 'train', staff: s.crew[1], xp: 'taps' }), 'TRAIN DEE');
});
