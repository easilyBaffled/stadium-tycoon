import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, presetById } from './presets.ts';
import { POSTS } from './posts.ts';
import { makeStaff, level, primarySpecialty } from './staff.ts';

const crewOf = (id: Parameters<typeof presetById>[0]) => presetById(id).crew.map((s, i) => makeStaff(i, s));

test('every preset has 1-6 crew on real posts, a short blurb, 12 wear entries', () => {
  assert.equal(PRESETS.length, 3);
  const ids = new Set(POSTS.map(p => p.id));
  for (const p of PRESETS) {
    assert.ok(p.crew.length >= 1 && p.crew.length <= 6, p.id);
    for (const s of p.crew) assert.ok(ids.has(s.postId), `${p.id}: ${s.postId}`);
    assert.ok(p.blurb.length <= 40 && !p.blurb.includes('\n'), p.id);
    assert.equal(p.infra.wear.length, 12);
  }
});

test('rookies: one Lv3 plumbing specialist, three Lv1 generalists, one speedDemon', () => {
  const crew = crewOf('rookies');
  assert.equal(crew.length, 4);
  const pros = crew.filter(m => level(m) === 3 && m.specialties.length === 1 && primarySpecialty(m) === 'plumbing');
  assert.equal(pros.length, 1);
  const gens = crew.filter(m => level(m) === 1 && primarySpecialty(m) === 'generic');
  assert.equal(gens.length, 3);
  assert.equal(crew.filter(m => m.quirks.includes('speedDemon')).length, 1);
  const w = presetById('rookies').infra.wear;
  assert.deepEqual(w.map((x, i) => (x === 'worn' ? i : -1)).filter(i => i >= 0), [0, 3, 5]);
  assert.equal(w.filter(x => x === 'good').length, 9);
});

test('deepBench: 6 crew, two Lv2 generalists, four Lv1, all four sides', () => {
  const crew = crewOf('deepBench');
  assert.equal(crew.length, 6);
  assert.equal(crew.filter(m => level(m) === 2 && primarySpecialty(m) === 'generic').length, 2);
  assert.equal(crew.filter(m => level(m) === 1).length, 4);
  for (const side of ['W', 'E', 'N', 'S']) assert.ok(crew.some(m => m.postId.startsWith(side) && /\d/.test(m.postId)), side);
  for (const s of presetById('deepBench').crew) assert.ok(s.name.length <= 9, s.name);
  const w = presetById('deepBench').infra.wear;
  w.forEach((x, i) => assert.equal(x, [1, 3, 4, 5, 8, 11].includes(i) ? 'failing' : 'worn', String(i)));
});

test('shinyPipes: all systems 3, all good, Bev Lv4 grills superstitious, Tiny Lv2', () => {
  const p = presetById('shinyPipes');
  assert.deepEqual(Object.values(p.infra.systems), [3, 3, 3, 3]);
  assert.ok(p.infra.wear.every(x => x === 'good'));
  const [bev, tiny] = crewOf('shinyPipes');
  assert.equal(level(bev), 4);
  assert.deepEqual(bev.specialties, ['grills']); // netting xp, but no netting specialty
  assert.ok(bev.xp.netting > 0);
  assert.deepEqual(bev.quirks, ['superstitious']);
  assert.equal(bev.postId, 'NE');
  assert.equal(level(tiny), 2);
  assert.equal(primarySpecialty(tiny), 'generic');
  assert.equal(tiny.postId, 'SW');
});

test('rookies and deepBench systems are all 1', () => {
  for (const id of ['rookies', 'deepBench'] as const) assert.deepEqual(Object.values(presetById(id).infra.systems), [1, 1, 1, 1]);
});
