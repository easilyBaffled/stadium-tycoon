// Quirks: wacky traits staff earn from game-day events. Some are flavor, some change how good they are.
import type { Phase } from './sim.ts';
import type { Size, XpKind } from './kinds.ts';
import type { StaffMember } from './staff.ts';

export type QuirkId =
  | 'hums' | 'loudmouth' | 'superstitious' | 'halftimeHero' | 'waterproof' | 'fanFavorite'
  | 'marathoner' | 'speedDemon' | 'afraidOfBirds' | 'birdWhisperer' | 'gluedToGame';

export interface FixContext { phase: Phase; closeQ4: boolean }

export const MAX_QUIRKS = 2;

export const QUIRKS: Record<QuirkId, { name: string; story: string }> = {
  hums: { name: 'HUMS', story: 'Hums the same four bars all day. Nobody has identified the song.' },
  loudmouth: { name: 'LOUDMOUTH', story: 'Narrates every repair at stadium volume. Strangers have applauded.' },
  superstitious: { name: 'SUPERSTITIOUS', story: 'Will not fix anything without tapping the wrench twice first.' },
  halftimeHero: { name: 'HALFTIME HERO', story: 'Comes alive while the band marches. Fixes things faster at halftime.' },
  waterproof: { name: 'WATERPROOF', story: 'Has been soaked so often the pipes respect them now. Plumbing goes quicker.' },
  fanFavorite: { name: 'FAN FAVORITE', story: 'The crowd chants the name after a touchdown. Lifts the mood of the whole crew.' },
  marathoner: { name: 'MARATHONER', story: 'Covered more concourse than anyone this game. Runs faster for it.' },
  speedDemon: { name: 'SPEED DEMON', story: 'Runs like the building is on fire. Sometimes it is. Fast, but sloppy: repairs may need redoing.' },
  afraidOfBirds: { name: 'AFRAID OF BIRDS', story: 'One seagull raid too many. Freezes up before every netting job.' },
  birdWhisperer: { name: 'BIRD WHISPERER', story: 'Faced the gulls and came out the other side. Netting goes much quicker.' },
  gluedToGame: { name: 'GLUED TO THE GAME', story: 'Cannot look away from a close fourth quarter. Hesitates before every job.' },
};

export function quirkFixMult(q: QuirkId[], kind: XpKind, ctx: FixContext): number {
  let m = 1;
  if (q.includes('halftimeHero') && ctx.phase === 'half') m *= 0.7;
  if (q.includes('waterproof') && kind === 'plumbing') m *= 0.8;
  if (q.includes('birdWhisperer') && kind === 'netting') m *= 0.6;
  return m;
}

export function quirkRunMult(q: QuirkId[]): number {
  let m = 1;
  if (q.includes('marathoner')) m *= 1.15;
  if (q.includes('speedDemon')) m *= 1.25;
  return m;
}

/** Seconds of dithering before starting a fix. */
export function hesitation(q: QuirkId[], kind: XpKind, ctx: FixContext): number {
  let s = 0;
  if (q.includes('afraidOfBirds') && kind === 'netting') s += 2;
  if (q.includes('gluedToGame') && ctx.closeQ4) s += 1;
  return s;
}

export function refixChance(q: QuirkId[]): number { return q.includes('speedDemon') ? 0.2 : 0; }

export function moodBonus(q: QuirkId[]): number { return q.includes('fanFavorite') ? 1 : 0; }

/** Adds a quirk. False if the member is full (max 2) or already holds it. */
export function addQuirk(m: StaffMember, q: QuirkId): boolean {
  if (m.quirks.length >= MAX_QUIRKS || m.quirks.includes(q)) return false;
  m.quirks.push(q);
  return true;
}

// Earn rules: each returns the quirk earned (already applied to the member), or null.
// earnOnFix and earnOnArrive own the career.* counters; the sim owns game.* (these only read it).

export function earnOnFix(m: StaffMember, e: { kind: XpKind; size: Size; secondsSinceHomeTD: number }): QuirkId | null {
  let bigPlumbingNow = false;
  if (e.kind === 'plumbing' && e.size === 'big') {
    m.career.bigPlumbing++;
    bigPlumbingNow = m.career.bigPlumbing === 3;
  }
  if (e.kind === 'netting' && m.quirks.includes('afraidOfBirds')) {
    m.career.gullFixesSinceFear++;
    if (m.career.gullFixesSinceFear >= 2) {
      const i = m.quirks.indexOf('afraidOfBirds');
      if (m.quirks.includes('birdWhisperer')) m.quirks.splice(i, 1);
      else m.quirks[i] = 'birdWhisperer';
      return 'birdWhisperer';
    }
  }
  if (bigPlumbingNow && addQuirk(m, 'waterproof')) return 'waterproof';
  if (e.secondsSinceHomeTD <= 4 && addQuirk(m, 'fanFavorite')) return 'fanFavorite';
  return null;
}

export function earnOnArrive(m: StaffMember, e: { kind: XpKind; size: Size; age: number }): QuirkId | null {
  if (e.kind === 'netting' && e.size === 'big' && e.age >= 15 && addQuirk(m, 'afraidOfBirds')) {
    m.career.gullFixesSinceFear = 0;
    return 'afraidOfBirds';
  }
  return null;
}

export function earnAtPhaseEnd(m: StaffMember, ended: Phase, ctx: { closeQ4: boolean; roll: number }): QuirkId | null {
  if (ended === 'half' && m.game.halfFixes >= 3 && addQuirk(m, 'halftimeHero')) return 'halftimeHero';
  if (ended === 'q4' && ctx.closeQ4 && m.game.closeQ4Posted >= 10 && ctx.roll < 0.3 && addQuirk(m, 'gluedToGame')) return 'gluedToGame';
  return null;
}

/** Id of the crew member who ran farthest this game (at least 400); ties go to the lowest id. */
export function marathonerOf(crew: StaffMember[]): number | null {
  let best: StaffMember | null = null;
  for (const m of crew) {
    if (m.game.distance < 400) continue;
    if (!best || m.game.distance > best.game.distance || (m.game.distance === best.game.distance && m.id < best.id)) best = m;
  }
  return best ? best.id : null;
}

/** Story headline for an earned quirk; `{N}` is the staffer's upper-cased name. */
export const QUIRK_HEADLINE: Partial<Record<QuirkId, string>> = {
  halftimeHero: '{N} OWNED HALFTIME',
  waterproof: '{N} GOT SOAKED ONE TOO MANY TIMES',
  fanFavorite: "THE CROWD CHANTED {N}'S NAME",
  marathoner: '{N} RAN THE MOST CONCOURSE',
  afraidOfBirds: '{N} GOT DIVE-BOMBED',
  birdWhisperer: '{N} MADE PEACE WITH THE GULLS',
  gluedToGame: '{N} WATCHED THE GAME INSTEAD',
};
