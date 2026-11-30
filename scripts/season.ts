// Headless season balance: 8 seeds x break strategies, game-day bot 'nearest'. Exits non-zero unless S1-S9 all pass.
import { Sim, TICK } from '../src/sim/sim.ts';
import { botAct, breakBot, ordersOnOffer, type BreakStrategy } from '../src/sim/bots.ts';
import { newSeason, gameSim, endGame, SEASON } from '../src/sim/season.ts';
import { openBreak, closeBreak, canOrder, orderCost, type Break } from '../src/sim/break.ts';
import { ORDER_SLOTS } from '../src/sim/economy.ts';
import { presetById } from '../src/sim/presets.ts';
import { makeStaff, xpLevel, level, totalXp } from '../src/sim/staff.ts';
import { cloneInfra, type Wear } from '../src/sim/infra.ts';

const STRATS: BreakStrategy[] = ['none', 'patch', 'hire', 'upgrade', 'spender'];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const GAMES = SEASON.games;

/** Plays a game with the 'nearest' bot; returns its problem count. */
function play(sim: Sim): number {
  sim.start();
  let probs = 0;
  for (let i = 0; i < 30 * 400 && sim.phase !== 'final' && sim.phase !== 'relocated'; i++) {
    botAct(sim, 'nearest');
    sim.tick(TICK);
    for (const e of sim.drainEvents()) if (e.type === 'problem') probs++;
  }
  return probs;
}

/** S4: replays the spender's orders slot by slot; true if a slot settled for less than the priciest order valid there, or stayed empty. */
function spenderBound(b: Break): boolean {
  const chosen = [...b.orders];
  b.orders = [];
  let bound = false;
  for (let i = 0; i < ORDER_SLOTS; i++) {
    const valid = ordersOnOffer(b).filter((o) => { const r = canOrder(b, o); return r === true || r === 'money'; });
    const best = Math.max(0, ...valid.map((o) => orderCost(b, o)));
    const pick = chosen[i];
    if (!pick || orderCost(b, pick) < best) bound = true;
    if (pick) b.orders.push(pick);
  }
  return bound;
}

interface Run {
  mood: number[]; // end mood of each game played; shorter than GAMES when the season relocated early
  ended: number; // the game the season ended on (GAMES, or the relocation game), 1-based
  bank: number[]; // money after each game's wages (before the break)
  relocated: boolean;
  levels: number; specialties: number; // gained over the season, whole crew
  grew: { start: number; lv: number; xp: number; breaks: number[] }[]; // per season-start staffer: applied levels and xp gained over the season; applied level after each settled game
  banked1: number[]; // per game-1 staffer: levels banked, before cash-in
  xp1: number[]; // per game-1 staffer: xp banked during game 1
  gensSpec1: number; gens1: number; genSpecialized: boolean; // generalists: started the season (or were hired) with no specialty
  probs1: number; worn1: number; revenue1: number; wages1: number;
  spenderBound: boolean;
}

function season(seed: number, strat: BreakStrategy): Run {
  const s = newSeason(seed);
  const gens = s.crew.filter((m) => m.specialties.length === 0);
  const start = s.crew.map((m) => ({ m, lv: level(m), xp: totalXp(m) }));
  const run: Run = {
    mood: [], ended: 0, bank: [], relocated: false, levels: 0, specialties: 0, grew: [],
    banked1: [], xp1: [], gensSpec1: 0, gens1: 0, genSpecialized: false,
    probs1: 0, worn1: 0, revenue1: 0, wages1: 0, spenderBound: false,
  };
  const afterGame: number[][] = start.map(() => []);
  while (!s.over) {
    const g = s.game;
    const sim = gameSim(s);
    const xp0 = new Map(sim.staff.map((m) => [m, totalXp(m)]));
    const probs = play(sim);
    const before = new Map(s.crew.map((m) => [m, { lv: level(m), specs: m.specialties.length }]));
    const wear0: Wear[] = [...s.infra.wear];
    if (g === 0) {
      run.banked1 = sim.staff.map((m) => xpLevel(m) - level(m));
      run.xp1 = sim.staff.map((m) => totalXp(m) - xp0.get(m)!);
    }
    const r = endGame(s, sim);
    for (const m of s.crew) {
      const was = before.get(m)!;
      run.levels += level(m) - was.lv;
      run.specialties += m.specialties.length - was.specs;
    }
    run.mood[g] = sim.mood;
    run.ended = g + 1;
    start.forEach(({ m }, i) => afterGame[i].push(level(m)));
    run.bank.push(r.bank);
    run.relocated ||= r.relocated;
    if (g === 0) {
      run.probs1 = probs;
      run.worn1 = s.infra.wear.filter((w, i) => w !== wear0[i]).length;
      run.revenue1 = r.revenue;
      run.wages1 = r.wages;
      run.gensSpec1 = gens.filter((m) => m.specialties.length > 0).length;
      run.gens1 = gens.length;
    }
    if (s.over) break;
    const b = openBreak(s);
    breakBot(b, strat);
    if (g === 0 && strat === 'spender') run.spenderBound = spenderBound(b);
    for (const o of b.orders) if (o.kind === 'hire' && b.board[o.candidate].member.specialties.length === 0) gens.push(b.board[o.candidate].member);
    closeBreak(b);
  }
  run.genSpecialized = gens.some((m) => m.specialties.length > 0);
  run.grew = start.map(({ m, lv, xp }, i) => ({ start: lv, lv: level(m) - lv, xp: totalXp(m) - xp, breaks: afterGame[i] }));
  return run;
}

/** S6: the rookies, fresh, from the season's starting mood, under game `g`'s pressure, crowd and fix rewards; returns the end mood. */
function pressureMood(seed: number, g: number): number {
  const p = presetById('rookies');
  const pr = SEASON.pressure[g];
  const sim = new Sim(seed, {
    crew: p.crew.map((c, i) => makeStaff(i, c)), infra: cloneInfra(p.infra), mood: SEASON.startMood,
    pressure: pr.trouble, crowd: pr.crowd, fixMood: SEASON.fixMood[g],
  });
  play(sim);
  return sim.mood;
}

/** S7: all systems Lv3, every stand good, deepBench's 6 staff, the last game's pressure and crowd. */
function maxedProblems(seed: number): number {
  const s = newSeason(seed);
  s.game = GAMES - 1;
  s.crew = presetById('deepBench').crew.map((c, i) => makeStaff(i, c));
  s.infra = { systems: { plumbing: 3, grills: 3, taps: 3, netting: 3 }, wear: s.infra.wear.map((): Wear => 'good') };
  return play(gameSim(s));
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a: number[]) => { const b = [...a].sort((x, y) => x - y); const n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const k = (n: number) => `${(n / 1000).toFixed(1)}k`;

const res = {} as Record<BreakStrategy, Run[]>;
console.log('strategy  mood g1/g2/g3        reloc/8  ended  levels  specs  bank g1/g2/g3');
for (const st of STRATS) {
  const rs = SEEDS.map((seed) => season(seed, st));
  res[st] = rs;
  // a season that relocated has no later games: average over the seasons that played game g
  const played = (g: number) => rs.filter((r) => r.mood.length > g);
  const moods = [0, 1, 2].map((g) => mean(played(g).map((r) => r.mood[g])).toFixed(1).padStart(5)).join(' ');
  const banks = [0, 1, 2].map((g) => k(mean(played(g).map((r) => r.bank[g]))).padStart(6)).join(' ');
  console.log(`${st.padEnd(9)} ${moods}  ${String(rs.filter((r) => r.relocated).length).padStart(7)}  ${mean(rs.map((r) => r.ended)).toFixed(1).padStart(5)}  ${mean(rs.map((r) => r.levels)).toFixed(1).padStart(6)}  ${mean(rs.map((r) => r.specialties)).toFixed(1).padStart(5)}  ${banks}`);
}

const none = res.none;
const banked1 = none.flatMap((r) => r.banked1);
const rookieProbs = median(none.map((r) => r.probs1));
const maxedProbs = median(SEEDS.map(maxedProblems));
// S5: each season's last game played (a relocated season counts its relocation game)
const lastMood = (st: BreakStrategy) => mean(res[st].map((r) => r.mood.at(-1)!));
const calm = mean(SEEDS.map((seed) => pressureMood(seed, 0)));
const pressed = mean(SEEDS.map((seed) => pressureMood(seed, GAMES - 1)));
// S9: per season, the busiest season-start staffer is the one who earned the most xp
const busyOf = (r: Run) => r.grew.reduce((a, b) => (b.xp > a.xp ? b : a));
// breaks before game 6 = after each of games 1-5 is settled (fewer if the season relocated sooner)
const earlyLv5 = none.filter((r) => busyOf(r).breaks.slice(0, 5).some((lv) => lv >= 5)).length;
// the game (1-based) on which the busiest staffer first applied Lv5, or 0 if never
const lv5Game = (r: Run) => busyOf(r).breaks.findIndex((lv) => lv >= 5) + 1;
const lv5ByEnd = none.filter((r) => lv5Game(r) > 0).length;
console.log('busiest staffer per none season (seed: start Lv -> final Lv, hit Lv5 on game): '
  + none.map((r, i) => { const b = busyOf(r); return `${SEEDS[i]}: ${b.start}->${b.start + b.lv}, ${lv5Game(r) || 'never'}`; }).join(' | '));
const grown = none.flatMap((r) => r.grew.map((g) => g.lv));
console.log(`game 1: revenue ${k(mean(none.map((r) => r.revenue1)))}, wages ${k(mean(none.map((r) => r.wages1)))} (${(100 * mean(none.map((r) => r.wages1 / r.revenue1))).toFixed(1)}%), `
  + `xp/staffer median ${median(none.flatMap((r) => r.xp1))}, banked levels ${JSON.stringify([0, 1, 2, 3, 4].map((n) => banked1.filter((b) => b === n).length))}, `
  + `relocated ${JSON.stringify(Object.fromEntries(STRATS.map((st) => [st, res[st].filter((r) => r.relocated).length])))}, `
  + `stands worn ${JSON.stringify(none.map((r) => r.worn1))}`);

const of8 = (n: number) => `${n}/8`;
const s2 = none.filter((r) => r.genSpecialized).length;
const s3 = none.filter((r) => r.gensSpec1 <= r.gens1 / 2).length;
const s4 = res.spender.filter((r) => r.spenderBound).length;
const worn = median(none.map((r) => r.worn1));
const checks: [string, boolean, string][] = [
  ['S1 after game 1, the median staffer has banked at most 1 level', median(banked1) <= 1, String(median(banked1))],
  ['S2 a generalist specializes during the season in >=6/8 seasons', s2 >= 6, of8(s2)],
  ['S3 after game 1, at most half the generalists have a specialty in >=6/8 seasons', s3 >= 6, of8(s3)],
  ['S4 money binds: after game 1, spender could not afford its first choice in every slot in >=6/8 seasons', s4 >= 6, of8(s4)],
  ['S5 investing pays: mean end mood of the last game played for patch and for upgrade > none', lastMood('patch') > lastMood('none') && lastMood('upgrade') > lastMood('none'),
    `${lastMood('patch').toFixed(1)}, ${lastMood('upgrade').toFixed(1)} vs ${lastMood('none').toFixed(1)}`],
  ['S6 pressure bites: same crew and seed, game-8 pressure and rewards end at least 3 mood lower than game 1 (seeds 1–8)', calm - pressed >= 3,
    `${pressed.toFixed(1)} vs ${calm.toFixed(1)}`],
  ["S7 not buyable: a maxed stadium at game-8 pressure gets >=50% of the median problems of rookies' game 1", maxedProbs >= 0.5 * rookieProbs,
    `${maxedProbs} vs ${rookieProbs}`],
  ['S8 wear: after game 1, the median number of stands that dropped a step is 2-5', worn >= 2 && worn <= 5, String(worn)],
  ['S9 growth lasts the season: with none and nearest, the busiest staffer is below Lv5 at every break before game 6 AND reaches Lv5 by the end of game 8 in >=4/8 seasons, and the median staffer gains >=2 levels',
    earlyLv5 === 0 && lv5ByEnd >= 4 && median(grown) >= 2,
    `Lv5 before game 6 in ${earlyLv5}/8, by game 8 in ${lv5ByEnd}/8, median staffer gains ${median(grown)}`],
];
for (const [name, ok, got] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name} [${got}]`);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
