// Where a dragged staff token lands. Pure (no DOM) so the rules can be tested headless.
// Everything is judged at the ghost, which floats GHOST_DY px above the finger so the finger never hides it.

export type DropTarget = { kind: 'cancel' } | { kind: 'problem'; id: number } | { kind: 'post'; id: string };

export const CANCEL: DropTarget = { kind: 'cancel' };
export const GHOST_DY = 70;
export const TAG_R = 92; // a trouble tag catches the ghost within this many px
export const TAG_LIFT = 30; // a tag's body sits this far above its anchor point
export const POST_R = 56; // a post marker catches the ghost within this many px
// A release counts as a drop only once the finger has been lifted this far above the bench's top edge. A lifted
// token's ghost starts on the STAFF ring and within reach of south-stand trouble, so a tap or a sloppy flick that never
// leaves the bench must never drop. Deliberate drops near the bench still work: lift off, then come back down.
export const ARM_CLEAR = 24;
export const LOST_PX = 24; // after the target vanishes, the finger must move this far before targeting resumes

interface Rect { x: number; y: number; w: number; h: number }

export interface DropScene {
  bench: Rect; // the bench panel, its STAFF tab included
  tags: readonly { id: number; x: number; y: number; assigned: boolean }[];
  posts: readonly { id: string; x: number; y: number }[];
}

export interface DragState {
  staffId: number;
  pointerId: number; // the finger that lifted the token: only it moves or ends the drag
  x: number; // finger
  y: number;
  armed: boolean; // the finger has been lifted clear of the bench
  target: DropTarget;
  lost: { x: number; y: number } | null; // set when the target vanished or got taken
}

const inRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** What a release with the finger at (x, y) would do. Order: bench, nearest open tag, nearest post, nothing. */
export function dropTarget(x: number, y: number, s: DropScene): DropTarget {
  const gx = x, gy = y - GHOST_DY;
  if (inRect(s.bench, gx, gy)) return CANCEL;
  let tag: number | null = null;
  let bd = TAG_R;
  for (const t of s.tags) {
    if (t.assigned) continue;
    const d = Math.hypot(t.x - gx, t.y - TAG_LIFT - gy);
    if (d < bd) { bd = d; tag = t.id; }
  }
  if (tag != null) return { kind: 'problem', id: tag };
  let post: string | null = null;
  bd = POST_R;
  for (const p of s.posts) {
    const d = Math.hypot(p.x - gx, p.y - gy);
    if (d < bd) { bd = d; post = p.id; }
  }
  return post != null ? { kind: 'post', id: post } : CANCEL;
}

export function startDrag(staffId: number, x: number, y: number, pointerId: number): DragState {
  return { staffId, pointerId, x, y, armed: false, target: CANCEL, lost: null };
}

/** True when this pointer is the one dragging. A second finger on the screen never moves or ends someone's drag. */
export function ownsPointer(d: DragState | null, pointerId: number): d is DragState {
  return !!d && d.pointerId === pointerId;
}

/**
 * Refresh the drag's target after the finger moved or the world changed.
 * A problem target that vanished or got taken turns into a cancel and stays one until the finger moves LOST_PX,
 * so a release on its old spot never falls through to a post the player wasn't aiming at.
 */
export function retarget(d: DragState, s: DropScene, open: (problemId: number) => boolean): void {
  if (!d.armed && d.y <= s.bench.y - ARM_CLEAR) d.armed = true;
  if (d.target.kind === 'problem' && !open(d.target.id)) d.lost = { x: d.x, y: d.y };
  if (d.lost && Math.hypot(d.x - d.lost.x, d.y - d.lost.y) >= LOST_PX) d.lost = null;
  d.target = d.armed && !d.lost ? dropTarget(d.x, d.y, s) : CANCEL;
}
