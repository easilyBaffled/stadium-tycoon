import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeStaff, level, fixSeconds, wage, bankXp, cashIn, xpLevel, levelReady, specialtyReady, levelProgress, nextSpecialty, totalXp,
  LEVEL_XP, SPECIALTY_XP, SECOND_SPECIALTY, WAGE, type Level,
} from './staff.ts';

const ctx = { phase: 'q2', closeQ4: false } as const;
const sal = () => makeStaff(1, { name: 'Big Sal', xp: { plumbing: LEVEL_XP[2] }, postId: 'STAFF' }); // Lv3 plumber, as in rookies
test('levels follow LEVEL_XP', () => {
  for (let i = 1; i < LEVEL_XP.length; i++) {
    assert.equal(level(makeStaff(0, { name: 'A', xp: { grills: LEVEL_XP[i] - 1 }, postId: 'STAFF' })), i);
    assert.equal(level(makeStaff(0, { name: 'A', xp: { grills: LEVEL_XP[i] }, postId: 'STAFF' })), i + 1);
  }
});
test('the level gap is the point', () => { const rookie = makeStaff(0, { name: 'Dee', postId: 'STAFF' }); assert.equal(fixSeconds(rookie, 'plumbing', 'big', ctx), 9); assert.equal(fixSeconds(sal(), 'plumbing', 'big', ctx), 2.5); });
test('wage by level', () => { assert.equal(wage(sal()), WAGE[2]); });

// A specialty's worth of plumbing that also covers his next level.
const banked = Math.max(LEVEL_XP[1], SPECIALTY_XP);
test('XP banks: level and specialties stay put', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', banked);
  assert.equal(level(m), 1); assert.deepEqual(m.specialties, []);
  assert.ok(xpLevel(m) >= 2); assert.equal(levelReady(m), true); assert.equal(specialtyReady(m), 'plumbing');
});
test('cashIn applies banked levels, then the specialty', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', banked);
  const target = xpLevel(m);
  const ups = Array.from({ length: target - 1 }, (_, i) => ({ type: 'levelup', level: i + 2 }));
  assert.deepEqual(cashIn(m), [...ups, { type: 'specialty', kind: 'plumbing' }]);
  assert.equal(level(m), target); assert.deepEqual(m.specialties, ['plumbing']);
  assert.equal(levelReady(m), false); assert.equal(specialtyReady(m), null);
  assert.deepEqual(cashIn(m), []);
});
test('specialty is ready at exactly SPECIALTY_XP', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', SPECIALTY_XP - 1); assert.equal(specialtyReady(m), null);
  bankXp(m, 'plumbing', 1); assert.equal(specialtyReady(m), 'plumbing');
});
test('second specialty needs SECOND_SPECIALTY.level and .xp', () => {
  const lv = SECOND_SPECIALTY.level as Level;
  const m = makeStaff(0, { name: 'Bev', xp: { grills: SPECIALTY_XP }, postId: 'STAFF' });
  assert.deepEqual(m.specialties, ['grills']);
  bankXp(m, 'netting', SECOND_SPECIALTY.xp - 1);
  assert.equal(nextSpecialty(m, lv), null);
  bankXp(m, 'netting', 1);
  assert.equal(nextSpecialty(m, (lv - 1) as Level), null);
  assert.equal(nextSpecialty(m, lv), 'netting');
  // top up (grills is taken, so it can't compete) until the level is banked too
  bankXp(m, 'grills', Math.max(0, LEVEL_XP[SECOND_SPECIALTY.level - 1] - totalXp(m)));
  assert.equal(specialtyReady(m), 'netting');
  assert.deepEqual(cashIn(m).at(-1), { type: 'specialty', kind: 'netting' });
  assert.ok(level(m) >= SECOND_SPECIALTY.level); assert.deepEqual(m.specialties, ['grills', 'netting']);
});
test('levelProgress fills toward the next level and caps at Lv5', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  const half = Math.floor(LEVEL_XP[1] / 2);
  bankXp(m, 'service', half); assert.equal(levelProgress(m), half / LEVEL_XP[1]);
  bankXp(m, 'service', LEVEL_XP[1]); assert.equal(levelProgress(m), 1);
  const top = makeStaff(1, { name: 'Sal', xp: { plumbing: LEVEL_XP[4] }, postId: 'STAFF' });
  assert.equal(level(top), 5); assert.equal(levelProgress(top), 1); assert.equal(levelReady(top), false);
});
