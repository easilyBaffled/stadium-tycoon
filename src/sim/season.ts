// The season: eight home games. Builds each game's Sim, then settles it (wages, growth, wear, mood, stories).
import { Sim, type FixMood } from './sim.ts';
import { presetById } from './presets.ts';
import { cloneInfra, wearAfterGame, type Infra } from './infra.ts';
import { makeStaff, cashIn, wage, type StaffMember } from './staff.ts';
import { SPEC_TITLE } from './kinds.ts';
import { QUIRKS, QUIRK_HEADLINE } from './quirks.ts';

// Fans expect more as the season wears on: what a fix pays, by game (small / big / line served).
const FIX_MOOD: FixMood[] = [
  { small: 3, big: 3, line: 2 }, { small: 3, big: 3, line: 2 },
  { small: 2, big: 3, line: 2 }, { small: 2, big: 3, line: 2 }, { small: 2, big: 3, line: 2 },
  { small: 1, big: 2, line: 1 }, { small: 1, big: 2, line: 1 }, { small: 1, big: 2, line: 1 },
];

export const SEASON = {
  games: 8, startMoney: 5000, startMood: 62, recover: 12, recoverCap: 60,
  pressure: Array.from({ length: 8 }, (_, g) => ({ trouble: 1 + 0.05 * g, crowd: 1 + 0.04 * g })),
  fixMood: FIX_MOOD,
};

export interface Story { text: string; weight: number; staff?: string; game: number; seq: number }
export interface GameResult { stars: number; revenue: number; wages: number; endMood: number; relocated: boolean }
export interface Season {
  seed: number;
  game: number; // index of the next game to play, 0-based
  money: number;
  mood: number;
  crew: StaffMember[];
  sittingOut: StaffMember[];
  infra: Infra;
  results: GameResult[];
  stories: Story[];
  over: boolean;
}
export interface GameReport {
  game: number; stars: number; revenue: number; wages: number; bank: number;
  stories: string[]; relocated: boolean; seasonOver: boolean;
}

const WEIGHT = { specialty: 5, clutch: 5, quirk: 4, failing: 3, levelup: 2 } as const;
const STAND_NOUN = { bath: 'BATHROOMS', dogs: 'GRILL', beer: 'TAPS' } as const;

export function newSeason(seed: number): Season {
  const p = presetById('rookies');
  return {
    seed, game: 0, money: SEASON.startMoney, mood: SEASON.startMood,
    crew: p.crew.map((c, i) => makeStaff(i, c)), sittingOut: [], infra: cloneInfra(p.infra),
    results: [], stories: [], over: false,
  };
}

export function gameSeed(s: Season): number {
  return (s.seed * 31 + s.game * 7919 + 1) % 1000003;
}

export function gameSim(s: Season): Sim {
  if (s.over) throw new Error('the season is over');
  const pr = SEASON.pressure[s.game];
  return new Sim(gameSeed(s), {
    crew: s.crew.filter(m => !s.sittingOut.includes(m)),
    infra: s.infra, mood: s.mood, pressure: pr.trouble, crowd: pr.crowd, fixMood: SEASON.fixMood[s.game],
  });
}

export function endGame(s: Season, sim: Sim): GameReport {
  const game = s.game;
  let seq = s.stories.length;
  const tell = (text: string, weight: number, staff?: string) => s.stories.push({ text, weight, staff, game, seq: seq++ });
  const before = s.stories.length;

  const wages = s.crew.reduce((t, m) => t + wage(m), 0);
  s.money += sim.revenue - wages;

  for (const h of sim.highlights) {
    const m = sim.staff.find(x => x.id === h.staffId);
    if (!m) continue;
    const NAME = m.name.toUpperCase();
    if (h.type === 'clutch') { tell(`${NAME} CAME UP CLUTCH`, WEIGHT.clutch, m.name); continue; }
    const head = QUIRK_HEADLINE[h.quirk];
    if (head) tell(`${head.replace('{N}', NAME)}: ${QUIRKS[h.quirk].name}`, WEIGHT.quirk, m.name);
  }

  for (const m of s.crew) {
    const NAME = m.name.toUpperCase();
    for (const g of cashIn(m)) {
      if (g.type === 'specialty') tell(`${NAME} IS A ${SPEC_TITLE[g.kind]} NOW`, WEIGHT.specialty, m.name);
      else tell(`${NAME} HIT LEVEL ${g.level}`, WEIGHT.levelup, m.name);
    }
  }

  const prev = s.infra.wear;
  s.infra.wear = wearAfterGame(s.infra, sim.facilities.map(f => ({ type: f.def.type, served: f.served, bigSeen: f.bigSeen })));
  sim.facilities.forEach((f, i) => {
    if (prev[i] !== 'failing' && s.infra.wear[i] === 'failing' && f.def.type !== 'merch') {
      tell(`THE ${101 + f.def.sectionId} ${STAND_NOUN[f.def.type]} ${f.def.type === 'dogs' ? 'IS' : 'ARE'} FAILING`, WEIGHT.failing);
    }
  });

  const relocated = sim.phase === 'relocated';
  s.results.push({ stars: sim.stars, revenue: sim.revenue, wages, endMood: sim.mood, relocated });
  s.sittingOut = [];
  if (relocated || game >= SEASON.games - 1) s.over = true;
  else {
    s.mood = sim.mood < SEASON.recoverCap ? Math.min(SEASON.recoverCap, sim.mood + SEASON.recover) : sim.mood;
    s.game += 1;
  }
  return {
    game, stars: sim.stars, revenue: sim.revenue, wages, bank: s.money,
    stories: pickStories(s.stories.slice(before)), relocated, seasonOver: s.over,
  };
}

/** The n heaviest stories (ties: later seq first), newest first. */
export function pickStories(stories: Story[], n = 4): string[] {
  return [...stories].sort((a, b) => b.weight - a.weight || b.seq - a.seq).slice(0, n)
    .sort((a, b) => b.seq - a.seq).map(x => x.text);
}
