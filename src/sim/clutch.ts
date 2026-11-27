// The clutch level-up: the one way a staffer grows during a game. Rare by construction: the crowd has to be
// close to walking out, he has to be on big trouble, and he has to have banked his next level already.
import type { Size } from './kinds.ts';
import { levelReady, type StaffMember } from './staff.ts';

/** mood: the danger line; floor: where the odds top out; low/high: odds just under the line / at the floor;
 *  at: fix progress where it fires. */
export const CLUTCH = { mood: 25, floor: 5, low: 0.15, high: 0.5, at: 0.5 } as const;

export function clutchOdds(mood: number): number {
  if (mood >= CLUTCH.mood) return 0;
  const t = (CLUTCH.mood - mood) / (CLUTCH.mood - CLUTCH.floor);
  return Math.min(CLUTCH.high, CLUTCH.low + (CLUTCH.high - CLUTCH.low) * t);
}

export function canClutch(m: StaffMember, size: Size, mood: number): boolean {
  return size === 'big' && mood < CLUTCH.mood && levelReady(m);
}
