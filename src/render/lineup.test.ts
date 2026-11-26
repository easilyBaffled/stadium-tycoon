import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineupSpot, sideStandPost, endStandPost, roomPost, standWork, FIG_W, FIG_H, Z_ON_SCREEN, type Lineup } from './lineup.ts';

// A west stand: outward (away from the field) is -x, the counter and queue run along +z.
const W = { v: { x: -1, z: 0 }, u: { x: 0, z: 1 } };
// A north stand: outward is -z, the counter runs along +x.
const N = { v: { x: 0, z: -1 }, u: { x: 1, z: 0 } };

// Two figures read as separate people when they're a figure apart left-right or a figure apart up-down on screen.
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.abs(a.x - b.x) >= FIG_W || Math.abs(a.z - b.z) * Z_ON_SCREEN >= FIG_H;

function allApart(l: Lineup, n: number) {
  const spots = Array.from({ length: n }, (_, k) => lineupSpot(l, k));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) assert.ok(apart(spots[i], spots[j]), `spots ${i} and ${j} overlap`);
}

test('one row grows one way, or alternates either side of the first spot', () => {
  const l: Lineup = { ax: 1, az: 2, sx: 3, sz: 0, oneSided: true, perRow: Infinity, rx: 0, rz: 0 };
  assert.deepEqual([0, 1, 2].map((k) => lineupSpot(l, k)), [{ x: 1, z: 2 }, { x: 4, z: 2 }, { x: 7, z: 2 }]);
  l.oneSided = false;
  assert.deepEqual([0, 1, 2, 3].map((k) => lineupSpot(l, k).x), [1, 4, -2, 7]);
});

test('rows fill two across, then step either side of the first row', () => {
  const l: Lineup = { ax: 0, az: 0, sx: 1, sz: 0, oneSided: true, perRow: 2, rx: 0, rz: 10 };
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => lineupSpot(l, k)), [
    { x: 0, z: 0 }, { x: 1, z: 0 }, { x: 0, z: 10 }, { x: 1, z: 10 }, { x: 0, z: -10 }, { x: 1, z: -10 },
  ]);
});

test('two staff posted at a side stand stand side by side on screen (left-right), behind the counter', () => {
  const l = sideStandPost(W.v, W.u);
  const [a, b] = [lineupSpot(l, 0), lineupSpot(l, 1)];
  assert.equal(a.z, b.z); // same depth: not a front-to-back clump
  assert.ok(Math.abs(a.x - b.x) >= FIG_W);
  assert.ok(a.x < -2 && b.x < a.x); // both outward of the counter, the second further out
  allApart(l, 6);
});

test('two staff working one stand get distinct spots on the field side, apart on screen', () => {
  for (const { v, u } of [W, N]) {
    const l = standWork(v, u, Math.abs(v.x) > 0.5);
    const [a, b] = [lineupSpot(l, 0), lineupSpot(l, 1)];
    assert.ok(apart(a, b));
    assert.ok(a.x * v.x + a.z * v.z < 0 && b.x * v.x + b.z * v.z < 0); // both toward the field
    allApart(l, 3);
  }
});

test('end-stand and staff-room lines also keep a figure apart', () => {
  allApart(endStandPost(N.u), 3);
  allApart(roomPost(), 3);
});
