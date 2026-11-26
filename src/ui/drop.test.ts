import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropTarget, retarget, startDrag, ownsPointer, GHOST_DY, TAG_LIFT, type DropScene, type DropTarget } from './drop.ts';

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
  const d = startDrag(0, fx, fy, 1);
  retarget(d, scene(), () => true);
  assert.deepEqual(d.target, { kind: 'cancel' });
  d.x += 10;
  retarget(d, scene(), () => true);
  assert.deepEqual(d.target, { kind: 'cancel' });
});

// Bench tokens sit around y = 730 (the bench's tab top is 680). The middle token at x = 188 is right under the
// STAFF post (188, 672): when it's lifted, its ghost (188, 660) already sits on the STAFF ring.
const TOKEN_Y = 730;
function dragPath(from: readonly [number, number], path: readonly (readonly [number, number])[]): DropTarget {
  const d = startDrag(1, from[0], from[1], 1);
  for (const [x, y] of path) {
    d.x = x;
    d.y = y;
    retarget(d, scene(), () => true);
  }
  return d.target;
}
const flick = (dx: number, dy: number) =>
  dragPath([188, TOKEN_Y], [1, 2, 3, 4].map((k) => [188 + (dx * k) / 4, TOKEN_Y + (dy * k) / 4] as const));

test('17-40 px flicks off a token, up, sideways or diagonal, never drop (even with the ghost on the STAFF ring)', () => {
  for (const n of [17, 20, 24, 30, 40]) {
    for (const [dx, dy] of [[0, -n], [n, 0], [-n, 0], [n * 0.7, -n * 0.7], [-n * 0.7, -n * 0.7]]) {
      assert.deepEqual(flick(dx, dy), { kind: 'cancel' }, `flick ${dx.toFixed(0)},${dy.toFixed(0)}`);
    }
  }
});

test('a flick from a token under south-stand trouble does not grab the trouble', () => {
  const s = scene();
  s.tags = [{ id: 9, x: 188, y: 600, assigned: false }]; // tag body at 570: within 92 px of the lifted ghost
  const d = startDrag(1, 188, TOKEN_Y, 1);
  d.y = TOKEN_Y - 24;
  retarget(d, s, () => true);
  assert.deepEqual(d.target, { kind: 'cancel' });
});

test('a long slide along the bench never drops', () => {
  assert.deepEqual(dragPath([56, TOKEN_Y], [[100, 720], [160, 712], [220, 705], [300, 715]]), { kind: 'cancel' });
});

test('a deliberate drag still reaches STAFF: lift off the bench, then set the ghost on its ring', () => {
  assert.deepEqual(dragPath([56, TOKEN_Y], [[90, 690], [120, 640], [160, 630], [188, 672 + GHOST_DY]]), { kind: 'post', id: 'STAFF' });
  // from the middle token right under it: up, then back down onto the ring
  assert.deepEqual(dragPath([188, TOKEN_Y], [[188, 700], [188, 640], [188, 690], [188, 672 + GHOST_DY]]), { kind: 'post', id: 'STAFF' });
});

test('a target that vanishes mid-drag cancels, without falling through to the post under it', () => {
  const [fx, fy] = at(300, 300 - TAG_LIFT);
  const d = startDrag(2, 300, TOKEN_Y, 1);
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

test('a drag belongs to the finger that started it: a second finger can neither move nor end it', () => {
  const d = startDrag(3, 188, TOKEN_Y, 7);
  assert.equal(d.pointerId, 7);
  assert.equal(ownsPointer(d, 7), true);
  assert.equal(ownsPointer(d, 8), false); // a second touch
  assert.equal(ownsPointer(null, 7), false); // no drag in flight
});
