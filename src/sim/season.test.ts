import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DEFAULT_FIX_MOOD } from './sim.ts';
import { newSeason, gameSim, endGame, pickStories, gameSeed, SEASON, type Season, type Story } from './season.ts';
import { bankXp, wage, SPECIALTY_XP } from './staff.ts';

function playOut(sim: Sim) {
  sim.start();
  for (let i = 0; i < 100000 && sim.phase !== 'final' && sim.phase !== 'relocated'; i++) { sim.mood = Math.max(sim.mood, 60); sim.tick(); }
  assert.equal(sim.phase, 'final');
}
const played = (s: Season): Sim => { const sim = gameSim(s); playOut(sim); return sim; };

test('a new season: Sal and the rookies, $5,000, mood 62, game 1', () => {
  const s = newSeason(1);
  assert.deepEqual(s.crew.map(m => m.name), ['Big Sal', 'Dee', 'Marco Two-Mops', 'Lil Ricky']);
  assert.equal(s.crew[0].lv, 3);
  assert.deepEqual(s.crew[0].specialties, ['plumbing']);
  assert.ok(s.crew[0].quirks.includes('hums'));
  assert.ok(s.crew[2].quirks.includes('speedDemon'));
  assert.deepEqual(Object.values(s.infra.systems), [1, 1, 1, 1]);
  assert.equal(s.infra.wear.filter(w => w === 'worn').length, 3);
  assert.equal(s.infra.wear[3], 'worn'); // SEC 104's bath
  assert.equal(s.money, 5000);
  assert.equal(s.mood, 62);
  assert.equal(s.game, 0);
});

test('each game gets its pressure', () => {
  const s = newSeason(1);
  const a = gameSim(s);
  s.game = 7;
  const c = gameSim(s);
  const close = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-9, `${x} vs ${y}`);
  close(a.pressure, 1); close(c.pressure, 1.35); close(a.crowd, 1); close(c.crowd, 1.28);
  assert.equal(gameSeed(s), (1 * 31 + 7 * 7919 + 1) % 1000003);
});

test('fans expect more: the reward table', () => {
  assert.deepEqual(SEASON.fixMood.map(f => f.small), [3, 3, 2, 2, 2, 1, 1, 1]);
  assert.deepEqual(SEASON.fixMood.map(f => f.big), [3, 3, 3, 3, 3, 2, 2, 2]);
  assert.deepEqual(SEASON.fixMood.map(f => f.line), [2, 2, 2, 2, 2, 1, 1, 1]);
  assert.deepEqual(SEASON.fixMood[0], DEFAULT_FIX_MOOD);
  assert.deepEqual(SEASON.pressure[0], { trouble: 1, crowd: 1 });
  const s = newSeason(1);
  s.game = 5;
  assert.deepEqual(gameSim(s).fixMood, SEASON.fixMood[5]);
});

test('endGame pays the whole crew and banks the revenue', () => {
  const s = newSeason(2);
  s.sittingOut = [s.crew[1]];
  const sim = played(s);
  const r = endGame(s, sim);
  const all = s.crew.reduce((t, m) => t + wage(m), 0);
  assert.equal(r.wages, all);
  assert.equal(s.money, 5000 + sim.revenue - r.wages);
  assert.equal(r.bank, s.money);
  assert.equal(s.game, 1);
});

test('endGame cashes in and tells it', () => {
  const s = newSeason(3);
  const dee = s.crew[1];
  bankXp(dee, 'plumbing', SPECIALTY_XP);
  const r = endGame(s, played(s));
  assert.deepEqual(dee.specialties, ['plumbing']);
  assert.ok(r.stories.includes('DEE IS A PLUMBER NOW'));
});

test('mood carries: +12 toward 60', () => {
  for (const [from, to] of [[30, 42], [55, 60], [70, 70]]) {
    const s = newSeason(4);
    const sim = played(s);
    sim.mood = from;
    endGame(s, sim);
    assert.equal(s.mood, to);
    assert.equal(gameSim(s).mood, to);
  }
});

test('relocation ends the season early', () => {
  const s = newSeason(5);
  const sim = gameSim(s);
  sim.start();
  sim.mood = 0;
  for (let i = 0; i < 1000 && sim.phase !== 'relocated'; i++) sim.tick();
  const r = endGame(s, sim);
  assert.ok(r.relocated && r.seasonOver && s.over);
  assert.equal(s.results.length, 1);
  assert.throws(() => gameSim(s));
});

test('eight games and done', () => {
  const s = newSeason(6);
  for (let g = 0; g < 8; g++) {
    if (g === 7) assert.equal(s.over, false);
    const sim = gameSim(s);
    playOut(sim);
    endGame(s, sim);
  }
  assert.ok(s.over);
  assert.equal(s.results.length, 8);
  assert.throws(() => gameSim(s));
});

test('a trained staffer sits out exactly one game and keeps everything', () => {
  const s = newSeason(7);
  const sal = s.crew[0];
  bankXp(sal, 'plumbing', 5);
  s.sittingOut = [sal];
  const first = gameSim(s);
  assert.ok(!first.staff.includes(sal));
  playOut(first);
  const keep = JSON.stringify([sal.lv, sal.xp, sal.specialties, sal.quirks]);
  endGame(s, first);
  assert.ok(gameSim(s).staff.includes(sal));
  assert.equal(JSON.stringify([sal.lv, sal.xp, sal.specialties, sal.quirks]), keep);
  assert.deepEqual(s.sittingOut, []);
});

test('a stand that turns failing makes a story', () => {
  const s = newSeason(8);
  const sim = played(s);
  s.infra.wear[3] = 'worn';
  sim.facilities[3].bigSeen = true;
  endGame(s, sim);
  assert.ok(s.stories.some(x => x.text === 'THE 104 BATHROOMS ARE FAILING'));
});

test('pickStories: heaviest four, newest first', () => {
  const ws = [2, 5, 4, 3, 5, 2];
  const st: Story[] = ws.map((weight, seq) => ({ text: `s${seq}`, weight, game: 0, seq }));
  assert.deepEqual(pickStories(st), ['s4', 's3', 's2', 's1']);
});
