import { test } from 'node:test';
import assert from 'node:assert/strict';
import { growthBadge } from './growth.ts';
import { makeStaff, bankXp } from '../sim/staff.ts';

test('growthBadge: nothing banked, no badge', () => {
  assert.equal(growthBadge(makeStaff(0, { name: 'Dee', postId: 'STAFF' })), null);
});
test('growthBadge: a banked level', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'service', 4);
  assert.equal(growthBadge(m), 'LEVEL UP READY');
});
test('growthBadge: a banked specialty without a level', () => {
  const m = makeStaff(0, { name: 'Dee', xp: { plumbing: 4 }, postId: 'STAFF' }); // Lv2 applied
  bankXp(m, 'plumbing', 2); // 6 plumbing, 6 total: still Lv2
  assert.equal(growthBadge(m), 'SPECIALTY READY');
});
test('growthBadge: both banked', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', 6);
  assert.equal(growthBadge(m), 'LEVEL UP + SPECIALTY');
});
test('growthBadge: maxed out, no badge', () => {
  assert.equal(growthBadge(makeStaff(0, { name: 'Sal', xp: { plumbing: 40 }, postId: 'STAFF' })), null);
});
