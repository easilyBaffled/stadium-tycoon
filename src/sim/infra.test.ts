import { test } from 'node:test';
import assert from 'node:assert/strict';
import { troubleRate, bigChance, systemOf, cloneInfra, type Infra, type Wear } from './infra.ts';

const mk = (wear: Wear, plumbing: 1 | 2 | 3 = 1): Infra => ({
  systems: { plumbing, grills: 1, taps: 1, netting: 1 },
  wear: Array(12).fill(wear) as Wear[],
});
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

test('failing stand rate is 3x a good stand', () => {
  close(troubleRate(mk('failing'), 0, 'geyser', 'q2', 1), 3 * troubleRate(mk('good'), 0, 'geyser', 'q2', 1));
});
test('Lv3 plumbing is 0.45 of Lv1', () => {
  close(troubleRate(mk('worn', 3), 0, 'geyser', 'q2', 1), 0.45 * troubleRate(mk('worn', 1), 0, 'geyser', 'q2', 1));
});
test('bigChance for failing is 0.6', () => {
  assert.equal(bigChance(mk('failing'), 0), 0.6);
});
test('halftime is 2.2x q2', () => {
  close(troubleRate(mk('worn'), 0, 'fire', 'half', 1), 2.2 * troubleRate(mk('worn'), 0, 'fire', 'q2', 1));
});
test('systemOf null for cannon and line', () => {
  assert.equal(systemOf('cannon'), null);
  assert.equal(systemOf('line'), null);
  assert.equal(systemOf('geyser'), 'plumbing');
});
test('cloneInfra is deep', () => {
  const a = mk('good'); const b = cloneInfra(a);
  b.wear[0] = 'failing'; b.systems.taps = 3;
  assert.equal(a.wear[0], 'good'); assert.equal(a.systems.taps, 1);
});
