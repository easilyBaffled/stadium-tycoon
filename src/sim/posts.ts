// Staff posts: the fixed spots where staff stand (one per facility, four plazas, the staff room).
import { FACILITIES, STAFF_ROOM, dist } from './layout.ts';

export interface Post { id: string; x: number; z: number; kind: 'stand' | 'plaza' | 'room' }

const SIDE_LETTER = { west: 'W', east: 'E', north: 'N', south: 'S' } as const;

export const POSTS: Post[] = [
  ...FACILITIES.map((f): Post => ({ id: `${SIDE_LETTER[f.side]}${101 + f.sectionId}`, x: f.x, z: f.z, kind: 'stand' })),
  { id: 'NW', x: -50, z: -62, kind: 'plaza' },
  { id: 'NE', x: 50, z: -62, kind: 'plaza' },
  { id: 'SW', x: -50, z: 62, kind: 'plaza' },
  { id: 'SE', x: 50, z: 62, kind: 'plaza' },
  { id: 'STAFF', x: STAFF_ROOM.x, z: STAFF_ROOM.z, kind: 'room' },
];

export function postById(id: string): Post {
  const p = POSTS.find(q => q.id === id);
  if (!p) throw new Error(`unknown post ${id}`);
  return p;
}

export function nearestPost(x: number, z: number, skipRoom = false): Post {
  let best = POSTS[0], bd = Infinity;
  for (const p of POSTS) {
    if (skipRoom && p.kind === 'room') continue;
    const d = dist(x, z, p.x, p.z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

const SPOT_GAP = 2.2;

// Index 0 is the post itself; later indexes fan out in a ring, SPOT_GAP apart.
export function standingSpot(post: Post, index: number): { x: number; z: number } {
  if (index === 0) return { x: post.x, z: post.z };
  const a = (index - 1) * (Math.PI / 3);
  return { x: post.x + Math.cos(a) * SPOT_GAP, z: post.z + Math.sin(a) * SPOT_GAP };
}
