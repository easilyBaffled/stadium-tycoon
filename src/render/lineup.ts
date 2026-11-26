// Where the k-th staffer at one spot stands, as a world x/z offset from the post or stand centre. Render only, pure.
// The camera looks north at a 55 degree pitch: world x runs left-right on screen 1:1, world z runs up-down squashed
// to Z_ON_SCREEN. So a line along x reads as separate people; a line along z stacks them into one clump.

export const FIG_W = 4; // a figure's arm span in world units (about level 3); on screen left-right 1:1
export const FIG_H = 4.5; // a figure's height on screen, in world units
export const Z_ON_SCREEN = Math.sin((55 * Math.PI) / 180);

const COL_GAP = 4.2; // side by side on screen: a little over a figure apart (every line)
const ROW_GAP = 5.6; // a row in front of / behind the first: clear on screen once squashed
const BEHIND_COUNTER = 3.2; // posted at a side stand: outward of the counter, where it can't hide them
const COUNTER_END = 5; // posted at an end stand: at the counter end away from the queue
const WORK_OFFSET = 2.5; // working a stand: this far toward the field, clear of whoever is posted there
const ROOM_SIDE = { x: 10, z: -1 }; // east of the staff-room building, from the room post

export interface Lineup {
  ax: number; // the first spot, from the centre
  az: number;
  sx: number; // step to the next spot in a row
  sz: number;
  oneSided: boolean; // a row grows one way from the first spot, else it alternates either side
  perRow: number; // spots in a row before the next row starts (Infinity: one row)
  rx: number; // step between rows, alternating either side of the first row
  rz: number;
}

type Dir = { x: number; z: number };

// 0, 1, -1, 2, -2, ...
const alternate = (n: number) => (n % 2 ? 1 : -1) * Math.ceil(n / 2) || 0;

export function lineupSpot(l: Lineup, k: number): { x: number; z: number } {
  const col = l.perRow === Infinity ? k : k % l.perRow;
  const row = l.perRow === Infinity ? 0 : Math.floor(k / l.perRow);
  const c = l.oneSided ? col : alternate(col);
  const r = alternate(row);
  return { x: l.ax + l.sx * c + l.rx * r, z: l.az + l.sz * c + l.rz * r };
}

const line = (ax: number, az: number, sx: number, sz: number, oneSided = true): Lineup =>
  ({ ax, az, sx, sz, oneSided, perRow: Infinity, rx: 0, rz: 0 });

/** Posted at a west/east stand (v = outward, u = along the counter): two across, outward of the counter. */
export const sideStandPost = (v: Dir, u: Dir): Lineup => ({
  ax: v.x * BEHIND_COUNTER, az: v.z * BEHIND_COUNTER, sx: v.x * COL_GAP, sz: v.z * COL_GAP,
  oneSided: true, perRow: 2, rx: u.x * ROW_GAP, rz: u.z * ROW_GAP,
});

/** Posted at a north/south stand: a line from the counter end, away from the queue (already left-right on screen). */
export const endStandPost = (u: Dir): Lineup => line(-u.x * COUNTER_END, -u.z * COUNTER_END, -u.x * COL_GAP, -u.z * COL_GAP);

/** Posted in the staff room: a line beside the building. */
export const roomPost = (): Lineup => line(ROOM_SIDE.x, ROOM_SIDE.z, COL_GAP, 0);

/**
 * Working a stand (a fix or a line shift): on the field side of the counter. A second worker stands a figure further
 * along the screen's left-right: toward the field at a side stand, along the counter at an end stand.
 */
export function standWork(v: Dir, u: Dir, side: boolean): Lineup {
  const ax = -v.x * WORK_OFFSET, az = -v.z * WORK_OFFSET;
  return side
    ? { ax, az, sx: -v.x * COL_GAP, sz: -v.z * COL_GAP, oneSided: true, perRow: 2, rx: u.x * ROW_GAP, rz: u.z * ROW_GAP }
    : line(ax, az, u.x * COL_GAP, u.z * COL_GAP, false);
}
