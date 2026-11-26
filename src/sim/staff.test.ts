import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStaff, level, fixSeconds, awardXp, wage } from './staff.ts';

const ctx = { phase: 'q2', closeQ4: false } as const;
test('levels follow LEVEL_XP', () => { assert.equal(level(makeStaff(0, { name: 'A', xp: { service: 3 }, postId: 'STAFF' })), 1); assert.equal(level(makeStaff(0, { name: 'A', xp: { service: 4 }, postId: 'STAFF' })), 2); assert.equal(level(makeStaff(0, { name: 'A', xp: { grills: 30 }, postId: 'STAFF' })), 5); });
test('the level gap is the point', () => { const rookie = makeStaff(0, { name: 'Dee', postId: 'STAFF' }); const sal = makeStaff(1, { name: 'Big Sal', xp: { plumbing: 10 }, postId: 'STAFF' }); assert.equal(fixSeconds(rookie, 'plumbing', 'big', ctx), 9); assert.equal(fixSeconds(sal, 'plumbing', 'big', ctx), 2.5); });
test('specialty forms at exactly 6 xp', () => { const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' }); assert.deepEqual(awardXp(m, 'plumbing', 3).filter(g => g.type === 'specialty'), []); assert.deepEqual(awardXp(m, 'plumbing', 3).find(g => g.type === 'specialty'), { type: 'specialty', kind: 'plumbing' }); });
test('second specialty needs level 4 and 10 xp', () => { const m = makeStaff(0, { name: 'Bev', xp: { grills: 10, netting: 7 }, postId: 'STAFF' }); assert.deepEqual(m.specialties, ['grills']); awardXp(m, 'netting', 3); assert.deepEqual(m.specialties.sort(), ['grills', 'netting']); });
test('wage by level', () => { assert.equal(wage(makeStaff(0, { name: 'Sal', xp: { plumbing: 10 }, postId: 'STAFF' })), 900); });
