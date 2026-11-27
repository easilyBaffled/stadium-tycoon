import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStaff, level, fixSeconds, wage, bankXp, cashIn, xpLevel, levelReady, specialtyReady, levelProgress } from './staff.ts';

const ctx = { phase: 'q2', closeQ4: false } as const;
test('levels follow LEVEL_XP', () => { assert.equal(level(makeStaff(0, { name: 'A', xp: { service: 3 }, postId: 'STAFF' })), 1); assert.equal(level(makeStaff(0, { name: 'A', xp: { service: 4 }, postId: 'STAFF' })), 2); assert.equal(level(makeStaff(0, { name: 'A', xp: { grills: 30 }, postId: 'STAFF' })), 5); });
test('the level gap is the point', () => { const rookie = makeStaff(0, { name: 'Dee', postId: 'STAFF' }); const sal = makeStaff(1, { name: 'Big Sal', xp: { plumbing: 10 }, postId: 'STAFF' }); assert.equal(fixSeconds(rookie, 'plumbing', 'big', ctx), 9); assert.equal(fixSeconds(sal, 'plumbing', 'big', ctx), 2.5); });
test('wage by level', () => { assert.equal(wage(makeStaff(0, { name: 'Sal', xp: { plumbing: 10 }, postId: 'STAFF' })), 900); });

test('XP banks: level and specialties stay put', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', 6);
  assert.equal(level(m), 1); assert.deepEqual(m.specialties, []);
  assert.equal(xpLevel(m), 2); assert.equal(levelReady(m), true); assert.equal(specialtyReady(m), 'plumbing');
});
test('cashIn applies banked levels, then the specialty', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', 6);
  assert.deepEqual(cashIn(m), [{ type: 'levelup', level: 2 }, { type: 'specialty', kind: 'plumbing' }]);
  assert.equal(level(m), 2); assert.deepEqual(m.specialties, ['plumbing']);
  assert.equal(levelReady(m), false); assert.equal(specialtyReady(m), null);
  assert.deepEqual(cashIn(m), []);
});
test('specialty is ready at exactly 6 xp', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', 5); assert.equal(specialtyReady(m), null);
  bankXp(m, 'plumbing', 1); assert.equal(specialtyReady(m), 'plumbing');
});
test('second specialty needs level 4 and 10 xp', () => {
  const m = makeStaff(0, { name: 'Bev', xp: { grills: 10, netting: 7 }, postId: 'STAFF' });
  assert.deepEqual(m.specialties, ['grills']); assert.equal(level(m), 3);
  bankXp(m, 'netting', 3);
  assert.deepEqual(m.specialties, ['grills']); assert.equal(specialtyReady(m), 'netting');
  assert.deepEqual(cashIn(m), [{ type: 'levelup', level: 4 }, { type: 'specialty', kind: 'netting' }]);
});
test('levelProgress fills toward the next level and caps at Lv5', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'service', 2); assert.equal(levelProgress(m), 0.5);
  bankXp(m, 'service', 4); assert.equal(levelProgress(m), 1);
  const top = makeStaff(1, { name: 'Sal', xp: { plumbing: 40 }, postId: 'STAFF' });
  assert.equal(level(top), 5); assert.equal(levelProgress(top), 1); assert.equal(levelReady(top), false);
});
