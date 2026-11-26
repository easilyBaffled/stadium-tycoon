// Quirks: stub until the quirks task fills in the multipliers.
import type { Phase } from './sim.ts';
import type { XpKind } from './kinds.ts';

export type QuirkId =
  | 'hums' | 'loudmouth' | 'superstitious' | 'halftimeHero' | 'waterproof' | 'fanFavorite'
  | 'marathoner' | 'speedDemon' | 'afraidOfBirds' | 'birdWhisperer' | 'gluedToGame';

export interface FixContext { phase: Phase; closeQ4: boolean }

export function quirkFixMult(_q: QuirkId[], _kind: XpKind, _ctx: FixContext): number { return 1; }
export function quirkRunMult(_q: QuirkId[]): number { return 1; }
