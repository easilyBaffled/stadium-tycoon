import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSTS, postById, nearestPost, standingSpot } from './posts.ts';
import { FACILITIES } from './layout.ts';

test('17 posts with unique ids', () => { assert.equal(POSTS.length, 17); assert.equal(new Set(POSTS.map(p => p.id)).size, 17); });
test('stand posts sit on their facilities', () => { for (const f of FACILITIES) assert.equal(nearestPost(f.x, f.z).kind, 'stand'); });
test('W104 is the 104 bathrooms', () => { const p = postById('W104'); assert.equal(FACILITIES[3].type, 'bath'); assert.deepEqual([p.x, p.z], [FACILITIES[3].x, FACILITIES[3].z]); });
test('standing spots do not overlap', () => { const p = postById('E106'); const a = standingSpot(p, 0), b = standingSpot(p, 1); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 2); assert.ok(Math.hypot(b.x - p.x, b.z - p.z) <= 3); });

test('nearestPost can skip the staff room', () => {
  const room = postById('STAFF');
  assert.equal(nearestPost(room.x, room.z).id, 'STAFF');
  assert.notEqual(nearestPost(room.x, room.z, true).id, 'STAFF');
});
