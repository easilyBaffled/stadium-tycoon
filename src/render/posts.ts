import * as THREE from 'three';
import { C } from '../config.ts';
import { POSTS } from '../sim/posts.ts';

// Post markers: a flat cream ring with an ink edge on the concourse floor at each of the 17 posts.
// Shown in the cutaway (while dragging, and on the posting screen).
const R_IN = 4.2;
const R_OUT = 5.2;
const EDGE = 0.45;
const SEGS = 12; // low-poly ring
const Y = 0.2;

export interface PostScreen {
  id: string;
  x: number;
  y: number;
}

export class PostMarkers {
  group = new THREE.Group();
  private out: PostScreen[];
  private v = new THREE.Vector3();

  constructor(root: THREE.Object3D) {
    const ring = new THREE.RingGeometry(R_IN, R_OUT, SEGS).rotateX(-Math.PI / 2);
    const edge = new THREE.RingGeometry(R_IN - EDGE, R_OUT + EDGE, SEGS).rotateX(-Math.PI / 2);
    const cream = new THREE.MeshBasicMaterial({ color: C.cream });
    const ink = new THREE.MeshBasicMaterial({ color: C.ink });
    for (const p of POSTS) {
      const e = new THREE.Mesh(edge, ink);
      e.position.set(p.x, Y, p.z);
      const r = new THREE.Mesh(ring, cream);
      r.position.set(p.x, Y + 0.06, p.z);
      e.name = r.name = 'post:' + p.id;
      this.group.add(e, r);
    }
    this.group.visible = false;
    root.add(this.group);
    this.out = POSTS.map((p) => ({ id: p.id, x: 0, y: 0 }));
  }

  setVisible(v: boolean) {
    this.group.visible = v;
  }

  /** Screen position (CSS px) of each post's ring center. The returned array is reused between calls. */
  screenPositions(camera: THREE.Camera, w: number, h: number): PostScreen[] {
    for (let i = 0; i < POSTS.length; i++) {
      const p = POSTS[i];
      this.v.set(p.x, Y, p.z).project(camera);
      this.out[i].x = (this.v.x * 0.5 + 0.5) * w;
      this.out[i].y = (-this.v.y * 0.5 + 0.5) * h;
    }
    return this.out;
  }
}
