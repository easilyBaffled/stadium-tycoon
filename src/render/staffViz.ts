import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../config.ts';
import { toon, box, shape, hullGeometry, outlineMaterial } from './toon.ts';
import type { Sim } from '../sim/sim.ts';
import { KIND_OF, type ProblemKind, type XpKind } from '../sim/kinds.ts';
import { primarySpecialty, level, type StaffMember } from '../sim/staff.ts';
import { SECTIONS } from '../sim/layout.ts';
import { POSTS } from '../sim/posts.ts';
import type { IconName } from '../ui/icons.ts';
import type { Fx } from './fx.ts';
import type { Crowd } from './crowd.ts';
import type { Kiosk } from './stadium.ts';
import { lineupSpot, sideStandPost, endStandPost, roomPost, standWork, type Lineup } from './lineup.ts';

// A staffer's look follows their first specialty; no specialty yet = generic coveralls.
export type Spec = XpKind | 'generic';

export const LOOK: Record<Spec, { color: number; icon: IconName }> = {
  plumbing: { color: C.water, icon: 'monkey-wrench' },
  grills: { color: C.cream, icon: 'chef-toque' },
  taps: { color: C.gold, icon: 'tap' },
  netting: { color: C.asphalt, icon: 'fishing-net' },
  cannon: { color: C.home, icon: 'cannon' },
  service: { color: C.good, icon: 'stopwatch' },
  generic: { color: C.concrete, icon: 'toolbox' },
};

export const figureScale = (lv: number) => 1.6 + 0.06 * (lv - 1);

// A stand post sits inside the kiosk and the room post inside the staff room, where the counter, the kiosk's
// camera-facing sign or the building would hide the figure. Render only: posted staff there are drawn outward of the
// counter (side stands), at the counter end away from the queue (end stands, whose back faces the camera or is
// hidden), or beside the staff room (its door faces away from the camera). Several staff at one spot line up
// left-right on screen (see lineup.ts); workers at one stand each keep their own spot on the field side.
const APPROACH = 8; // offsets ease in over the last stretch of a run or move

const OUTLINE_PX = 2;
const SKINS = [C.skinA, C.skinB];

function figure(spec: Spec, skin: number) {
  const parts: THREE.BufferGeometry[] = [];
  const body = LOOK[spec].color;
  const legs = spec === 'generic' ? body : C.asphalt; // generic = one-piece coveralls
  parts.push(box(0.55, 1.2, 0.6, -0.35, 0.6, 0, legs));
  parts.push(box(0.55, 1.2, 0.6, 0.35, 0.6, 0, legs));
  parts.push(box(1.5, 1.6, 0.95, 0, 2.0, 0, body));
  parts.push(box(0.4, 1.3, 0.4, -0.98, 2.1, 0, body));
  parts.push(box(0.4, 1.3, 0.4, 0.98, 2.1, 0, body));
  parts.push(shape(new THREE.IcosahedronGeometry(0.62, 0), skin, 0, 3.3, 0));
  switch (spec) {
    case 'plumbing': // cobalt cap, brim forward
      parts.push(box(1.25, 0.4, 1.25, 0, 3.85, 0, C.home));
      parts.push(box(1.0, 0.15, 0.7, 0, 3.7, 0.75, C.home));
      break;
    case 'grills': // tall chef's toque
      parts.push(shape(new THREE.CylinderGeometry(0.75, 0.6, 1.4, 6), C.cream, 0, 4.3, 0));
      break;
    case 'taps': // paper soda-jerk cap and a cobalt bow tie
      parts.push(box(0.7, 0.5, 1.4, 0, 3.95, 0, C.cream));
      parts.push(box(0.7, 0.3, 0.14, 0, 2.62, 0.5, C.home));
      break;
    case 'netting': // bird cop: ink cap and a gold badge
      parts.push(box(1.25, 0.35, 1.25, 0, 3.85, 0, C.ink));
      parts.push(box(1.0, 0.12, 0.6, 0, 3.72, 0.72, C.ink));
      parts.push(box(0.4, 0.4, 0.1, 0.35, 2.3, 0.5, C.gold));
      break;
    case 'cannon': // gold dome helmet with a rim
      parts.push(shape(new THREE.SphereGeometry(0.78, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2), C.gold, 0, 3.55, 0));
      parts.push(shape(new THREE.CylinderGeometry(0.98, 0.98, 0.14, 6), C.gold, 0, 3.55, 0));
      break;
    case 'service': // cream visor
      parts.push(box(1.3, 0.3, 1.3, 0, 3.75, 0, C.cream));
      parts.push(box(1.0, 0.12, 0.75, 0, 3.66, 0.8, C.cream));
      break;
    case 'generic': // no hat; a toolbox in hand
      parts.push(box(1.0, 0.65, 0.5, 1.25, 1.15, 0.2, C.bad));
      parts.push(box(0.5, 0.16, 0.14, 1.25, 1.55, 0.2, C.ink));
      break;
  }
  return mergeGeometries(parts);
}

// Figures are shared per (look, skin); rebuild just swaps the body and hull geometry.
const geoCache = new Map<string, { geo: THREE.BufferGeometry; hull: THREE.BufferGeometry }>();
function figureGeo(spec: Spec, skin: number) {
  const key = spec + ':' + skin;
  let e = geoCache.get(key);
  if (!e) {
    const geo = figure(spec, skin);
    e = { geo, hull: hullGeometry(geo) };
    geoCache.set(key, e);
  }
  return e;
}

const trailGeo = new THREE.BoxGeometry(0.18, 0.18, 4.5);
const orbitGeo = shape(new THREE.TetrahedronGeometry(0.55), C.cream);

interface Fig {
  g: THREE.Group;
  body: THREE.Mesh;
  hull: THREE.Mesh;
  hullMat: THREE.ShaderMaterial;
  base: number; // scale from level
  trails: THREE.Mesh[];
  orbit: THREE.Mesh; // Bird Whisperer's circling shard
  landT: number;
  popT: number; // grow pop on level-up / new specialty
  shakeT: number; // Waterproof shake after a plumbing fix
  ox: number; // eased render offset from the sim position
  oz: number;
  placed: boolean; // false until the first update: the offset snaps instead of sliding in at load
  workFid: number | null; // the stand this staffer is running to or working at
  workSlot: number; // their spot among the workers there, kept until they leave (-1: none yet)
  noteAcc: number;
  puffAcc: number;
  dropAcc: number;
}

export interface StaffVizDeps {
  fx: Fx;
  crowd: Crowd;
  kiosks: Kiosk[];
}

const lerpAngle = (a: number, b: number, k: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

export class StaffViz {
  private figs: Fig[] = [];
  private root: THREE.Object3D;
  private sim: Sim;
  private deps: StaffVizDeps;
  private trailMat = new THREE.MeshBasicMaterial({ color: C.cream, transparent: true, opacity: 0.85 });
  private orbitMat = toon(0xffffff, { vertexColors: true });
  private bodyMat = toon(0xffffff, { vertexColors: true });
  private postSpot = new Map<string, { x: number; z: number; l: Lineup }>(); // post centre and its lineup
  private workSpot = new Map<number, Lineup>(); // by facility id

  constructor(sim: Sim, root: THREE.Object3D, deps: StaffVizDeps) {
    this.sim = sim;
    this.root = root;
    this.deps = deps;
    for (const p of POSTS) {
      if (p.kind === 'room') {
        this.postSpot.set(p.id, { x: p.x, z: p.z, l: roomPost() });
      } else if (p.kind === 'stand') {
        const k = deps.kiosks.find((q) => Math.abs(q.pos.x - p.x) < 0.01 && Math.abs(q.pos.z - p.z) < 0.01);
        if (!k) continue;
        const side = Math.abs(k.vDir.x) > 0.5; // west/east stands: outward is left-right on screen
        this.postSpot.set(p.id, { x: p.x, z: p.z, l: side ? sideStandPost(k.vDir, k.uDir) : endStandPost(k.uDir) });
      }
    }
    for (const k of deps.kiosks) this.workSpot.set(k.id, standWork(k.vDir, k.uDir, Math.abs(k.vDir.x) > 0.5));
    for (const s of sim.staff) {
      const g = new THREE.Group();
      const look = figureGeo(primarySpecialty(s), SKINS[s.id % SKINS.length]);
      const body = new THREE.Mesh(look.geo, this.bodyMat);
      body.castShadow = true;
      const hullMat = outlineMaterial(OUTLINE_PX);
      const hull = new THREE.Mesh(look.hull, hullMat);
      hull.name = 'outline';
      hull.renderOrder = -1;
      body.add(hull);
      g.add(body);
      const base = figureScale(level(s));
      g.scale.setScalar(base);
      g.position.set(s.x, 0, s.z);
      root.add(g);
      const trails: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const l = new THREE.Mesh(trailGeo, this.trailMat);
        l.visible = false;
        root.add(l);
        trails.push(l);
      }
      const orbit = new THREE.Mesh(orbitGeo, this.orbitMat);
      orbit.visible = false;
      root.add(orbit);
      this.figs.push({
        g, body, hull, hullMat, base, trails, orbit,
        landT: 0, popT: 0, shakeT: 0, ox: 0, oz: 0, placed: false, workFid: null, workSlot: -1, noteAcc: 0, puffAcc: 0, dropAcc: 0,
      });
    }
  }

  /** Re-read look and level (call on `specialty` and `levelup`). */
  rebuild(staffId: number) {
    const f = this.figs[staffId];
    const s = this.sim.staff[staffId];
    if (!f || !s) return;
    const look = figureGeo(primarySpecialty(s), SKINS[s.id % SKINS.length]);
    f.body.geometry = look.geo;
    f.hull.geometry = look.hull;
    f.base = figureScale(level(s));
    f.popT = 0.45;
  }

  landed(id: number) {
    if (this.figs[id]) this.figs[id].landT = 0.35;
  }

  /** Fix hooks for quirk tells: Waterproof shakes off, Fan Favorite's nearest section jumps. */
  fixed(e: { staffId: number; kind: ProblemKind; x: number; z: number }) {
    const f = this.figs[e.staffId];
    const s = this.sim.staff[e.staffId];
    if (!f || !s) return;
    if (s.quirks.includes('waterproof') && KIND_OF[e.kind] === 'plumbing') f.shakeT = 0.9;
    if (s.quirks.includes('fanFavorite')) {
      let best = 0, bd = Infinity;
      for (const sec of SECTIONS) {
        const d = Math.hypot(sec.cx - e.x, sec.cz - e.z);
        if (d < bd) { bd = d; best = sec.id; }
      }
      this.deps.crowd.jump[best] = 1.4;
    }
  }

  dispose() {
    for (const f of this.figs) {
      this.root.remove(f.g, f.orbit, ...f.trails);
      f.hullMat.dispose();
    }
    this.figs = [];
    this.trailMat.dispose();
    this.orbitMat.dispose();
    this.bodyMat.dispose();
  }

  // The stand a working staffer is at (trouble or a line shift), or null (cannon, not working).
  private workFacility(sim: Sim, s: StaffMember): number | null {
    if (s.problemId == null) return s.facilityId;
    for (const p of sim.problems) if (p.id === s.problemId) return p.facilityId;
    return null;
  }

  private problemKind(sim: Sim, s: StaffMember): ProblemKind | null {
    if (s.problemId == null) return null;
    for (const p of sim.problems) if (p.id === s.problemId) return p.kind;
    return null;
  }

  // Each staffer running to or working at a stand keeps one spot there until they leave, so a second arrival never
  // makes the first one shuffle over. Spots free up when their holder leaves.
  private assignWorkSlots(sim: Sim) {
    for (let i = 0; i < this.figs.length; i++) {
      const s = sim.staff[i], f = this.figs[i];
      const fid = s && (s.state === 'work' || s.state === 'run') ? this.workFacility(sim, s) : null;
      if (fid !== f.workFid) {
        f.workFid = fid;
        f.workSlot = -1;
      }
    }
    for (const f of this.figs) {
      if (f.workFid == null || f.workSlot >= 0) continue;
      let k = 0;
      while (this.figs.some((o) => o !== f && o.workFid === f.workFid && o.workSlot === k)) k++;
      f.workSlot = k;
    }
  }

  update(sim: Sim, t: number, dt: number) {
    this.assignWorkSlots(sim);
    const fx = this.deps.fx;
    const R = Math.random;
    const half = sim.phase === 'half';
    const q4 = sim.phase === 'q4';
    for (let i = 0; i < sim.staff.length; i++) {
      const s = sim.staff[i];
      const f = this.figs[i];
      if (!f) continue;
      const g = f.g;
      const q = s.quirks;
      const moving = (s.state === 'run' && s.hesitate <= 0) || s.state === 'move';
      const dx = s.tx - s.x, dz = s.tz - s.z;
      const dist = Math.hypot(dx, dz);
      const ux = dist > 1e-3 ? dx / dist : 0, uz = dist > 1e-3 ? dz / dist : 0;
      if (moving && dist > 0.1) g.rotation.y = Math.atan2(dx, dz);

      // Render offset: working a stand = the field side of the counter; posted at a stand = behind the counter or
      // at its end; posted in the room = beside the building. Eased in over the last stretch of a run/move.
      let wx = 0, wz = 0;
      if (s.state === 'work' || s.state === 'run') {
        const k = f.workFid == null ? undefined : this.deps.kiosks[f.workFid];
        const l = f.workFid == null ? undefined : this.workSpot.get(f.workFid);
        if (k && l) {
          // the spot is relative to the stand; the sim has the staffer heading for the problem or the stand itself
          const spot = lineupSpot(l, f.workSlot);
          const a = s.state === 'work' ? 1 : Math.max(0, 1 - dist / APPROACH);
          wx = (k.pos.x + spot.x - s.tx) * a;
          wz = (k.pos.z + spot.z - s.tz) * a;
        }
      } else {
        const ps = this.postSpot.get(s.postId);
        if (ps) {
          // place in line among the staff already at (or heading to) this post
          let k = 0;
          for (let j = 0; j < i; j++) {
            const o = sim.staff[j];
            if (o.postId === s.postId && (o.state === 'posted' || o.state === 'move')) k++;
          }
          const spot = lineupSpot(ps.l, k);
          const a = s.state === 'posted' ? 1 : Math.max(0, 1 - dist / APPROACH);
          wx = (ps.x + spot.x - s.tx) * a;
          wz = (ps.z + spot.z - s.tz) * a;
        }
      }
      const ek = f.placed ? Math.min(1, dt * 10) : 1;
      f.placed = true;
      f.ox += (wx - f.ox) * ek;
      f.oz += (wz - f.oz) * ek;
      let px = s.x + f.ox, pz = s.z + f.oz;

      f.landT = Math.max(0, f.landT - dt);
      f.popT = Math.max(0, f.popT - dt);
      f.shakeT = Math.max(0, f.shakeT - dt);
      let sy = 1, sx = 1, y = 0, roll = 0;
      if (moving) {
        const k = Math.abs(Math.sin(t * 16 + i));
        y = k * 0.9 * (q.includes('marathoner') ? 1.6 : 1);
        sy = 0.9 + k * 0.2;
        sx = 1.05 - k * 0.1;
        if (q.includes('superstitious')) {
          // a sideways hop every second
          const ph = (t + i * 0.37) % 1;
          if (ph < 0.3) {
            const h = Math.sin((ph / 0.3) * Math.PI);
            px += uz * h * 1.5;
            pz += -ux * h * 1.5;
            y += h * 1.3;
            roll = -h * 0.35;
          }
        }
        if (q.includes('speedDemon')) {
          f.puffAcc += dt * 14;
          while (f.puffAcc >= 1) {
            f.puffAcc -= 1;
            fx.puffs.spawn(px - ux * 1.4 + (R() - 0.5), 0.7, pz - uz * 1.4 + (R() - 0.5), (R() - 0.5) * 2, 1 + R(), (R() - 0.5) * 2, 0.55, C.concrete, 0.35 + R() * 0.2);
          }
        }
      } else if (s.state === 'work') {
        const k = Math.abs(Math.sin(t * 12 + i));
        y = k * 0.5;
        sy = 0.85 + k * 0.25;
        g.rotation.y += dt * 6; // frantic fixing
        if (q.includes('hums')) {
          f.noteAcc += dt * 2.6;
          while (f.noteAcc >= 1) {
            f.noteAcc -= 1;
            fx.notes.spawn(px + (R() - 0.5) * 1.5, 6.5, pz + (R() - 0.5) * 1.5, (R() - 0.5) * 3, 4 + R() * 2, (R() - 0.5) * 3, 1.5, C.gold, 0.9 + R() * 0.3);
          }
        }
      } else if (s.state === 'posted' && q4 && q.includes('gluedToGame')) {
        g.rotation.y = lerpAngle(g.rotation.y, Math.atan2(-px, -pz), Math.min(1, dt * 6));
      }
      if (s.state === 'run' && q.includes('afraidOfBirds') && this.problemKind(sim, s) === 'gulls') {
        sy *= 0.8;
        if (s.hesitate > 0) px += Math.sin(t * 60 + i) * 0.12; // frozen, shaking
      }
      if (f.shakeT > 0) {
        const k = f.shakeT / 0.9;
        roll = Math.sin(t * 45) * 0.35 * k;
        f.dropAcc += dt * 34;
        while (f.dropAcc >= 1) {
          f.dropAcc -= 1;
          const a = R() * Math.PI * 2;
          fx.shards.spawn(px, 3.6, pz, Math.cos(a) * 10, 5 + R() * 6, Math.sin(a) * 10, 0.7, C.water, 0.32 + R() * 0.2);
        }
      }
      if (f.landT > 0) {
        const k = f.landT / 0.35;
        sy = 1 - 0.45 * k;
        sx = 1 + 0.35 * k;
        y = 0;
      }
      const pop = 1 + Math.sin((f.popT / 0.45) * Math.PI) * 0.3;
      const sc = f.base * pop;
      g.position.set(px, y, pz);
      g.rotation.z = roll;
      g.scale.set(sc * sx, sc * sy, sc * sx);

      // Halftime Hero: gold rim while the band plays
      const hero = half && q.includes('halftimeHero');
      f.hullMat.uniforms.uColor.value.setHex(hero ? C.gold : C.ink);
      f.hullMat.uniforms.uThickness.value = hero ? 3.2 : OUTLINE_PX;

      // Bird Whisperer: one cream shard circling while posted
      const orbiting = s.state === 'posted' && q.includes('birdWhisperer');
      f.orbit.visible = orbiting;
      if (orbiting) {
        const a = t * 3 + i;
        f.orbit.position.set(px + Math.cos(a) * 2.8, 7 + Math.sin(t * 6 + i) * 0.4, pz + Math.sin(a) * 2.8);
        f.orbit.rotation.set(t * 5, t * 3, 0);
      }

      // speed lines behind runners
      for (let j = 0; j < f.trails.length; j++) {
        const l = f.trails[j];
        l.visible = moving;
        if (!moving) continue;
        const back = 5 + j * 1.2;
        const side = (j - 1) * 1.2;
        l.position.set(px - ux * back - uz * side, 2.4 + j * 0.9, pz - uz * back + ux * side);
        l.rotation.y = Math.atan2(dx, dz);
        l.scale.z = 0.6 + Math.abs(Math.sin(t * 20 + j)) * 0.6;
      }
    }
  }
}
