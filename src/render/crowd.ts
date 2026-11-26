import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../config.ts';
import { toon, box } from './toon.ts';
import type { Seat, Kiosk } from './stadium.ts';
import type { Sim } from '../sim/sim.ts';
import { SECTIONS } from '../sim/layout.ts';

const MAX_Q = 9;

// Fans are copies of one tiny faceted body. From the camera a section reads as a patch of
// team color; empty seats show the cream seat color underneath.
export class Crowd {
  bodies: THREE.InstancedMesh;
  heads: THREE.InstancedMesh;
  queue: THREE.InstancedMesh;
  mat: THREE.MeshToonMaterial;
  qmat: THREE.MeshToonMaterial;
  private seats: Seat[];
  private rank: Float32Array;
  private phase: Float32Array;
  jump = new Float32Array(SECTIONS.length);
  deflate = new Float32Array(SECTIONS.length);
  private m = new THREE.Matrix4();
  private kiosks: Kiosk[];

  constructor(seats: Seat[], kiosks: Kiosk[], root: THREE.Object3D) {
    this.seats = seats;
    this.kiosks = kiosks;
    const n = seats.length;
    this.mat = toon(0xffffff);
    const bodyG = new THREE.BoxGeometry(1.45, 1.15, 1.15).toNonIndexed();
    bodyG.translate(0, 0.57, 0);
    const headG = new THREE.BoxGeometry(0.78, 0.72, 0.72).toNonIndexed();
    headG.translate(0, 1.5, 0);
    this.bodies = new THREE.InstancedMesh(bodyG, this.mat, n);
    this.heads = new THREE.InstancedMesh(headG, this.mat, n);
    this.rank = new Float32Array(n);
    this.phase = new Float32Array(n);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const s = seats[i];
      const away = SECTIONS[s.sectionId].team === 'away';
      this.rank[i] = Math.random();
      this.phase[i] = Math.random() * Math.PI * 2;
      const r = Math.random();
      c.setHex(away ? (r < 0.8 ? C.away : C.cream) : r < 0.72 ? C.home : r < 0.9 ? C.cream : C.gold);
      this.bodies.setColorAt(i, c);
      c.setHex(Math.random() < 0.6 ? C.skinA : C.skinB);
      this.heads.setColorAt(i, c);
    }
    this.bodies.frustumCulled = this.heads.frustumCulled = false;
    root.add(this.bodies, this.heads);

    // queue figures in the concourse (one figure per waiting party)
    this.qmat = toon(0xffffff, { vertexColors: true });
    const qg = mergeGeometries([box(1.0, 1.15, 0.8, 0, 0.58, 0, C.home), box(0.68, 0.66, 0.66, 0, 1.5, 0, C.skinA)]);
    this.queue = new THREE.InstancedMesh(qg, this.qmat, kiosks.length * MAX_Q);
    this.queue.frustumCulled = false;
    root.add(this.queue);
  }

  setOpacity(o: number) {
    const t = o < 0.999;
    if (this.mat.transparent !== t) {
      this.mat.transparent = t;
      this.mat.depthWrite = !t;
      this.mat.needsUpdate = true;
    }
    this.mat.opacity = o;
  }

  erupt(team: 'home' | 'away') {
    SECTIONS.forEach((s, i) => {
      if (s.team === team) this.jump[i] = 1.6;
      else this.deflate[i] = 1.4;
    });
  }

  update(sim: Sim, t: number, dt: number) {
    const present = SECTIONS.map((s) => {
      const sec = sim.sections[s.id];
      return sim.phase === 'title' ? 0.9 : sim.presentFans(sec) / sec.cap;
    });
    for (let i = 0; i < SECTIONS.length; i++) {
      this.jump[i] = Math.max(0, this.jump[i] - dt);
      this.deflate[i] = Math.max(0, this.deflate[i] - dt);
    }
    const ex = sim.excitement;
    const standing = sim.closeQ4 ? 1 : 0;
    const e = this.m.elements;
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i];
      const sec = s.sectionId;
      const vis = this.rank[i] < present[sec];
      if (!vis) {
        this.m.makeScale(0, 0, 0);
        this.bodies.setMatrixAt(i, this.m);
        this.heads.setMatrixAt(i, this.m);
        continue;
      }
      let y = s.y;
      let sy = 1, sx = 1;
      const ph = this.phase[i];
      if (this.jump[sec] > 0) {
        const k = Math.abs(Math.sin(t * 11 + ph));
        y += k * 1.6 * Math.min(1, this.jump[sec]);
        sy = 0.75 + k * 0.6;
        sx = 1.15 - k * 0.2;
      } else if (this.deflate[sec] > 0) {
        sy = 0.7;
        sx = 1.15;
      } else {
        const bob = Math.max(0, Math.sin(t * 7 + ph * 3)) * ex * 0.35;
        y += bob + standing * 0.25;
        sy = 1 + standing * 0.15;
      }
      this.m.makeScale(sx, sy, sx);
      e[12] = s.x;
      e[13] = y;
      e[14] = s.z;
      this.bodies.setMatrixAt(i, this.m);
      this.heads.setMatrixAt(i, this.m);
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;

    // queues
    let qi = 0;
    for (const k of this.kiosks) {
      const len = Math.min(MAX_Q, sim.queueLen(k.id));
      for (let j = 0; j < MAX_Q; j++, qi++) {
        if (j >= len) {
          this.m.makeScale(0, 0, 0);
        } else {
          const wob = Math.sin(t * 6 + j * 1.7) * 0.12;
          this.m.makeScale(1, 1 + wob, 1);
          const along = 1.8 + j * 1.45;
          const zig = j % 2 ? 0.45 : -0.45;
          e[12] = k.front.x + k.uDir.x * along + k.vDir.x * zig;
          e[13] = 0.12;
          e[14] = k.front.z + k.uDir.z * along + k.vDir.z * zig;
        }
        this.queue.setMatrixAt(qi, this.m);
      }
    }
    this.queue.instanceMatrix.needsUpdate = true;
  }
}
