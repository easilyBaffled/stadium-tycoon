import { test } from 'node:test';
import assert from 'node:assert/strict';
import { growthBadge } from './growth.ts';
import { makeStaff, bankXp, LEVEL_XP, SPECIALTY_XP, XP_KINDS } from '../sim/staff.ts';

test('growthBadge: nothing banked, no badge', () => {
  assert.equal(growthBadge(makeStaff(0, { name: 'Dee', postId: 'STAFF' })), null);
});
test('growthBadge: a banked level', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  for (const k of XP_KINDS) bankXp(m, k, Math.ceil(LEVEL_XP[1] / XP_KINDS.length)); // spread thin: no specialty
  assert.equal(growthBadge(m), 'LEVEL UP READY');
});
test('growthBadge: a banked specialty without a level', () => {
  const m = makeStaff(0, { name: 'Dee', xp: { plumbing: SPECIALTY_XP - 1 }, postId: 'STAFF' }); // that level applied, no specialty yet
  bankXp(m, 'plumbing', 1); // a specialty's worth, and the same level
  assert.equal(growthBadge(m), 'SPECIALTY READY');
});
test('growthBadge: both banked', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', Math.max(LEVEL_XP[1], SPECIALTY_XP));
  assert.equal(growthBadge(m), 'LEVEL UP + SPECIALTY');
});
test('growthBadge: maxed out, no badge', () => {
  assert.equal(growthBadge(makeStaff(0, { name: 'Sal', xp: { plumbing: LEVEL_XP[4] }, postId: 'STAFF' })), null);
});
