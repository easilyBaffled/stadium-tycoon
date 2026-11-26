import { Sim, botAct, TICK } from '../src/sim/sim.ts';
function run(seed: number, mode: 'bot'|'lazy'|'slow') {
  const sim = new Sim(seed); sim.start();
  let i = 0; let minMood = 100; let maxQ = 0; let probs = 0;
  while (sim.phase !== 'final' && sim.phase !== 'relocated' && i < 30*400) {
    if (mode === 'bot' || (mode === 'slow' && i % 90 === 0)) botAct(sim);
    sim.tick(TICK); i++;
    for (const e of sim.drainEvents()) if (e.type === 'problem') probs++;
    minMood = Math.min(minMood, sim.mood);
    for (let f = 0; f < 12; f++) maxQ = Math.max(maxQ, sim.queueLen(f));
  }
  return { seed, mode, arch: sim.script.archetype, phase: sim.phase, t: sim.time.toFixed(0), score: `${sim.score.home}-${sim.score.away}`, mood: sim.mood.toFixed(0), minMood: minMood.toFixed(0), rev: sim.revenue, served: sim.served, gaveUp: sim.gaveUp, fixed: sim.fixedCount, probs, maxQ, stars: sim.stars };
}
for (const mode of ['bot','slow','lazy'] as const) for (let s = 1; s <= 6; s++) console.log(JSON.stringify(run(s, mode)));
