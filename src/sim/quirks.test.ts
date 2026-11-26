import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStaff } from './staff.ts';
import {
  QUIRKS, addQuirk, quirkFixMult, quirkRunMult, hesitation, refixChance, moodBonus,
  earnOnFix, earnOnArrive, earnAtPhaseEnd, marathonerOf,
} from './quirks.ts';
import type { QuirkId } from './quirks.ts';

const ctx = { phase: 'q2', closeQ4: false } as const;
const mk = (id = 0, quirks: QuirkId[] = []) => makeStaff(id, { name: 'T', postId: 'STAFF', quirks });

test('every quirk has a name and story; names are caps', () => {
  assert.equal(QUIRKS.afraidOfBirds.name, 'AFRAID OF BIRDS');
  for (const q of Object.values(QUIRKS)) { assert.equal(q.name, q.name.toUpperCase()); assert.ok(q.story.length > 0); }
});

test('flavor quirks change nothing', () => {
  for (const q of ['hums', 'loudmouth', 'superstitious'] as const) {
    assert.equal(quirkFixMult([q], 'plumbing', { phase: 'half', closeQ4: true }), 1);
    assert.equal(quirkRunMult([q]), 1);
    assert.equal(hesitation([q], 'netting', { phase: 'q4', closeQ4: true }), 0);
    assert.equal(refixChance([q]), 0);
    assert.equal(moodBonus([q]), 0);
  }
});

test('modifiers', () => {
  assert.equal(quirkFixMult(['halftimeHero'], 'grills', { phase: 'half', closeQ4: false }), 0.7);
  assert.equal(quirkFixMult(['halftimeHero'], 'grills', ctx), 1);
  assert.equal(quirkFixMult(['waterproof'], 'plumbing', ctx), 0.8);
  assert.equal(quirkFixMult(['waterproof'], 'taps', ctx), 1);
  assert.equal(quirkFixMult(['birdWhisperer'], 'netting', ctx), 0.6);
  assert.equal(quirkRunMult(['marathoner']), 1.15);
  assert.equal(quirkRunMult(['speedDemon']), 1.25);
  assert.equal(hesitation(['afraidOfBirds'], 'netting', ctx), 2);
  assert.equal(hesitation(['afraidOfBirds'], 'plumbing', ctx), 0);
  assert.equal(hesitation(['gluedToGame'], 'taps', { phase: 'q4', closeQ4: true }), 1);
  assert.equal(hesitation(['gluedToGame'], 'taps', ctx), 0);
  assert.equal(refixChance(['speedDemon']), 0.2);
  assert.equal(moodBonus(['fanFavorite']), 1);
});

test('addQuirk refuses a third quirk and duplicates', () => {
  const m = mk();
  assert.equal(addQuirk(m, 'hums'), true);
  assert.equal(addQuirk(m, 'hums'), false);
  assert.equal(addQuirk(m, 'loudmouth'), true);
  assert.equal(addQuirk(m, 'superstitious'), false);
  assert.deepEqual(m.quirks, ['hums', 'loudmouth']);
});

test('waterproof on the 3rd big plumbing fix, not the 2nd; applied to member', () => {
  const m = mk();
  const e = { kind: 'plumbing', size: 'big', secondsSinceHomeTD: 99 } as const;
  assert.equal(earnOnFix(m, e), null);
  assert.equal(earnOnFix(m, e), null);
  assert.equal(m.career.bigPlumbing, 2);
  assert.equal(earnOnFix(m, e), 'waterproof');
  assert.deepEqual(m.quirks, ['waterproof']);
});

test('small plumbing and big non-plumbing do not count', () => {
  const m = mk();
  earnOnFix(m, { kind: 'plumbing', size: 'small', secondsSinceHomeTD: 99 });
  earnOnFix(m, { kind: 'grills', size: 'big', secondsSinceHomeTD: 99 });
  assert.equal(m.career.bigPlumbing, 0);
});

test('waterproof returns null when the member is full', () => {
  const m = mk(0, ['hums', 'loudmouth']);
  m.career.bigPlumbing = 2;
  assert.equal(earnOnFix(m, { kind: 'plumbing', size: 'big', secondsSinceHomeTD: 99 }), null);
  assert.deepEqual(m.quirks, ['hums', 'loudmouth']);
});

test('fan favorite at 4s after a home TD, not 4.1s; null when full', () => {
  const a = mk();
  assert.equal(earnOnFix(a, { kind: 'taps', size: 'small', secondsSinceHomeTD: 4.1 }), null);
  assert.equal(earnOnFix(a, { kind: 'taps', size: 'small', secondsSinceHomeTD: 4 }), 'fanFavorite');
  assert.deepEqual(a.quirks, ['fanFavorite']);
  const full = mk(1, ['hums', 'loudmouth']);
  assert.equal(earnOnFix(full, { kind: 'taps', size: 'small', secondsSinceHomeTD: 1 }), null);
});

test('afraid of birds at age 15, not 14.9; only netting and big', () => {
  const m = mk();
  assert.equal(earnOnArrive(m, { kind: 'netting', size: 'big', age: 14.9 }), null);
  assert.equal(earnOnArrive(m, { kind: 'netting', size: 'small', age: 20 }), null);
  assert.equal(earnOnArrive(m, { kind: 'grills', size: 'big', age: 20 }), null);
  assert.equal(earnOnArrive(m, { kind: 'netting', size: 'big', age: 15 }), 'afraidOfBirds');
  assert.deepEqual(m.quirks, ['afraidOfBirds']);
  assert.equal(earnOnArrive(m, { kind: 'netting', size: 'big', age: 15 }), null);
});

test('afraid of birds flips to bird whisperer after 2 netting fixes, in place', () => {
  const m = mk(0, ['hums', 'afraidOfBirds']);
  const e = { kind: 'netting', size: 'small', secondsSinceHomeTD: 99 } as const;
  assert.equal(earnOnFix(m, e), null);
  assert.equal(m.career.gullFixesSinceFear, 1);
  assert.equal(earnOnFix(m, e), 'birdWhisperer');
  assert.deepEqual(m.quirks, ['hums', 'birdWhisperer']);
  assert.equal(m.quirks.length, 2);
});

test('netting fixes without the fear do not count', () => {
  const m = mk();
  earnOnFix(m, { kind: 'netting', size: 'small', secondsSinceHomeTD: 99 });
  assert.equal(m.career.gullFixesSinceFear, 0);
});

test('halftime hero at 3 halftime fixes, not 2', () => {
  const m = mk();
  m.game.halfFixes = 2;
  assert.equal(earnAtPhaseEnd(m, 'half', { closeQ4: false, roll: 0 }), null);
  m.game.halfFixes = 3;
  assert.equal(earnAtPhaseEnd(m, 'q2', { closeQ4: false, roll: 0 }), null);
  assert.equal(earnAtPhaseEnd(m, 'half', { closeQ4: false, roll: 0 }), 'halftimeHero');
  assert.deepEqual(m.quirks, ['halftimeHero']);
});

test('glued to the game only when every condition holds', () => {
  const ok = { closeQ4: true, roll: 0.29 };
  const set = (m: ReturnType<typeof mk>, n: number) => { m.game.closeQ4Posted = n; return m; };
  assert.equal(earnAtPhaseEnd(set(mk(), 10), 'q3', ok), null);
  assert.equal(earnAtPhaseEnd(set(mk(), 10), 'q4', { ...ok, closeQ4: false }), null);
  assert.equal(earnAtPhaseEnd(set(mk(), 9), 'q4', ok), null);
  assert.equal(earnAtPhaseEnd(set(mk(), 10), 'q4', { ...ok, roll: 0.3 }), null);
  const m = set(mk(), 10);
  assert.equal(earnAtPhaseEnd(m, 'q4', ok), 'gluedToGame');
  assert.deepEqual(m.quirks, ['gluedToGame']);
});

test('phase end returns null when full', () => {
  const m = mk(0, ['hums', 'loudmouth']);
  m.game.halfFixes = 5;
  assert.equal(earnAtPhaseEnd(m, 'half', { closeQ4: false, roll: 0 }), null);
});

test('marathonerOf', () => {
  const a = mk(0), b = mk(1), c = mk(2);
  assert.equal(marathonerOf([a, b]), null);
  a.game.distance = 399; b.game.distance = 399.9;
  assert.equal(marathonerOf([a, b]), null);
  a.game.distance = 450; b.game.distance = 500; c.game.distance = 500;
  assert.equal(marathonerOf([a, c, b]), 1);
  assert.equal(marathonerOf([]), null);
});
