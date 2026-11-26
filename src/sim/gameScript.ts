// The game on the field is the weather: a pre-rolled script of drives the player can't control.
import { type Rng, range, weighted, mulberry32 } from './rng.ts';

export type Team = 'home' | 'away';
export type DriveResult = 'TD' | 'FG' | 'PUNT' | 'TO';
export type Archetype = 'nailbiter' | 'comeback' | 'blowout' | 'collapse';

export interface Drive {
  team: Team;
  t0: number; // play-time seconds (0..PLAY_TIME)
  t1: number;
  result: DriveResult;
  y0: number; // yard line from home goal (0..100)
  y1: number;
}

export interface GameScript {
  archetype: Archetype;
  drives: Drive[];
  final: { home: number; away: number };
}

export const QUARTER_LEN = 32; // real seconds per quarter at speed 1
export const PLAY_TIME = QUARTER_LEN * 4;

type Odds = Record<DriveResult, number>;

function odds(arch: Archetype, team: Team, q: number): Odds {
  const base: Odds = { TD: 0.26, FG: 0.18, PUNT: 0.42, TO: 0.14 };
  const hot: Odds = { TD: 0.5, FG: 0.2, PUNT: 0.24, TO: 0.06 };
  const cold: Odds = { TD: 0.1, FG: 0.12, PUNT: 0.56, TO: 0.22 };
  switch (arch) {
    case 'blowout':
      return team === 'home' ? hot : cold;
    case 'collapse':
      return team === 'away' ? hot : cold;
    case 'comeback':
      if (q < 2) return team === 'away' ? hot : cold;
      return team === 'home' ? hot : cold;
    default:
      return { TD: 0.3, FG: 0.22, PUNT: 0.36, TO: 0.12 };
  }
}

const pts = (r: DriveResult) => (r === 'TD' ? 7 : r === 'FG' ? 3 : 0);

function rollOnce(r: Rng, arch: Archetype): GameScript {
  const drives: Drive[] = [];
  let t = 0.5;
  let team: Team = r() < 0.5 ? 'home' : 'away';
  let home = 0, away = 0;
  while (t < PLAY_TIME - 3) {
    const dur = Math.min(range(r, 7, 12.5), PLAY_TIME - t - 0.3);
    const q = Math.min(3, Math.floor(t / QUARTER_LEN));
    const res = weighted(r, odds(arch, team, q));
    // yard lines from the home goal: home drives go up, away drives go down
    const start = range(r, 18, 35);
    // end spot measured from the offense's own goal line
    const end = res === 'TD' ? 100 : res === 'FG' ? 100 - range(r, 15, 32) : Math.min(85, start + range(r, 8, 40));
    const y0 = team === 'home' ? start : 100 - start;
    const y1 = team === 'home' ? end : 100 - end;
    drives.push({ team, t0: t, t1: t + dur, result: res, y0, y1 });
    if (team === 'home') home += pts(res);
    else away += pts(res);
    t += dur + range(r, 0.6, 1.4);
    team = team === 'home' ? 'away' : 'home';
  }
  return { archetype: arch, drives, final: { home, away } };
}

function scoreAt(s: GameScript, t: number) {
  let home = 0, away = 0;
  for (const d of s.drives) {
    if (d.t1 <= t) {
      if (d.team === 'home') home += pts(d.result);
      else away += pts(d.result);
    }
  }
  return { home, away };
}

function accepts(s: GameScript): boolean {
  const f = s.final;
  const diff = f.home - f.away;
  const half = scoreAt(s, QUARTER_LEN * 2);
  const q4 = scoreAt(s, QUARTER_LEN * 3);
  if (f.home + f.away < 13) return false;
  switch (s.archetype) {
    case 'blowout':
      return diff >= 17;
    case 'collapse':
      return diff <= -17;
    case 'comeback':
      return half.away - half.home >= 10 && diff > 0;
    case 'nailbiter':
      return Math.abs(diff) <= 7 && Math.abs(q4.home - q4.away) <= 8 && diff !== 0;
  }
}

export function rollGameScript(seed: number): GameScript {
  const r = mulberry32(seed);
  const arch = weighted<Archetype>(r, { nailbiter: 0.35, comeback: 0.25, blowout: 0.2, collapse: 0.2 });
  for (let i = 0; i < 400; i++) {
    const s = rollOnce(r, arch);
    if (accepts(s)) return s;
  }
  return rollOnce(r, 'nailbiter');
}

export { pts, scoreAt };
