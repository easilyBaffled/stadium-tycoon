import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clutchOdds, canClutch } from './clutch.ts';
import { makeStaff, bankXp, LEVEL_XP } from './staff.ts';

test('clutchOdds: 0 at 25+, 15% just under, 32.5% at 15, 50% at 5 and below', () => {
  assert.equal(clutchOdds(25), 0); assert.equal(clutchOdds(62), 0);
  assert.ok(Math.abs(clutchOdds(24.999) - 0.15) < 1e-3);
  assert.ok(Math.abs(clutchOdds(15) - 0.325) < 1e-9);
  assert.equal(clutchOdds(5), 0.5); assert.equal(clutchOdds(0), 0.5);
});

test('canClutch needs big trouble, mood under 25 and banked xp', () => {
  const dee = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  assert.equal(canClutch(dee, 'big', 10), false);
  bankXp(dee, 'plumbing', LEVEL_XP[1]);
  assert.equal(canClutch(dee, 'big', 10), true);
  assert.equal(canClutch(dee, 'small', 10), false);
  assert.equal(canClutch(dee, 'big', 25), false);
  assert.equal(canClutch(makeStaff(1, { name: 'Sal', xp: { plumbing: LEVEL_XP[4] }, postId: 'STAFF' }), 'big', 1), false);
});
