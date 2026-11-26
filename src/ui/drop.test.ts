import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropTarget, retarget, startDrag, GHOST_DY, TAG_LIFT, type DropScene } from './drop.ts';

// A tag (problem 7) whose body sits right above post E106, like trouble at a stand.
const scene = (): DropScene => ({
  bench: { x: 8, y: 680, w: 359, h: 120 },
  tags: [{ id: 7, x: 300, y: 300, assigned: false }, { id: 8, x: 100, y: 300, assigned: true }],
  posts: [{ id: 'E106', x: 300, y: 300 }, { id: 'STAFF', x: 188, y: 672 }],
});
// Finger position that puts the ghost at (x, y).
const at = (x: number, y: number) => [x, y + GHOST_DY] as const;

test('the ghost over the bench cancels, even with a post in range', () => {
  assert.deepEqual(dropTarget(...at(188, 690), scene()), { kind: 'cancel' });
});

test('an open tag beats a post; the ghost just above the bench can still reach the STAFF post', () => {
  assert.deepEqual(dropTarget(...at(300, 300 - TAG_LIFT), scene()), { kind: 'problem', id: 7 });
  assert.deepEqual(dropTarget(...at(188, 660), scene()), { kind: 'post', id: 'STAFF' });
});

test('assigned tags are skipped and radii are respected', () => {
  assert.deepEqual(dropTarget(...at(100, 300 - TAG_LIFT), scene()), { kind: 'cancel' }); // only the taken tag nearby
  assert.deepEqual(dropTarget(...at(300, 300 + 50), scene()), { kind: 'problem', id: 7 }); // 80 px from the tag body
  const s = scene();
  s.tags = [];
  assert.deepEqual(dropTarget(...at(300, 350), s), { kind: 'post', id: 'E106' });
  assert.deepEqual(dropTarget(...at(300, 360), s), { kind: 'cancel' }); // 60 px from the post
});

test('a tap (finger barely moved) is never a drop', () => {
  const [fx, fy] = at(188, 660);
  const d = startDrag(0, fx, fy);
  retarget(d, scene(), () => true);
  assert.deepEqual(d.target, { kind: 'cancel' });
  d.x += 10;
  retarget(d, scene(), () => true);
  assert.deepEqual(d.target, { kind: 'cancel' });
});

test('a target that vanishes mid-drag cancels, without falling through to the post under it', () => {
  const [fx, fy] = at(300, 300 - TAG_LIFT);
  const d = startDrag(2, fx, fy + 200);
  d.y = fy;
  let open = true;
  retarget(d, scene(), () => open);
  assert.deepEqual(d.target, { kind: 'problem', id: 7 });
  open = false; // fixed, escalated away or taken by someone else
  const gone = scene();
  gone.tags = [];
  retarget(d, gone, () => open);
  assert.deepEqual(d.target, { kind: 'cancel' });
  d.x += 5; // finger jitter
  retarget(d, gone, () => open);
  assert.deepEqual(d.target, { kind: 'cancel' });
  d.y += 30; // a real move: targeting resumes (E106 is 30 px from the ghost now)
  retarget(d, gone, () => open);
  assert.deepEqual(d.target, { kind: 'post', id: 'E106' });
});
