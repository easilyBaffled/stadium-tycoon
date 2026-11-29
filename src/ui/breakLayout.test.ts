import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  breakLayout, callName, slotLabel, standPoints, standTargets, standAt, REFUSAL_WORD, BREAK, type Box,
} from './breakLayout.ts';
import { FACILITIES } from '../sim/layout.ts';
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

// ---- the stands on the break's stage ----
const AREA = (L: ReturnType<typeof breakLayout>) => ({ left: 8, right: 375 - 8, top: L.stage.top, bottom: L.stage.bottom });
const NON_MERCH = FACILITIES.map((f) => f.type !== 'merch');
// which stands need work: the rookies' start, a rough game 1, every stand that can wear, one at a time, and every other one
const PATTERNS: boolean[][] = [
  FACILITIES.map((_, i) => [0, 3, 5].includes(i)),
  FACILITIES.map((_, i) => [0, 1, 2, 3, 4, 5, 8].includes(i)),
  NON_MERCH,
  ...FACILITIES.map((_, k) => FACILITIES.map((_, i) => i === k)),
  FACILITIES.map((_, i) => i % 2 === 0 && NON_MERCH[i]),
  FACILITIES.map(() => false),
];
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('stand targets: every stand that needs work gets one, 44x44 or bigger, on the stage, none overlapping, at every height', () => {
  for (const [frame, from] of [[phone, 548], [notch, 640]] as const) {
    for (let h = from; h <= 1000; h += 2) {
      const L = breakLayout({ ...frame, h });
      const area = AREA(L);
      const pts = standPoints(375, L.stage);
      for (const marked of PATTERNS) {
        const S = standTargets(pts, marked, area);
        const at = `${h}${frame.safeTop ? ' notch' : ''} [${marked.flatMap((m, i) => (m ? [i] : []))}]`;
        for (let i = 0; i < 12; i++) if (marked[i]) assert.equal(S.targets.filter((t) => t.facility === i).length, 1, `${at}: stand ${i} has one target`);
        for (const t of S.targets) {
          assert.ok(t.w >= 44 && t.h >= 44, `${at}: ${t.facility} is ${t.w}x${t.h}`);
          assert.ok(t.x >= area.left && t.x + t.w <= area.right && t.y >= area.top && t.y + t.h <= area.bottom, `${at}: ${t.facility} on the stage`);
          assert.ok(t.bx > t.x && t.bx < t.x + t.w && t.by > t.y && t.by < t.y + t.h, `${at}: ${t.facility}'s badge inside its target`);
        }
        for (const a of S.targets) for (const b of S.targets) if (a !== b) assert.ok(!overlaps(a, b), `${at}: ${a.facility} overlaps ${b.facility}`);
        // a tap on any stand is never taken for another one
        for (const t of S.targets) {
          pts.forEach((p, j) => assert.ok(j === t.facility || !(p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h), `${at}: ${t.facility}'s target covers stand ${j}`));
        }
      }
    }
  }
});

test('stand targets: badges sit at their stands on a tall phone and fan out to the sides on a short one', () => {
  const tall = breakLayout({ ...phone, h: 812 });
  const S = standTargets(standPoints(375, tall.stage), NON_MERCH, AREA(tall));
  assert.equal(S.fanned, false);
  assert.equal(S.targets.length, 12, 'room for a box on every stand, good ones included (a tap there says GOOD)');
  const short = breakLayout({ ...phone, h: 548 });
  const pts = standPoints(375, short.stage);
  const F = standTargets(pts, NON_MERCH, AREA(short));
  assert.equal(F.fanned, true);
  assert.equal(F.targets.length, 10, 'only the stands that need work');
  for (const t of F.targets) assert.ok(Math.sign(t.bx - 187.5) === Math.sign(pts[t.facility].x - 187.5), `${t.facility} fans out on its own side`);
});

test('a tap maps to the right stand: a target to its stand; fanned out, a good stand right under the finger (GOOD)', () => {
  for (const h of [548, 640, 700, 812, 1000]) {
    const L = breakLayout({ ...phone, h });
    const pts = standPoints(375, L.stage);
    const marked = FACILITIES.map((_, i) => [0, 3, 5, 9].includes(i));
    const S = standTargets(pts, marked, AREA(L));
    for (const t of S.targets) assert.equal(standAt(S, pts, t.bx, t.by), t.facility, `${h}: badge of ${t.facility}`);
    for (let i = 0; i < 12; i++) {
      if (marked[i]) continue;
      const got = standAt(S, pts, pts[i].x, pts[i].y);
      assert.ok(got === i || got === null || !marked[got as number], `${h}: a tap on good stand ${i} never orders stand ${got}`);
      if (S.fanned) assert.equal(got, i, `${h}: good stand ${i} answers its own tap`);
    }
    assert.equal(standAt(S, pts, 187.5, (L.stage.top + L.stage.bottom) / 2), null, `${h}: midfield is nothing`);
  }
});

test('the stands land on the stage, west ones left of centre, north ones higher', () => {
  for (const h of [548, 812]) {
    const L = breakLayout({ ...phone, h });
    const pts = standPoints(375, L.stage);
    FACILITIES.forEach((f, i) => {
      const p = pts[i];
      assert.ok(p.y > L.stage.top && p.y < L.stage.bottom && p.top < p.y, `${h}: stand ${i}`);
      if (f.side === 'west') assert.ok(p.x < 187.5);
      if (f.side === 'east') assert.ok(p.x > 187.5);
    });
    assert.ok(pts[8].y < pts[0].y && pts[0].y < pts[3].y && pts[3].y < pts[10].y, `${h}: north to south`);
  }
});
