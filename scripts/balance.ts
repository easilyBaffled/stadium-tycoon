import { Sim, TICK } from '../src/sim/sim.ts';
import { botAct, type Strategy } from '../src/sim/bots.ts';
import { PRESETS } from '../src/sim/presets.ts';
import { specialtyReady } from '../src/sim/staff.ts';

const STRATS: Strategy[] = ['nearest', 'specialist', 'lazy'];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const Q4_START = 134;

interface R { relocated: boolean; relocTime: number; mood: number; probs: number; specialty: boolean; clutch: boolean; minMood: number }
function run(presetId: string, strat: Strategy, seed: number): R {
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const sim = new Sim(seed, { preset });
  sim.start();
  const generalists = new Set(sim.staff.filter((m) => m.specialties.length === 0).map((m) => m.id));
  let probs = 0, specialty = false, relocated = false, relocTime = Infinity;
  let clutch = false, minMood = sim.mood;
  for (let i = 0; i < 30 * 400 && sim.phase !== 'final' && sim.phase !== 'relocated'; i++) {
    botAct(sim, strat);
    sim.tick(TICK);
    minMood = Math.min(minMood, sim.mood);
    for (const e of sim.drainEvents()) {
      if (e.type === 'problem') probs++;
      if (e.type === 'clutch') clutch = true;
      if (e.type === 'relocated') { relocated = true; relocTime = sim.time; }
    }
  }
  // xp banks during a game: did a generalist bank enough for a specialty by the end?
  specialty = sim.staff.some((m) => generalists.has(m.id) && specialtyReady(m) != null);
  return { relocated, relocTime, mood: sim.mood, probs, specialty, clutch, minMood };
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const res: Record<string, R[]> = {};
console.log('preset      strategy    reloc/8  meanMood  meanProbs  specialty/8  clutch/8');
for (const p of PRESETS) for (const s of STRATS) {
  const rs = SEEDS.map((seed) => run(p.id, s, seed));
  res[`${p.id}/${s}`] = rs;
  console.log(`${p.id.padEnd(11)} ${s.padEnd(11)} ${String(rs.filter((r) => r.relocated).length).padStart(7)}  ${mean(rs.map((r) => r.mood)).toFixed(1).padStart(8)}  ${mean(rs.map((r) => r.probs)).toFixed(1).padStart(9)}  ${String(rs.filter((r) => r.specialty).length).padStart(11)}  ${String(rs.filter((r) => r.clutch).length).padStart(8)}`);
}

const checks: [string, boolean][] = [
  ['1 lazy relocates on every preset and seed before Q4', PRESETS.every((p) => res[`${p.id}/lazy`].every((r) => r.relocated && r.relocTime < Q4_START))],
  ['2 rookies: nearest and specialist each finish without relocating on >=6/8', (['nearest', 'specialist'] as const).every((s) => res[`rookies/${s}`].filter((r) => !r.relocated).length >= 6)],
  ['3 some preset: strategies differ in mean mood by >=8', PRESETS.some((p) => Math.abs(mean(res[`${p.id}/nearest`].map((r) => r.mood)) - mean(res[`${p.id}/specialist`].map((r) => r.mood))) >= 8)],
  ['4 shinyPipes/nearest averages >=6 problems per game', mean(res['shinyPipes/nearest'].map((r) => r.probs)) >= 6],
  ['5 rookies/nearest: a generalist banks a specialty on >=3/8 seeds', res['rookies/nearest'].filter((r) => r.specialty).length >= 3],
  ['6 clutch fires in <=1/3 of nearest+specialist games, only in games that dipped under 25', (() => {
    const played = PRESETS.flatMap((p) => [...res[`${p.id}/nearest`], ...res[`${p.id}/specialist`]]);
    const fired = played.filter((r) => r.clutch);
    return fired.length * 3 <= played.length && fired.every((r) => r.minMood < 25);
  })()],
];
for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
