// Hand-built crews + stadium states to pick from before a game.
import type { Infra, Wear } from './infra.ts';
import { LEVEL_XP, SECOND_SPECIALTY, XP_KINDS, type StaffSeed } from './staff.ts';

export interface Preset { id: 'rookies' | 'deepBench' | 'shinyPipes'; title: string; blurb: string; crew: StaffSeed[]; infra: Infra }

const wear = (fill: Wear, over: Partial<Record<number, Wear>> = {}): Wear[] =>
  Array.from({ length: 12 }, (_, i) => over[i] ?? fill);
const systems = (n: 1 | 2 | 3): Infra['systems'] => ({ plumbing: n, grills: n, taps: n, netting: n });
// Seed xp comes from the growth constants, so each crew keeps its levels and specialties when they are retuned.
/** A Lv2 generalist: his xp spread over every kind, so none reaches a specialty. */
const lv2Generalist = (): StaffSeed['xp'] => Object.fromEntries(XP_KINDS.map(k => [k, Math.ceil(LEVEL_XP[1] / XP_KINDS.length)]));
const bevNetting = SECOND_SPECIALTY.xp - 2; // close to a second specialty, not there

export const PRESETS: Preset[] = [
  {
    id: 'rookies',
    title: 'SAL AND THE ROOKIES',
    blurb: 'One pro plumber, three greenhorns.',
    crew: [
      { name: 'Big Sal', xp: { plumbing: LEVEL_XP[2] }, quirks: ['hums'], postId: 'W103' },
      { name: 'Dee', postId: 'STAFF' },
      { name: 'Marco Two-Mops', quirks: ['speedDemon'], postId: 'E106' },
      { name: 'Lil Ricky', quirks: ['loudmouth'], postId: 'N109' },
    ],
    infra: { systems: systems(1), wear: wear('good', { 3: 'worn', 0: 'worn', 5: 'worn' }) },
  },
  {
    id: 'deepBench',
    title: 'DEEP BENCH, ROTTEN PIPES',
    blurb: 'Plenty of hands, crumbling stadium.',
    crew: [
      { name: 'Pickles', xp: lv2Generalist(), postId: 'W101' },
      { name: 'Doug', xp: lv2Generalist(), postId: 'E107' },
      { name: 'Mo', postId: 'W104' },
      { name: 'Gertie', postId: 'N110' },
      { name: 'Fitz', postId: 'S111' },
      { name: 'Noodle', postId: 'E105' },
    ],
    infra: { systems: systems(1), wear: wear('worn', { 1: 'failing', 3: 'failing', 4: 'failing', 5: 'failing', 8: 'failing', 11: 'failing' }) },
  },
  {
    id: 'shinyPipes',
    title: 'SHINY PIPES, THIN CREW',
    blurb: 'Gleaming stadium, two people to run it.',
    crew: [
      { name: 'Coach Bev', xp: { grills: LEVEL_XP[3] - bevNetting, netting: bevNetting }, quirks: ['superstitious'], postId: 'NE' },
      { name: 'Tiny', xp: lv2Generalist(), postId: 'SW' },
    ],
    infra: { systems: systems(3), wear: wear('good') },
  },
];

export function presetById(id: Preset['id']): Preset {
  const p = PRESETS.find(x => x.id === id);
  if (!p) throw new Error(`unknown preset ${id}`);
  return p;
}
