// Trouble kinds, XP kinds and display titles shared by sim and UI.
import type { FacilityType } from './layout.ts';

export type Kind = 'plumbing' | 'grills' | 'taps' | 'netting' | 'cannon';
export type XpKind = Kind | 'service';
export type Size = 'small' | 'big';
export type System = 'plumbing' | 'grills' | 'taps' | 'netting';
export type ProblemKind = 'geyser' | 'fire' | 'gulls' | 'foam' | 'cannon' | 'line';

export const KIND_OF: Record<ProblemKind, XpKind> = {
  geyser: 'plumbing', fire: 'grills', foam: 'taps', gulls: 'netting', cannon: 'cannon', line: 'service',
};

export const FACILITY_KINDS: Record<FacilityType, ProblemKind[]> = {
  bath: ['geyser'], dogs: ['fire', 'gulls'], beer: ['foam', 'gulls'], merch: [],
};

export const TITLE: Record<ProblemKind, { small: string; big: string }> = {
  geyser: { small: 'LEAK', big: 'BATHROOM GEYSER' },
  fire: { small: 'FLARE-UP', big: 'GRILL FIRE' },
  foam: { small: 'DRIPPY TAP', big: 'TAP BLOWOUT' },
  gulls: { small: 'A COUPLE OF GULLS', big: 'SEAGULL RAID' },
  cannon: { small: 'CANNON SPUTTER', big: 'HOT DOG CANNON JAMMED' },
  line: { small: 'LINE OUT THE DOOR', big: 'LINE OUT THE DOOR' },
};

export const SPEC_TITLE: Record<XpKind, string> = {
  plumbing: 'PLUMBER', grills: 'GRILL BOSS', taps: 'TAP WIZARD', netting: 'BIRD COP', cannon: 'CANNONEER', service: 'REGISTER ACE',
};
