import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botAct } from './bots.ts';
import { Sim, TICK, ESCALATE_S, DEFAULT_FIX_MOOD, fixMoodFor, type SimEvent, type Phase } from './sim.ts';
import { postById, nearestPost, standingSpot } from './posts.ts';
import { presetById, type Preset } from './presets.ts';
import { dist } from './layout.ts';
import { FACILITY_KINDS } from './kinds.ts';
import { level, specialtyReady, bankXp, totalXp, LEVEL_XP, SPECIALTY_XP } from './staff.ts';

// Ticks until pred() holds, collecting every event on the way. Throws after maxS sim seconds.
function tickUntil(sim: Sim, pred: () => boolean, maxS = 60, out: SimEvent[] = []): SimEvent[] {
  for (let i = 0; !pred(); i++) {
    if (i > maxS / TICK) throw new Error('tickUntil timed out');
    sim.tick(TICK);
    out.push(...sim.drainEvents());
  }
  return out;
}

// Ticks with the crowd's mood held steady, so a long hands-off run can't relocate the team.
function advanceTo(sim: Sim, phase: Phase, out: SimEvent[] = [], each?: () => void): SimEvent[] {
  return tickUntil(sim, () => { sim.mood = 60; each?.(); return sim.phase === phase; }, 400, out);
}

const fixedOf = (events: SimEvent[], id: number) => events.some(e => e.type === 'fixed' && e.id === id);

test('setPost works on the title screen and is refused after start()', () => {
  const sim = new Sim(1, { pressure: 0 });
  const dee = sim.staff[1];
  assert.equal(sim.setPost(1, 'N109'), true);
  assert.equal(dee.postId, 'N109');
  // Lil Ricky already holds N109's center spot, so Dee takes the next one.
  const spot = standingSpot(postById('N109'), 1);
  assert.deepEqual([dee.x, dee.z, dee.tx, dee.tz], [spot.x, spot.z, spot.x, spot.z]);
  assert.equal(sim.setPost(1, 'NOPE'), false);
  sim.start();
  assert.equal(sim.setPost(1, 'W101'), false);
  assert.equal(dee.postId, 'N109');
});

test('two moveTo calls to E106 end at standing spots at least 2 apart', () => {
  const sim = new Sim(1, { pressure: 0 });
  assert.equal(sim.moveTo(0, 'E106'), false); // not during the title screen
  sim.start();
  assert.equal(sim.moveTo(0, 'E106'), true);
  assert.equal(sim.moveTo(1, 'E106'), true);
  assert.deepEqual(sim.drainEvents().filter(e => e.type === 'moved'), [
    { type: 'moved', staffId: 0, postId: 'E106' },
    { type: 'moved', staffId: 1, postId: 'E106' },
  ]);
  assert.equal(sim.staff[0].state, 'move');
  tickUntil(sim, () => sim.staff[0].state === 'posted' && sim.staff[1].state === 'posted');
  const [sal, dee, marco] = sim.staff;
  assert.equal(sal.postId, 'E106');
  assert.equal(dee.postId, 'E106');
  assert.ok(dist(sal.x, sal.z, dee.x, dee.z) >= 2);
  assert.ok(dist(sal.x, sal.z, marco.x, marco.z) >= 2);
  assert.ok(dist(dee.x, dee.z, marco.x, marco.z) >= 2);
});

test('Big Sal and Lv1 Dee: etaTo a big geyser at W104, and the real fix matches it', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('geyser', 3, 'big');
  const [sal, dee] = sim.staff;
  const salEta = dist(sal.x, sal.z, p.x, p.z) / 46 + 2.5;
  const deeEta = dist(dee.x, dee.z, p.x, p.z) / 34 + 9;
  assert.ok(Math.abs(sim.etaTo(0, p.id) - salEta) < 1e-9);
  assert.ok(Math.abs(sim.etaTo(1, p.id) - deeEta) < 1e-9);
  const t0 = sim.time;
  assert.equal(sim.assign(1, p.id), true);
  const ev: SimEvent[] = [];
  tickUntil(sim, () => fixedOf(ev, p.id), 60, ev);
  assert.ok(Math.abs(sim.time - t0 - deeEta) < 3 * TICK);
});

test('after a job the staffer posts at the nearest post and never heads for STAFF', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('geyser', 3, 'big');
  const dee = sim.staff[1];
  assert.equal(dee.postId, 'STAFF');
  assert.equal(sim.assign(1, p.id), true);
  const room = postById('STAFF');
  const ev: SimEvent[] = [];
  tickUntil(sim, () => fixedOf(ev, p.id), 60, ev);
  tickUntil(sim, () => {
    assert.ok(dist(dee.tx, dee.tz, room.x, room.z) > 20, 'heading for the staff room');
    return dee.state === 'posted';
  });
  assert.equal(dee.postId, nearestPost(p.x, p.z).id);
  assert.equal(dee.postId, 'W104');
  assert.ok(dist(dee.x, dee.z, p.x, p.z) < 3);
});

test('Dee banks 3 plumbing xp per big geyser up to a specialty and grows nothing mid-game', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const ev: SimEvent[] = [];
  let n = 0;
  for (; sim.staff[1].xp.plumbing < SPECIALTY_XP; n++) {
    const p = sim.debugAddProblem('geyser', 3, 'big');
    assert.equal(sim.assign(1, p.id), true);
    tickUntil(sim, () => { sim.mood = 60; return fixedOf(ev, p.id); }, 60, ev);
  }
  assert.ok(ev.every(e => !['levelup', 'specialty'].includes(e.type)));
  assert.equal(sim.staff[1].xp.plumbing, 3 * n);
  assert.equal(level(sim.staff[1]), 1);
  assert.deepEqual(sim.staff[1].specialties, []);
  assert.equal(specialtyReady(sim.staff[1]), 'plumbing');
});

test('an assigned staffer cannot be assigned again until posted or moving', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p1 = sim.debugAddProblem('geyser', 3, 'big');
  const p2 = sim.debugAddProblem('fire', 0, 'big');
  const sal = sim.staff[0];
  assert.equal(sim.assign(0, p1.id), true);
  assert.equal(sal.state, 'run');
  assert.equal(sim.canAssign(0), false);
  assert.equal(sim.assign(0, p2.id), false);
  assert.equal(sim.moveTo(0, 'NW'), false);
  tickUntil(sim, () => sal.state === 'work');
  assert.equal(sim.assign(0, p2.id), false);
  tickUntil(sim, () => sal.state === 'move' || sal.state === 'posted');
  assert.equal(sim.canAssign(0), true);
  assert.equal(sim.assign(0, p2.id), true);
});

test('assign returns false for a problem someone else already has', () => {
  const sim = new Sim(1, { pressure: 0 });
  const p = sim.debugAddProblem('geyser', 3, 'big');
  assert.equal(sim.canAssign(0), false); // title screen
  assert.equal(sim.assign(0, p.id), false);
  sim.start();
  assert.equal(sim.assign(0, p.id), true);
  assert.equal(sim.assign(1, p.id), false);
  assert.equal(p.staffId, 0);
  assert.equal(sim.staff[1].state, 'posted');
  assert.equal(sim.assign(1, 9999), false);
});

test('the sim copies its preset: crew and infra are its own', () => {
  const sim = new Sim(1);
  assert.equal(sim.pressure, 1);
  assert.deepEqual(sim.staff.map(s => s.name), ['Big Sal', 'Dee', 'Marco Two-Mops', 'Lil Ricky']);
  sim.infra.wear[0] = 'failing';
  sim.infra.systems.plumbing = 3;
  sim.staff[0].quirks.push('loudmouth');
  sim.staff[0].xp.plumbing = 99;
  const rookies = presetById('rookies');
  assert.equal(rookies.infra.wear[0], 'worn');
  assert.equal(rookies.infra.systems.plumbing, 1);
  assert.deepEqual(rookies.crew[0].quirks, ['hums']);
  assert.deepEqual(rookies.crew[0].xp, { plumbing: LEVEL_XP[2] });
  assert.deepEqual(new Sim(1).staff[0].quirks, ['hums']);
  const deep = new Sim(2, { preset: presetById('deepBench'), pressure: 2 });
  assert.equal(deep.staff.length, 6);
  assert.equal(deep.infra.wear[1], 'failing');
  assert.equal(deep.pressure, 2);
});

test('crew sharing a post start on separate standing spots', () => {
  const preset: Preset = { ...presetById('rookies'), crew: [{ name: 'A', postId: 'NW' }, { name: 'B', postId: 'NW' }] };
  const sim = new Sim(1, { preset, pressure: 0 });
  const nw = postById('NW');
  assert.deepEqual([sim.staff[0].x, sim.staff[0].z], [nw.x, nw.z]);
  const s1 = standingSpot(nw, 1);
  assert.deepEqual([sim.staff[1].x, sim.staff[1].z], [s1.x, s1.z]);
});

test('assigned carries loud; fixed carries staffId and size; small +1 xp, big +3', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const small = sim.debugAddProblem('fire', 0, 'small');
  assert.equal(sim.assign(3, small.id), true); // Lil Ricky, loudmouth
  assert.deepEqual(sim.drainEvents().find(e => e.type === 'assigned'), { type: 'assigned', staffId: 3, problemId: small.id, loud: true });
  const ev = tickUntil(sim, () => !sim.problems.includes(small));
  const fx = ev.find(e => e.type === 'fixed');
  assert.ok(fx && fx.type === 'fixed');
  assert.equal(fx.staffId, 3);
  assert.equal(fx.size, 'small');
  assert.equal(sim.staff[3].xp.grills, 1);
  const big = sim.debugAddProblem('foam', 4, 'big');
  assert.equal(sim.assign(2, big.id), true); // Marco
  const ev2 = tickUntil(sim, () => !sim.problems.includes(big));
  const fx2 = ev2.find(e => e.type === 'fixed');
  assert.ok(fx2 && fx2.type === 'fixed' && fx2.size === 'big' && fx2.staffId === 2);
  assert.equal(sim.staff[2].xp.taps, 3);
});

test('a quiet staffer is assigned without the loud flag', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('foam', 4, 'big');
  sim.assign(2, p.id);
  assert.deepEqual(sim.drainEvents().find(e => e.type === 'assigned'), { type: 'assigned', staffId: 2, problemId: p.id, loud: false });
});

test('lines: arrival boosts the stand for 10 s and pays 1 service xp, then the staffer posts there', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('line', 6, 'big');
  const dee = sim.staff[1];
  assert.equal(sim.assign(1, p.id), true);
  const ev = tickUntil(sim, () => dee.state === 'work');
  assert.ok(ev.some(e => e.type === 'arrived' && e.staffId === 1));
  assert.ok(fixedOf(ev, p.id));
  assert.ok(Math.abs(dee.workT - 10) < 1e-9);
  assert.ok(Math.abs(sim.facilities[6].boost - 10) < 1e-9);
  assert.equal(dee.xp.service, 1);
  tickUntil(sim, () => dee.state === 'posted', 15);
  assert.equal(dee.postId, nearestPost(p.x, p.z).id);
  assert.equal(dee.xp.service, 1);
});

test('hesitation: state is run at once, and the staffer starts moving once it counts down', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('gulls', 0, 'big');
  const dee = sim.staff[1];
  const calm = sim.etaTo(1, p.id);
  dee.quirks.push('afraidOfBirds');
  assert.ok(Math.abs(sim.etaTo(1, p.id) - calm - 2) < 1e-9);
  assert.equal(sim.assign(1, p.id), true);
  assert.equal(dee.state, 'run');
  assert.equal(dee.hesitate, 2);
  const x0 = dee.x, z0 = dee.z;
  for (let i = 0; i < 59; i++) sim.tick(TICK);
  assert.deepEqual([dee.x, dee.z], [x0, z0]);
  sim.tick(TICK);
  sim.tick(TICK);
  assert.ok(dist(dee.x, dee.z, x0, z0) > 0);
});

test('game counters reset on start(); distance accumulates while moving', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.staff[0].game.distance = 99;
  sim.staff[0].game.halfFixes = 5;
  sim.staff[0].game.closeQ4Posted = 3;
  sim.start();
  assert.deepEqual(sim.staff[0].game, { halfFixes: 0, distance: 0, closeQ4Posted: 0 });
  const dee = sim.staff[1];
  const from = { x: dee.x, z: dee.z };
  sim.moveTo(1, 'NW');
  tickUntil(sim, () => dee.state === 'posted');
  assert.ok(Math.abs(dee.game.distance - dist(from.x, from.z, dee.x, dee.z)) < 1e-6);
});

test('closeQ4Posted grows only for staff posted at a stand during a close Q4', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  advanceTo(sim, 'q4');
  assert.equal(sim.staff[0].game.closeQ4Posted, 0);
  sim.score.home = sim.score.away;
  for (let i = 0; i < 30; i++) sim.tick(TICK);
  assert.ok(Math.abs(sim.staff[0].game.closeQ4Posted - 1) < 1e-6); // Big Sal at W103
  assert.equal(sim.staff[1].game.closeQ4Posted, 0); // Dee in the staff room
});

test('three halftime fixes earn Halftime Hero when the half ends', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  advanceTo(sim, 'half');
  const sal = sim.staff[0];
  for (let n = 0; n < 3; n++) {
    const bath = sim.facilities.find(f => f.def.type === 'bath' && f.problemId == null)!; // a quiet stand: a line may hold #3
    const p = sim.debugAddProblem('geyser', bath.def.id, 'small');
    assert.equal(sim.assign(0, p.id), true);
    const ev: SimEvent[] = [];
    tickUntil(sim, () => { sim.mood = 60; return fixedOf(ev, p.id); }, 20, ev);
    tickUntil(sim, () => sim.canAssign(0));
  }
  assert.equal(sal.game.halfFixes, 3);
  assert.equal(sim.phase, 'half');
  const ev = advanceTo(sim, 'q3');
  assert.deepEqual(ev.filter(e => e.type === 'quirk'), [{ type: 'quirk', staffId: 0, quirk: 'halftimeHero' }]);
  assert.ok(sal.quirks.includes('halftimeHero'));
});

test('a fix within 4 s of a home touchdown earns Fan Favorite', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const homeTD = (e: SimEvent) => e.type === 'score' && e.team === 'home' && e.kind === 'TD';
  const ev: SimEvent[] = [];
  tickUntil(sim, () => { sim.mood = 60; return ev.some(homeTD); }, 400, ev);
  const p = sim.debugAddProblem('foam', 2, 'small'); // Sal's own stand
  assert.equal(sim.assign(0, p.id), true);
  const after: SimEvent[] = [];
  tickUntil(sim, () => fixedOf(after, p.id), 4, after);
  assert.ok(after.some(e => e.type === 'quirk' && e.staffId === 0 && e.quirk === 'fanFavorite'));
});

test('Fan Favorite lifts mood on each fix', () => {
  const run = (fan: boolean) => {
    const sim = new Sim(1, { pressure: 0 });
    if (fan) sim.staff[0].quirks.push('fanFavorite');
    sim.start();
    const p = sim.debugAddProblem('geyser', 3, 'small');
    sim.assign(0, p.id);
    const ev: SimEvent[] = [];
    tickUntil(sim, () => fixedOf(ev, p.id), 10, ev);
    return sim.mood;
  };
  assert.ok(run(true) - run(false) > 0.3);
});

test('the farthest runner earns Marathoner at the final whistle', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const dee = sim.staff[1];
  const ev = advanceTo(sim, 'final', [], () => {
    if (dee.state === 'posted') sim.moveTo(1, dee.postId === 'NW' ? 'SE' : 'NW');
  });
  assert.ok(dee.game.distance >= 400);
  assert.ok(ev.some(e => e.type === 'quirk' && e.staffId === 1 && e.quirk === 'marathoner'));
  assert.ok(dee.quirks.includes('marathoner'));
});

test('debugResolve removes trouble with no xp; the runner reposts at the nearest post', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('geyser', 3, 'big');
  const dee = sim.staff[1];
  sim.assign(1, p.id);
  for (let i = 0; i < 15; i++) sim.tick(TICK);
  sim.debugResolve(p.id);
  assert.ok(!sim.problems.includes(p));
  sim.tick(TICK);
  assert.equal(dee.state, 'move');
  assert.equal(dee.problemId, null);
  assert.equal(dee.postId, nearestPost(dee.x, dee.z, true).id);
  assert.equal(dee.xp.plumbing, 0);
});

test('botAct still plays a whole game', () => {
  const sim = new Sim(2);
  sim.start();
  for (let i = 0; i < 30 * 400 && sim.phase !== 'final' && sim.phase !== 'relocated'; i++) {
    botAct(sim, 'nearest');
    sim.tick(TICK);
    sim.drainEvents();
  }
  assert.ok(sim.phase === 'final' || sim.phase === 'relocated');
  assert.ok(sim.fixedCount > 0);
});

// ---- Task 7: per-stand trouble, two sizes, escalation ----
const stands = (sim: Sim) => sim.problems.filter(p => p.kind !== 'line' && p.kind !== 'cannon');

test('debugAddProblem throws when the facility already has trouble', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.debugAddProblem('geyser', 3, 'small');
  assert.throws(() => sim.debugAddProblem('geyser', 3, 'big'));
  assert.equal(sim.problems.length, 1);
});

test('a runner whose trouble vanishes beside the staff room never reposts at STAFF', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('geyser', 3, 'big');
  const dee = sim.staff[1];
  assert.equal(dee.postId, 'STAFF');
  sim.assign(1, p.id);
  sim.debugResolve(p.id); // Dee is still standing in the staff room
  sim.tick(TICK);
  assert.equal(dee.state, 'move');
  assert.notEqual(dee.postId, 'STAFF');
  assert.equal(postById(dee.postId).kind === 'room', false);
});

test('small trouble left alone turns big after ESCALATE_S and emits escalated once', () => {
  assert.equal(ESCALATE_S, 12);
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('geyser', 3, 'small');
  assert.equal(p.escalateIn, ESCALATE_S);
  const ev: SimEvent[] = [];
  tickUntil(sim, () => p.age > 11.5, 20, ev);
  assert.equal(p.size, 'small');
  tickUntil(sim, () => p.age > 14, 20, ev);
  assert.equal(p.size, 'big');
  assert.deepEqual(ev.filter(e => e.type === 'escalated'), [{ type: 'escalated', id: p.id }]);
});

test('small trouble assigned at age 1 s never escalates, even when the run takes 20 s', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const p = sim.debugAddProblem('geyser', 3, 'small');
  const ev: SimEvent[] = [];
  tickUntil(sim, () => p.age >= 1, 5, ev);
  assert.equal(sim.assign(1, p.id), true);
  sim.staff[1].hesitate = 25; // a very slow run
  tickUntil(sim, () => p.age >= 22, 30, ev);
  assert.equal(p.size, 'small');
  assert.equal(ev.filter(e => e.type === 'escalated').length, 0);
});

test('small trouble drains 0.08 mood/s; big trouble drains faster', () => {
  const drain = (size: 'small' | 'big') => {
    const sim = new Sim(1, { pressure: 0 });
    sim.start();
    sim.debugAddProblem('geyser', 3, size);
    const m0 = sim.mood;
    sim.tick(1);
    return m0 - sim.mood;
  };
  assert.ok(Math.abs(drain('small') - 0.08) < 1e-9);
  assert.ok(Math.abs(drain('big') - 0.24 * (1 + 1 / 25)) < 1e-9);
});

test('a facility never holds two problems, even when a Speed Demon refixes under heavy pressure', () => {
  const sim = new Sim(1, { pressure: 1e6 });
  sim.start();
  sim.debugRefixChance = 1;
  sim.staff[0].quirks.push('speedDemon');
  sim.tick(TICK); // every stand rolls trouble at once; clear stand 3 for the hand-placed job
  const f = sim.facilities[3];
  if (f.problemId != null) sim.debugResolve(f.problemId);
  const big = sim.debugAddProblem('geyser', 3, 'big');
  assert.equal(sim.assign(0, big.id), true);
  const ev: SimEvent[] = [];
  tickUntil(sim, () => fixedOf(ev, big.id), 60, ev);
  assert.equal(sim.problems.filter(p => p.facilityId === 3).length, 1);
  assert.equal(sim.problems.find(p => p.facilityId === 3)!.size, 'small');
  sim.tick(TICK);
  assert.equal(sim.problems.filter(p => p.facilityId === 3).length, 1);
  for (const q of sim.facilities) assert.ok(sim.problems.filter(p => p.facilityId === q.def.id).length <= 1);
});

test('on a failing stand about 60% of trouble comes big', () => {
  const sim = new Sim(3, { pressure: 1e6 });
  sim.infra.wear.fill('failing');
  sim.start();
  let big = 0, n = 0;
  for (let i = 0; n < 2000; i++) {
    if (i > 5000) throw new Error('too slow');
    sim.mood = 60;
    sim.tick(TICK);
    sim.drainEvents();
    for (const p of [...sim.problems]) {
      if (p.kind !== 'cannon' && p.kind !== 'line') { n++; if (p.size === 'big') big++; }
      sim.debugResolve(p.id);
    }
  }
  const share = big / n;
  assert.ok(share > 0.55 && share < 0.65, `big share ${share}`);
});

test('over a hands-off game (seed 3), Lv3 systems produce fewer stand problems than Lv1', () => {
  const count = (level: 1 | 3) => {
    const sim = new Sim(3);
    for (const k of Object.keys(sim.infra.systems) as (keyof typeof sim.infra.systems)[]) sim.infra.systems[k] = level;
    sim.start();
    let n = 0;
    for (let i = 0; i < 30 * 400 && sim.phase !== 'final' && sim.phase !== 'relocated'; i++) {
      sim.mood = 60;
      sim.tick(TICK);
      sim.drainEvents();
      for (const p of stands(sim)) { n++; sim.debugResolve(p.id); }
    }
    return n;
  };
  const lv1 = count(1), lv3 = count(3);
  assert.ok(lv3 < lv1, `Lv3 ${lv3} vs Lv1 ${lv1}`);
});

test('the cannon is a wildcard that starts small, ignores infra, and never exceeds the spectacle cap', () => {
  const sim = new Sim(5);
  sim.start();
  let seen = false;
  for (let i = 0; i < 30 * 70 && !seen; i++) {
    sim.mood = 60;
    sim.tick(TICK);
    sim.drainEvents();
    assert.ok(sim.problems.filter(p => p.kind !== 'line').length <= 3);
    for (const p of stands(sim)) sim.debugResolve(p.id);
    const c = sim.problems.find(p => p.kind === 'cannon');
    if (c) { assert.equal(c.size, 'small'); seen = true; }
  }
  assert.ok(seen, 'no cannon within 70 s');
});

test('with the spectacle cap binding, every stand still gets trouble', () => {
  const sim = new Sim(7, { pressure: 5000 });
  sim.start();
  const hit = new Set<number>();
  for (let i = 0; i < 30 * 170 && sim.phase !== 'final'; i++) {
    sim.tick(TICK);
    sim.drainEvents();
    for (const p of sim.problems) if (p.facilityId != null && p.kind !== 'line') hit.add(p.facilityId);
    // clear trouble so the cap keeps binding and re-binding across the whole game
    if (i % 30 === 29) for (const p of [...sim.problems]) if (p.kind !== 'line') sim.debugResolve(p.id);
  }
  const hosts = sim.facilities.filter(f => FACILITY_KINDS[f.def.type].length > 0).map(f => f.def.id);
  for (const id of hosts) assert.ok(hit.has(id), `stand ${id} never got trouble`);
});

// ---- clutch level-ups ----
const baths = (sim: Sim) => sim.facilities.filter(f => FACILITY_KINDS[f.def.type].includes('geyser')).map(f => f.def.id);
const clutches = (ev: SimEvent[]) => ev.filter(e => e.type === 'clutch');
function clutchSim(roll: number, banked = true): Sim {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  sim.debugClutchRoll = roll;
  if (banked) bankXp(sim.staff[1], 'plumbing', Math.max(LEVEL_XP[1], SPECIALTY_XP)); // Dee: Lv2 and a specialty banked, still Lv1
  return sim;
}
// Assign Dee (or `who`) to a fresh geyser and tick until it's fixed, holding mood at `mood` (or per moodFn).
function fixGeyser(sim: Sim, ev: SimEvent[], mood: number | (() => number), size: 'big' | 'small' = 'big', who = 1, at = baths(sim)[0]) {
  const p = sim.debugAddProblem('geyser', at, size);
  assert.equal(sim.assign(who, p.id), true);
  tickUntil(sim, () => { sim.mood = typeof mood === 'number' ? mood : mood(); return fixedOf(ev, p.id); }, 60, ev);
  return p;
}

test('clutch: banked Dee on a big geyser at mood 10 levels up halfway through', () => {
  const sim = clutchSim(0);
  const ev: SimEvent[] = [];
  const p = sim.debugAddProblem('geyser', baths(sim)[0], 'big');
  assert.equal(sim.assign(1, p.id), true);
  let firedAt = -1;
  tickUntil(sim, () => { sim.mood = 10; if (firedAt < 0 && sim.clutchHero === 1) firedAt = p.progress; return fixedOf(ev, p.id); }, 60, ev);
  assert.deepEqual(clutches(ev), [{ type: 'clutch', staffId: 1, level: 2 }]);
  assert.ok(ev.findIndex(e => e.type === 'clutch') < ev.findIndex(e => e.type === 'fixed' && e.id === p.id));
  assert.ok(firedAt >= 0.5 && firedAt < 0.6, `fired at progress ${firedAt}`);
  assert.equal(level(sim.staff[1]), 2);
  assert.deepEqual(sim.staff[1].specialties, []);
  assert.equal(sim.clutchHero, 1);
});

test('no clutch above the danger line', () => {
  // Held at 26: a big problem drains mood inside the tick before the arrival roll; exact 25 is pinned in clutch.test.ts.
  const sim = clutchSim(0); const ev: SimEvent[] = [];
  fixGeyser(sim, ev, 26);
  assert.deepEqual(clutches(ev), []); assert.equal(level(sim.staff[1]), 1);
});

test('no clutch without banked xp', () => {
  const sim = clutchSim(0, false); const ev: SimEvent[] = [];
  fixGeyser(sim, ev, 10);
  assert.deepEqual(clutches(ev), []); assert.equal(level(sim.staff[1]), 1);
});

test('no clutch on small trouble', () => {
  const sim = clutchSim(0); const ev: SimEvent[] = [];
  fixGeyser(sim, ev, 10, 'small');
  assert.deepEqual(clutches(ev), []);
});

test('a missed roll means no clutch on that fix', () => {
  const sim = clutchSim(0.99); const ev: SimEvent[] = [];
  fixGeyser(sim, ev, 5);
  assert.deepEqual(clutches(ev), []); assert.equal(sim.clutchHero, null);
});

test('at most one clutch per game', () => {
  const sim = clutchSim(0); const ev: SimEvent[] = [];
  fixGeyser(sim, ev, 10);
  bankXp(sim.staff[1], 'plumbing', Math.max(0, LEVEL_XP[2] - totalXp(sim.staff[1]))); // Lv3 banked, Lv2 applied
  fixGeyser(sim, ev, 10);
  assert.equal(clutches(ev).length, 1); assert.equal(level(sim.staff[1]), 2);
});

test('two banked staffers at once: one clutch', () => {
  const sim = clutchSim(0); const ev: SimEvent[] = [];
  bankXp(sim.staff[3], 'plumbing', LEVEL_XP[1]);
  const [a, b] = baths(sim);
  const pa = sim.debugAddProblem('geyser', a, 'big');
  const pb = sim.debugAddProblem('geyser', b, 'big');
  assert.equal(sim.assign(1, pa.id), true); assert.equal(sim.assign(3, pb.id), true);
  tickUntil(sim, () => { sim.mood = 10; return fixedOf(ev, pa.id) && fixedOf(ev, pb.id); }, 90, ev);
  assert.equal(clutches(ev).length, 1);
});

test('a pending clutch dies with its problem', () => {
  const sim = clutchSim(0); const ev: SimEvent[] = [];
  const p = sim.debugAddProblem('geyser', baths(sim)[0], 'big');
  assert.equal(sim.assign(1, p.id), true);
  tickUntil(sim, () => { sim.mood = 10; return sim.staff[1].state === 'work'; }, 60, ev);
  sim.debugResolve(p.id);
  tickUntil(sim, () => { sim.mood = 10; return sim.staff[1].state !== 'work'; }, 5, ev);
  assert.deepEqual(clutches(ev), []);
  tickUntil(sim, () => { sim.mood = 10; return sim.canAssign(1); }, 30, ev);
  fixGeyser(sim, ev, 10);
  assert.deepEqual(clutches(ev), [{ type: 'clutch', staffId: 1, level: 2 }]);
});

test('mood recovering after the roll still fires', () => {
  const sim = clutchSim(0); const ev: SimEvent[] = [];
  fixGeyser(sim, ev, () => (sim.staff[1].state === 'work' ? 40 : 10));
  assert.equal(clutches(ev).length, 1);
});

// ---- carried crew, infra, mood and crowd ----
test('a carried crew keeps its people, xp and quirks; per-game state resets', () => {
  const a = new Sim(1, { pressure: 0 });
  bankXp(a.staff[1], 'plumbing', 6);
  a.staff[1].state = 'work';
  a.staff[1].game.distance = 99;
  const quirks = [...a.staff[1].quirks];
  const b = new Sim(2, { crew: [a.staff[1], a.staff[0]], pressure: 0 });
  assert.equal(b.staff[0], a.staff[1]);
  assert.equal(b.staff[0].id, 0);
  assert.equal(b.staff[1].id, 1);
  assert.equal(b.staff[0].state, 'posted');
  assert.equal(b.staff[0].game.distance, 0);
  assert.equal(b.staff[0].xp.plumbing, 6);
  assert.deepEqual(b.staff[0].quirks, quirks);
});

test('a carried infra is copied', () => {
  const infra = presetById('rookies').infra;
  const sim = new Sim(1, { infra, pressure: 0 });
  const before = infra.wear[0];
  sim.infra.wear[0] = 'failing';
  assert.equal(infra.wear[0], before);
  assert.notEqual(sim.infra, infra);
});

test('a carried mood is the starting mood', () => {
  assert.equal(new Sim(1, { mood: 40 }).mood, 40);
  assert.equal(new Sim(1).mood, 62);
});

test('crowd scales how often fans head to the stands', () => {
  const total = (crowd: number) => {
    let n = 0;
    for (const seed of [1, 2, 3]) {
      const sim = new Sim(seed, { pressure: 0, crowd });
      sim.start();
      for (let t = 0; t < 160; t += TICK) { sim.mood = 60; sim.tick(TICK); }
      n += sim.served;
    }
    return n;
  };
  const base = total(1), packed = total(1.2);
  assert.ok(packed >= 1.08 * base, `served ${packed} vs ${base}`);
});

test('bigSeen marks stands that had big trouble', () => {
  const sim = new Sim(1, { pressure: 0 });
  sim.start();
  const [a, b, c] = baths(sim);
  sim.debugAddProblem('geyser', a, 'big');
  sim.debugAddProblem('geyser', b, 'small');
  assert.equal(sim.facilities[b].bigSeen, false);
  tickUntil(sim, () => { sim.mood = 60; return sim.facilities[b].bigSeen; }, ESCALATE_S + 5);
  assert.equal(sim.facilities[a].bigSeen, true);
  assert.equal(sim.facilities[c].bigSeen, false);
});

test('highlights record earned quirks and the clutch', () => {
  const sim = clutchSim(0); const ev: SimEvent[] = [];
  fixGeyser(sim, ev, 10);
  assert.deepEqual(sim.highlights.filter(h => h.type === 'clutch'), [{ type: 'clutch', staffId: 1 }]);
  const sim2 = new Sim(1, { pressure: 0 }); sim2.start();
  const ev2: SimEvent[] = [];
  for (let i = 0; i < 3; i++) fixGeyser(sim2, ev2, 60);
  assert.ok(sim2.highlights.some(h => h.type === 'quirk' && h.staffId === 1 && h.quirk === 'waterproof'));
});

test('fixMoodFor picks small, big or line', () => {
  const fm = { small: 3, big: 2, line: 1 };
  assert.equal(fixMoodFor('geyser', 'small', fm), 3);
  assert.equal(fixMoodFor('geyser', 'big', fm), 2);
  assert.equal(fixMoodFor('line', 'big', fm), 1);
});

test("a fix pays the sim's fixMood", () => {
  const run = (fixMood: { small: number; big: number; line: number }) => {
    const sim = new Sim(1, { pressure: 0, fixMood });
    sim.start();
    const p = sim.debugAddProblem('geyser', 3, 'small');
    assert.equal(sim.assign(1, p.id), true);
    const ev: SimEvent[] = [];
    // Hold mood at 50 (factor 1) until Dee is working the geyser, then let it run.
    tickUntil(sim, () => { if (sim.staff[1].state === 'work') return true; sim.mood = 50; return false; }, 60, ev);
    tickUntil(sim, () => fixedOf(ev, p.id), 60, ev);
    return sim.mood;
  };
  const diff = run(DEFAULT_FIX_MOOD) - run({ small: 1, big: 1, line: 1 });
  assert.ok(Math.abs(diff - 2) < 1e-9, `diff ${diff}`);
});

test('game 1 is unchanged by default', () => {
  assert.deepEqual(new Sim(1, {}).fixMood, DEFAULT_FIX_MOOD);
});
