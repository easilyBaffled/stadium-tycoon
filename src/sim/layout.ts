// Stadium layout shared by sim and renderer. World units; x = sideline to sideline,
// z = along the field (north is -z, the top of the screen), y = up.

export type FacilityType = 'bath' | 'dogs' | 'beer' | 'merch';
export type Side = 'west' | 'east' | 'north' | 'south';

export const FIELD = { halfW: 26.65, halfL: 60, goal: 50 };

export const SIDE_STAND = { inner: 33, depth: 22, halfLen: 56, rows: 7 };
export const END_STAND = { inner: 67, depth: 17, halfLen: 30, rows: 6 };
export const ROW = { baseH: 1.2, stepH: 1.45, slab: 0.5, seatGap: 2.0 };
export const AISLE = 0.8;

export interface SectionDef {
  id: number;
  label: string; // "SEC 104"
  side: Side;
  team: 'home' | 'away';
  // span along the stand's long axis
  a0: number;
  a1: number;
  rows: number;
  rowDepth: number;
  seatsPerRow: number;
  cx: number;
  cz: number;
}

export interface FacilityDef {
  id: number;
  type: FacilityType;
  sectionId: number;
  x: number;
  z: number;
  side: Side;
}

export const STAFF_ROOM = { x: 0, z: 94 };
export const CANNON = { x: -29.6, z: 8 };

function buildSections(): SectionDef[] {
  const out: SectionDef[] = [];
  let id = 0;
  const sideLen = (SIDE_STAND.halfLen * 2) / 4;
  for (const side of ['west', 'east'] as Side[]) {
    for (let i = 0; i < 4; i++) {
      const a0 = -SIDE_STAND.halfLen + i * sideLen + AISLE / 2;
      const a1 = a0 + sideLen - AISLE;
      const sx = side === 'west' ? -1 : 1;
      const rowDepth = SIDE_STAND.depth / SIDE_STAND.rows;
      out.push({
        id, label: '', side, team: 'home', a0, a1, rows: SIDE_STAND.rows, rowDepth,
        seatsPerRow: Math.floor((a1 - a0) / ROW.seatGap),
        cx: sx * (SIDE_STAND.inner + SIDE_STAND.depth / 2), cz: (a0 + a1) / 2,
      });
      id++;
    }
  }
  const endLen = (END_STAND.halfLen * 2) / 2;
  for (const side of ['north', 'south'] as Side[]) {
    for (let i = 0; i < 2; i++) {
      const a0 = -END_STAND.halfLen + i * endLen + AISLE / 2;
      const a1 = a0 + endLen - AISLE;
      const sz = side === 'north' ? -1 : 1;
      const rowDepth = END_STAND.depth / END_STAND.rows;
      out.push({
        id, label: '', side, team: 'home', a0, a1, rows: END_STAND.rows, rowDepth,
        seatsPerRow: Math.floor((a1 - a0) / ROW.seatGap),
        cx: (a0 + a1) / 2, cz: sz * (END_STAND.inner + END_STAND.depth / 2),
      });
      id++;
    }
  }
  // Away fans get the north-east end section.
  out[9].team = 'away';
  out.forEach((s, i) => (s.label = `SEC ${101 + i}`));
  return out;
}

export const SECTIONS = buildSections();

// One facility slot per section, tucked under the back half of the stand.
const FAC_TYPES: FacilityType[] = [
  'dogs', 'bath', 'beer', 'bath', // west, north -> south
  'beer', 'bath', 'dogs', 'merch', // east
  'bath', 'beer', // north
  'merch', 'dogs', // south
];

export const FACILITIES: FacilityDef[] = SECTIONS.map((s, i) => {
  let x = 0, z = 0;
  if (s.side === 'west' || s.side === 'east') {
    const sx = s.side === 'west' ? -1 : 1;
    x = sx * (SIDE_STAND.inner + SIDE_STAND.depth * 0.7);
    z = s.cz;
  } else {
    const sz = s.side === 'north' ? -1 : 1;
    x = s.cx;
    z = sz * (END_STAND.inner + END_STAND.depth * 0.68);
  }
  return { id: i, type: FAC_TYPES[i], sectionId: s.id, x, z, side: s.side };
});

export const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

// Field yard line (0 = home goal line at the south, 100 = north goal line) to world z.
export const yardToZ = (y: number) => FIELD.goal - y;
