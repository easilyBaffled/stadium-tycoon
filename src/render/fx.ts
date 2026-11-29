import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../config.ts';
import { toon, box, shape, facet, addOutline } from './toon.ts';
import type { Sim, Problem } from '../sim/sim.ts';
import type { StadiumBuild } from './stadium.ts';
import { KIOSK_SCALE } from './stadium.ts';

// Small trouble draws its spectacle smaller: these are the small-size multipliers (big = 1).
const SMALL = { column: 0.4, rate: 0.35, gulls: 2, flames: 0.5, beacon: 0.7 } as const;
const BIG_GULLS = 5;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

class Pool {
  mesh: THREE.InstancedMesh;
  n: number;
  p: Float32Array;
  v: Float32Array;
  life: Float32Array;
  max: Float32Array;
  size: Float32Array;
  spin: Float32Array;
  grav: number;
  drag: number;
  grow: number;
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private eu = new THREE.Euler();
  private c = new THREE.Color();
  private tp = new THREE.Vector3();
  private ts = new THREE.Vector3();

  constructor(geo: THREE.BufferGeometry, n: number, root: THREE.Object3D, grav: number, drag: number, grow: number) {
    this.n = n;
    this.mesh = new THREE.InstancedMesh(geo, toon(0xffffff), n);
    this.mesh.frustumCulled = false;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.size = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.grav = grav;
    this.drag = drag;
    this.grow = grow;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, this.c.setHex(0xffffff));
    }
    root.add(this.mesh);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: number, size = 1) {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    const j = i * 3;
    this.p[j] = x;
    this.p[j + 1] = y;
    this.p[j + 2] = z;
    this.v[j] = vx;
    this.v[j + 1] = vy;
    this.v[j + 2] = vz;
    this.life[i] = life;
    this.max[i] = life;
    this.size[i] = size;
    this.spin[i] = Math.random() * 10;
    this.mesh.setColorAt(i, this.c.setHex(color));
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** Every particle gone at once. */
  clear() {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < this.n; i++) {
      this.life[i] = 0;
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  alive() {
    let n = 0;
    for (let i = 0; i < this.n; i++) if (this.life[i] > 0) n++;
    return n;
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this.m);
        continue;
      }
      this.v[j + 1] += this.grav * dt;
      const d = Math.max(0, 1 - this.drag * dt);
      this.v[j] *= d;
      this.v[j + 1] *= d;
      this.v[j + 2] *= d;
      this.p[j] += this.v[j] * dt;
      this.p[j + 1] += this.v[j + 1] * dt;
      this.p[j + 2] += this.v[j + 2] * dt;
      if (this.grav < 0 && this.p[j + 1] < 0.2) {
        this.p[j + 1] = 0.2;
        this.v[j + 1] *= -0.35;
      }
      const k = this.life[i] / this.max[i];
      const s = this.size[i] * (this.grow ? 1 + (1 - k) * this.grow : Math.min(1, k * 3));
      this.spin[i] += dt * 8;
      this.q.setFromEuler(this.eu.set(this.spin[i], this.spin[i] * 0.7, 0));
      this.m.compose(this.tp.set(this.p[j], this.p[j + 1], this.p[j + 2]), this.q, this.ts.set(s, s, s));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

interface Gull {
  g: THREE.Group;
  wl: THREE.Mesh;
  wr: THREE.Mesh;
}

export class Fx {
  shards: Pool;
  puffs: Pool;
  flames: Pool;
  notes: Pool;
  private beacons: THREE.Group[] = [];
  private columns: THREE.Mesh[] = [];
  private gulls: Gull[] = [];
  private dogs: { mesh: THREE.Mesh; t: number; from: THREE.Vector3; to: THREE.Vector3; active: boolean }[] = [];
  private acc = new Map<number, number>();
  private bigK = new Map<number, number>(); // per problem: 0 = drawn small, 1 = drawn big (eases on escalation)
  private active = new Set<number>();
  private wearT: Float32Array;
  private tmp = new THREE.Vector3();
  private cannonT = 0;
  private st: StadiumBuild;
  private colWater: THREE.MeshToonMaterial;
  private colFoam: THREE.MeshToonMaterial;

  constructor(root: THREE.Object3D, st: StadiumBuild) {
    this.st = st;
    this.shards = new Pool(facet(new THREE.TetrahedronGeometry(0.9)), 420, root, -46, 0.4, 0);
    this.puffs = new Pool(facet(new THREE.IcosahedronGeometry(1.3, 0)), 140, root, 4, 0.9, 1.6);
    this.flames = new Pool(facet(new THREE.ConeGeometry(0.9, 2.4, 5)), 90, root, 14, 1.5, -0.6);
    // music-note shards (Hums): a squashed faceted head on a stem, floating up
    const noteHead = shape(new THREE.IcosahedronGeometry(0.42, 0), C.gold);
    noteHead.scale(1.25, 0.9, 0.7);
    this.notes = new Pool(mergeGeometries([noteHead, box(0.13, 1.1, 0.13, 0.42, 0.55, 0, C.gold), box(0.45, 0.14, 0.13, 0.62, 1.05, 0, C.gold)]), 48, root, 3, 1.4, 0);
    this.wearT = new Float32Array(st.kiosks.length).map(() => Math.random() * 1.5);

    const bGeo = mergeGeometries([
      shape(new THREE.OctahedronGeometry(1.8, 0), C.trouble, 0, 0, 0),
    ]);
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(bGeo, toon(0xffffff, { vertexColors: true }));
      addOutline(m, 2.5);
      m.scale.set(1, 1.4, 1);
      g.add(m);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1, 5), new THREE.MeshBasicMaterial({ color: C.trouble }));
      pole.name = 'pole';
      g.add(pole);
      g.visible = false;
      root.add(g);
      this.beacons.push(g);
    }
    this.colWater = toon(C.water);
    this.colFoam = toon(C.cream);
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(facet(new THREE.CylinderGeometry(2.2, 3.4, 1, 7, 3)), this.colWater);
      c.geometry.translate(0, 0, 0);
      addOutline(c, 2.5);
      c.visible = false;
      root.add(c);
      this.columns.push(c);
    }
    const gullBody = mergeGeometries([
      box(0.6, 0.6, 1.8, 0, 0, 0, C.cream, C.cream),
      box(0.3, 0.25, 0.5, 0, 0.05, 1.1, C.gold, C.gold),
    ]);
    const wing = new THREE.BoxGeometry(2.2, 0.12, 0.9);
    wing.translate(1.1, 0, 0);
    const gm = toon(0xffffff, { vertexColors: true });
    const wm = toon(C.cream);
    for (let i = 0; i < 18; i++) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(gullBody, gm);
      addOutline(b, 1.5);
      const wl = new THREE.Mesh(wing, wm);
      const wr = new THREE.Mesh(wing, wm);
      wr.rotation.y = Math.PI;
      g.add(b, wl, wr);
      g.scale.setScalar(2.1);
      g.visible = false;
      root.add(g);
      this.gulls.push({ g, wl, wr });
    }
    const dogGeo = mergeGeometries([
      shape(new THREE.CylinderGeometry(0.5, 0.5, 2.6, 6), C.bad).rotateZ(Math.PI / 2),
      box(2.2, 0.5, 1.2, 0, -0.35, 0, C.gold, C.gold),
    ]);
    const dogMat = toon(0xffffff, { vertexColors: true });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(dogGeo, dogMat);
      m.visible = false;
      root.add(m);
      this.dogs.push({ mesh: m, t: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), active: false });
    }
  }

  burst(x: number, y: number, z: number, colors: number[], n = 24, speed = 22) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.shards.spawn(x, y, z, Math.cos(a) * s * 0.6, s * (0.7 + Math.random() * 0.6), Math.sin(a) * s * 0.6, 0.9 + Math.random() * 0.6, colors[i % colors.length], 0.6 + Math.random() * 0.7);
    }
  }

  eruption(team: 'home' | 'away') {
    const cols = team === 'home' ? [C.home, C.cream, C.gold] : [C.away, C.cream];
    for (let id = 0; id < 12; id++) {
      const away = id === 9;
      if ((team === 'home') === away) continue;
      const p = this.st.sectionTop(id);
      this.burst(p.x, p.y + 3, p.z, cols, team === 'home' ? 16 : 22, 26);
    }
  }

  fixed(kind: string, x: number, z: number, size: 'small' | 'big' = 'big') {
    const col = kind === 'geyser' ? [C.water, C.cream] : kind === 'foam' ? [C.cream, C.gold] : kind === 'gulls' ? [C.cream, C.cream, C.gold] : [C.gold, C.cream];
    this.burst(x, 6, z, [...col, C.gold], size === 'small' ? 20 : 34, size === 'small' ? 24 : 30);
  }

  /** Small trouble just turned big: a 24-shard burst in trouble orange and the kind's color. */
  escalated(p: Problem) {
    const col = p.kind === 'geyser' ? C.water : p.kind === 'foam' || p.kind === 'gulls' ? C.cream : p.kind === 'cannon' ? C.home : C.gold;
    this.burst(p.x, 10, p.z, [C.trouble, col, C.trouble], 24, 28);
  }

  /** Nothing of the last game left on the stage: no beacons, geysers, gulls, hot dogs, flames, smoke or shards. */
  clear() {
    for (const p of [this.shards, this.puffs, this.flames, this.notes]) p.clear();
    for (const b of this.beacons) b.visible = false;
    for (const c of this.columns) c.visible = false;
    for (const g of this.gulls) g.g.visible = false;
    for (const d of this.dogs) {
      d.active = false;
      d.mesh.visible = false;
    }
    this.acc.clear();
    this.bigK.clear();
    this.cannonT = 0;
  }

  /** How much trouble is on show: beacons, geyser columns, gulls and hot dogs, plus live flames and smoke. */
  troubleShown() {
    const shown = (os: THREE.Object3D[]) => os.filter((o) => o.visible).length;
    return shown(this.beacons) + shown(this.columns) + shown(this.gulls.map((g) => g.g)) + shown(this.dogs.map((d) => d.mesh)) +
      this.flames.alive() + this.puffs.alive();
  }

  /** Draws `scene.problems`: the live sim's, or none (the break's stage shows no trouble). */
  update(scene: Pick<Sim, 'problems'>, t: number, dt: number, cutaway: number) {
    this.shards.update(dt);
    this.puffs.update(dt);
    this.flames.update(dt);
    this.notes.update(dt);
    // beacons + spectacles
    let bi = 0, ci = 0, gi = 0;
    const active = this.active;
    active.clear();
    for (const p of scene.problems) {
      active.add(p.id);
      const intensity = Math.min(1, 0.5 + p.age / 20);
      const want = p.size === 'big' ? 1 : 0;
      let bk = this.bigK.get(p.id) ?? want;
      bk += (want - bk) * Math.min(1, dt * 5);
      this.bigK.set(p.id, bk);
      if (bi < this.beacons.length) {
        const b = this.beacons[bi++];
        b.visible = true;
        const top = 18 + Math.sin(t * 4 + p.id) * 0.8;
        b.position.set(p.x, 0, p.z);
        const diamond = b.children[0] as THREE.Mesh;
        diamond.position.y = top;
        diamond.rotation.y = t * 2.5;
        const pulse = (1 + Math.max(0, Math.sin(t * (6 + p.age * 0.3))) * 0.25) * lerp(SMALL.beacon, 1, bk);
        diamond.scale.set(pulse, 1.4 * pulse, pulse);
        const pole = b.getObjectByName('pole') as THREE.Mesh;
        pole.position.y = top / 2;
        pole.scale.y = top;
        pole.visible = cutaway > 0.5;
      }
      this.spectacle(p, t, dt, intensity, bk, () => this.columns[ci++], () => this.gulls[gi++]);
    }
    for (; bi < this.beacons.length; bi++) this.beacons[bi].visible = false;
    for (; ci < this.columns.length; ci++) this.columns[ci].visible = false;
    for (; gi < this.gulls.length; gi++) this.gulls[gi].g.visible = false;
    for (const k of this.acc.keys()) if (!active.has(k)) this.acc.delete(k);
    for (const k of this.bigK.keys()) if (!active.has(k)) this.bigK.delete(k);
    this.wear(dt);

    // hot dogs in flight
    for (const d of this.dogs) {
      if (!d.active) continue;
      d.t += dt / 1.15;
      if (d.t >= 1) {
        d.active = false;
        d.mesh.visible = false;
        this.burst(d.to.x, d.to.y, d.to.z, [C.gold, C.bad], 8, 14);
        continue;
      }
      const p = this.tmp.copy(d.from).lerp(d.to, d.t);
      p.y += Math.sin(d.t * Math.PI) * 22;
      d.mesh.position.copy(p);
      d.mesh.rotation.set(t * 9, 0, t * 6);
      d.mesh.visible = true;
    }
    this.st.cannonGroup.scale.setScalar(1 + Math.max(0, this.cannonT) * 0.4);
    this.cannonT -= dt * 3;
  }

  private emit(id: number, rate: number, dt: number, f: () => void) {
    let a = (this.acc.get(id) ?? 0) + rate * dt;
    while (a >= 1) {
      a -= 1;
      f();
    }
    this.acc.set(id, a);
  }

  // Failing stands drip (bath, beer) or spark (grills, merch) every ~1.5 s. Visible in the cutaway.
  private wear(dt: number) {
    const R = Math.random;
    const ks = this.st.kiosks;
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      if (k.wear !== 'failing') continue;
      this.wearT[i] -= dt;
      if (this.wearT[i] > 0) continue;
      this.wearT[i] = 1.2 + R() * 0.6;
      // front edge of the counter, toward the field
      const along = (R() - 0.5) * 4 * KIOSK_SCALE;
      const x = k.pos.x - k.vDir.x * 1.6 * KIOSK_SCALE + k.uDir.x * along;
      const z = k.pos.z - k.vDir.z * 1.6 * KIOSK_SCALE + k.uDir.z * along;
      const y = 2.4 * KIOSK_SCALE;
      if (k.type === 'bath' || k.type === 'beer') {
        const c = k.type === 'bath' ? C.water : C.gold;
        for (let n = 0; n < 3; n++) this.shards.spawn(x + (R() - 0.5) * 0.6, y - n * 0.5, z + (R() - 0.5) * 0.6, 0, -2 - n * 2, 0, 0.9, c, 0.42 - n * 0.06);
      } else {
        for (let n = 0; n < 6; n++) {
          const a = R() * Math.PI * 2;
          this.shards.spawn(x, y + 0.6, z, Math.cos(a) * 7, 9 + R() * 8, Math.sin(a) * 7, 0.5, n % 2 ? C.cream : C.gold, 0.32);
        }
      }
    }
  }

  // b: 0 = small trouble, 1 = big (eased while escalating).
  private spectacle(p: Problem, t: number, dt: number, k: number, b: number, col: () => THREE.Mesh | undefined, gull: () => Gull | undefined) {
    const R = Math.random;
    const rate = lerp(SMALL.rate, 1, b);
    switch (p.kind) {
      case 'geyser':
      case 'foam': {
        const c = col();
        if (!c) break;
        c.material = p.kind === 'geyser' ? this.colWater : this.colFoam;
        const h = (19 + 9 * k) * (0.85 + Math.sin(t * 9 + p.id) * 0.15) * lerp(SMALL.column, 1, b);
        const w = lerp(0.6, 1, b);
        c.visible = true;
        c.position.set(p.x, h / 2, p.z);
        c.scale.set(w * (1 + Math.sin(t * 13) * 0.15), h, w * (1 + Math.cos(t * 11) * 0.15));
        const color = p.kind === 'geyser' ? C.water : C.cream;
        const sp = lerp(0.6, 1, b);
        this.emit(p.id, 30 * k * rate, dt, () => {
          const a = R() * Math.PI * 2;
          this.shards.spawn(p.x, h, p.z, Math.cos(a) * 11 * sp, (8 + R() * 10) * sp, Math.sin(a) * 11 * sp, 1.3, color, 0.8 + R() * 0.7);
        });
        break;
      }
      case 'fire': {
        const f = lerp(SMALL.flames, 1, b);
        this.emit(p.id, 26 * k * rate, dt, () => {
          this.flames.spawn(p.x + (R() - 0.5) * 5 * f, 3 + R(), p.z + (R() - 0.5) * 5 * f, 0, (16 + R() * 8) * f, 0, 0.75, R() < 0.6 ? C.trouble : C.gold, (1.6 + R() * 0.9) * f);
          if (R() < 0.4) this.puffs.spawn(p.x + (R() - 0.5) * 3, 9 * f, p.z + (R() - 0.5) * 3, (R() - 0.5) * 2, 10 + R() * 4, (R() - 0.5) * 2, 2.8, C.asphalt, (1.6 + R() * 0.8) * f);
        });
        break;
      }
      case 'gulls': {
        const n = b < 0.5 ? SMALL.gulls : BIG_GULLS;
        for (let i = 0; i < n; i++) {
          const g = gull();
          if (!g) break;
          g.g.visible = true;
          const a = t * (1.6 + i * 0.13) + i * 1.25 + p.id;
          const dive = Math.max(0, Math.sin(t * 1.3 + i * 2)) ** 6;
          const r = 7 + i * 0.9;
          g.g.position.set(p.x + Math.cos(a) * r, 17 + Math.sin(t * 3 + i) - dive * 12, p.z + Math.sin(a) * r);
          g.g.rotation.set(dive * 0.6, -a, Math.sin(t * 2 + i) * 0.3);
          const flap = Math.sin(t * 22 + i) * 0.7;
          g.wl.rotation.z = flap;
          g.wr.rotation.z = -flap;
        }
        break;
      }
      case 'cannon': {
        const target = this.st.sectionTop(p.sectionId ?? 4);
        this.emit(p.id, 2.2 * rate, dt, () => {
          const d = this.dogs.find((d) => !d.active);
          if (!d) return;
          d.active = true;
          d.t = 0;
          d.from.copy(this.st.cannonMuzzle);
          d.to.set(target.x + (R() - 0.5) * 18, target.y + 1, target.z + (R() - 0.5) * 18);
          this.cannonT = 1;
          this.puffs.spawn(this.st.cannonMuzzle.x, this.st.cannonMuzzle.y, this.st.cannonMuzzle.z, 4, 3, 0, 1.0, C.concrete, 0.9);
        });
        break;
      }
      case 'line':
        // grumbling: little steam puffs over the queue
        this.emit(p.id, 3, dt, () => this.puffs.spawn(p.x + (R() - 0.5) * 6, 4, p.z + (R() - 0.5) * 6, 0, 6, 0, 1.0, C.concrete, 0.6));
        break;
    }
  }
}
