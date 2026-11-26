import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../config.ts';
import { toon, box, shape, addOutline } from './toon.ts';
import type { Sim } from '../sim/sim.ts';
import type { XpKind } from '../sim/kinds.ts';
import { primarySpecialty } from '../sim/staff.ts';

// A staffer's look follows their first specialty; no specialty yet = generic coveralls. (Task 9 replaces this with LOOK.)
export type Spec = XpKind | 'generic';

export const SPEC_COLOR: Record<Spec, number> = {
  plumbing: C.water,
  grills: C.cream,
  taps: C.gold,
  netting: C.asphalt,
  cannon: C.home,
  service: C.good,
  generic: C.concrete,
};

function figure(spec: Spec) {
  const parts: THREE.BufferGeometry[] = [];
  const body = SPEC_COLOR[spec];
  parts.push(box(0.55, 1.2, 0.6, -0.35, 0.6, 0, C.asphalt));
  parts.push(box(0.55, 1.2, 0.6, 0.35, 0.6, 0, C.asphalt));
  parts.push(box(1.5, 1.6, 0.95, 0, 2.0, 0, body));
  parts.push(box(0.4, 1.3, 0.4, -0.98, 2.1, 0, body));
  parts.push(box(0.4, 1.3, 0.4, 0.98, 2.1, 0, body));
  parts.push(shape(new THREE.IcosahedronGeometry(0.62, 0), C.skinA, 0, 3.3, 0));
  if (spec === 'plumbing') {
    parts.push(box(1.25, 0.4, 1.25, 0, 3.85, 0, C.home));
    parts.push(box(1.0, 0.15, 0.7, 0, 3.7, 0.75, C.home));
  } else if (spec === 'grills') {
    parts.push(shape(new THREE.CylinderGeometry(0.75, 0.6, 1.4, 6), C.cream, 0, 4.3, 0));
  } else if (spec === 'netting') {
    parts.push(box(1.25, 0.35, 1.25, 0, 3.85, 0, C.ink));
    parts.push(box(0.4, 0.4, 0.1, 0.35, 2.3, 0.5, C.gold));
  } else if (spec === 'service') {
    parts.push(box(1.2, 0.35, 1.2, 0, 3.85, 0, C.good));
    parts.push(box(0.9, 0.12, 0.9, 0, 3.7, 0.7, C.good));
  }
  return mergeGeometries(parts);
}

export class StaffViz {
  figs: THREE.Group[] = [];
  private trails: THREE.Mesh[][] = [];
  private landT: number[] = [];

  constructor(sim: Sim, root: THREE.Object3D) {
    const trailMat = new THREE.MeshBasicMaterial({ color: C.cream, transparent: true, opacity: 0.85 });
    for (const s of sim.staff) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(figure(primarySpecialty(s)), toon(0xffffff, { vertexColors: true }));
      m.castShadow = true;
      addOutline(m, 2);
      g.add(m);
      g.scale.setScalar(1.7);
      root.add(g);
      this.figs.push(g);
      const tr: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 4.5), trailMat);
        l.visible = false;
        root.add(l);
        tr.push(l);
      }
      this.trails.push(tr);
      this.landT.push(0);
    }
  }

  landed(id: number) {
    this.landT[id] = 0.35;
  }

  update(sim: Sim, t: number, dt: number) {
    sim.staff.forEach((s, i) => {
      const g = this.figs[i];
      const moving = (s.state === 'run' && s.hesitate <= 0) || s.state === 'move';
      g.position.set(s.x, 0, s.z);
      const dx = s.tx - s.x, dz = s.tz - s.z;
      if (moving && Math.hypot(dx, dz) > 0.1) g.rotation.y = Math.atan2(dx, dz);
      this.landT[i] = Math.max(0, this.landT[i] - dt);
      let sy = 1, sx = 1, y = 0;
      if (moving) {
        const k = Math.abs(Math.sin(t * 16 + i));
        y = k * 0.9;
        sy = 0.9 + k * 0.2;
        sx = 1.05 - k * 0.1;
      } else if (s.state === 'work') {
        const k = Math.abs(Math.sin(t * 12 + i));
        y = k * 0.5;
        sy = 0.85 + k * 0.25;
        g.rotation.y += dt * 6; // frantic fixing
      }
      if (this.landT[i] > 0) {
        const k = this.landT[i] / 0.35;
        sy = 1 - 0.45 * k;
        sx = 1 + 0.35 * k;
        y = 0;
      }
      g.position.y = y;
      g.scale.set(1.7 * sx, 1.7 * sy, 1.7 * sx);
      // speed lines behind runners
      const tr = this.trails[i];
      const len = Math.hypot(dx, dz) || 1;
      tr.forEach((l, j) => {
        l.visible = moving && g.visible;
        if (!l.visible) return;
        const back = 5 + j * 1.2;
        const side = (j - 1) * 1.2;
        const ux = dx / len, uz = dz / len;
        l.position.set(s.x - ux * back + -uz * side, 2.4 + j * 0.9, s.z - uz * back + ux * side);
        l.rotation.y = Math.atan2(dx, dz);
        l.scale.z = 0.6 + Math.abs(Math.sin(t * 20 + j)) * 0.6;
      });
    });
  }
}
