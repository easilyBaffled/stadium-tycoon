import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../config.ts';
import {
  SECTIONS, FACILITIES, SIDE_STAND, END_STAND, ROW, FIELD, STAFF_ROOM, CANNON,
  type Side, type FacilityType, type SectionDef,
} from '../sim/layout.ts';
import { toon, addOutline, box, shape } from './toon.ts';
import { drawIcon, type IconName } from '../ui/icons.ts';
import type { Wear } from '../sim/infra.ts';

export interface Seat {
  sectionId: number;
  x: number;
  y: number;
  z: number;
}

export interface Kiosk {
  id: number;
  type: FacilityType;
  pos: THREE.Vector3;
  front: THREE.Vector3; // walkway point in front of the counter
  uDir: THREE.Vector3; // queue direction
  vDir: THREE.Vector3; // outward from the field
  wear: Wear;
}

export interface StadiumBuild {
  root: THREE.Group;
  bowl: THREE.Mesh;
  bowlMat: THREE.MeshToonMaterial;
  bowlOutline: THREE.Mesh;
  seats: Seat[];
  kiosks: Kiosk[];
  scoreboard: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture };
  lampMat: THREE.MeshBasicMaterial;
  cannonMuzzle: THREE.Vector3;
  cannonGroup: THREE.Group;
  sectionTop: (id: number) => THREE.Vector3;
  /** worn: a cream duct-tape X on the counter. failing: the counter darkened 35% (Fx adds drips and sparks). */
  setWear: (facilityId: number, wear: Wear) => void;
}

const standInfo = (side: Side) => (side === 'west' || side === 'east' ? SIDE_STAND : END_STAND);

// (u along the stand, v outward from the inner edge) -> world x,z
function toWorld(side: Side, u: number, v: number): [number, number] {
  const inner = standInfo(side).inner;
  switch (side) {
    case 'west': return [-(inner + v), u];
    case 'east': return [inner + v, u];
    case 'north': return [u, -(inner + v)];
    case 'south': return [u, inner + v];
  }
}

function standBox(geoms: THREE.BufferGeometry[], side: Side, du: number, dv: number, h: number, u: number, v: number, y: number, sideC: number, topC = sideC) {
  const [x, z] = toWorld(side, u, v);
  const sx = side === 'west' || side === 'east' ? dv : du;
  const sz = side === 'west' || side === 'east' ? du : dv;
  geoms.push(box(sx, h, sz, x, y, z, sideC, topC));
}

function buildSection(def: SectionDef, geoms: THREE.BufferGeometry[], seats: Seat[]) {
  const st = standInfo(def.side);
  const du = def.a1 - def.a0;
  const uc = (def.a0 + def.a1) / 2;
  let prevTop = 0;
  for (let r = 0; r < def.rows; r++) {
    const top = ROW.baseH + r * ROW.stepH;
    const v0 = r * def.rowDepth;
    const vc = v0 + def.rowDepth / 2;
    // seat slab
    standBox(geoms, def.side, du, def.rowDepth, ROW.slab, uc, vc, top - ROW.slab / 2, C.concrete, r % 2 ? C.cream : C.seat);
    // riser
    const ry0 = r === 0 ? 0 : prevTop;
    const rh = top - ROW.slab - ry0;
    if (rh > 0.05) standBox(geoms, def.side, du, 0.35, rh, uc, v0 + 0.175, ry0 + rh / 2, C.concrete);
    // end caps close the underside at the aisles
    const ch = top - ROW.slab;
    standBox(geoms, def.side, 0.3, def.rowDepth, ch, def.a0 + 0.15, vc, ch / 2, C.concrete);
    standBox(geoms, def.side, 0.3, def.rowDepth, ch, def.a1 - 0.15, vc, ch / 2, C.concrete);
    // seats for the crowd
    const pad = (du - def.seatsPerRow * ROW.seatGap) / 2;
    // two fans deep per row so a full section reads as a patch of team color
    for (const dv of [0.3, 0.72]) {
      for (let k = 0; k < def.seatsPerRow; k++) {
        const u = def.a0 + pad + (k + 0.5) * ROW.seatGap + (dv > 0.5 ? 0.5 : 0);
        if (u > def.a1 - 0.6) continue;
        const [x, z] = toWorld(def.side, u, v0 + def.rowDepth * dv);
        seats.push({ sectionId: def.id, x, y: top, z });
      }
    }
    prevTop = top;
  }
  const wallH = prevTop + 1.6;
  standBox(geoms, def.side, du + 0.8, 0.6, wallH, uc, st.depth + 0.3, wallH / 2, C.concrete);
  standBox(geoms, def.side, du + 0.8, 0.12, 1.0, uc, st.depth + 0.66, prevTop + 0.4, C.home);
  // concourse floor under the back of the stand
  standBox(geoms, def.side, du, st.depth * 0.62, 0.12, uc, st.depth * 0.69, 0.07, C.asphalt);
}

function iconTexture(icon: IconName, bg: number, fg: number) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#' + C.ink.toString(16).padStart(6, '0');
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#' + bg.toString(16).padStart(6, '0');
  ctx.fillRect(8, 8, 112, 112);
  drawIcon(ctx, icon, 64, 64, 96, '#' + fg.toString(16).padStart(6, '0'));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const KIOSK_SCALE = 1.4;
const COUNTER = { w: 5.6, h: 2.3, d: 2.8 };
const COUNTER_VERTS = 36; // the counter is the first box in the merged kiosk mesh (non-indexed: 6 faces x 6)
const FAILING_DARKEN = 0.65;

// Per-kiosk handles for wear: the counter's vertex colors (good and failing) and the tape X.
interface KioskWearViz {
  colors: THREE.BufferAttribute;
  good: Float32Array;
  failing: Float32Array;
  tape: THREE.Mesh;
}

// Duct-tape X on whichever counter face looks toward the camera (+Z world), in the kiosk's local frame.
function tapeX(g: THREE.Group) {
  const toCam = new THREE.Vector3(0, 0, 1).applyQuaternion(g.quaternion.clone().invert());
  const endFace = Math.abs(toCam.x) > Math.abs(toCam.z);
  const n = endFace ? new THREE.Vector3(Math.sign(toCam.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(toCam.z));
  const half = endFace ? COUNTER.w / 2 : COUNTER.d / 2;
  const len = Math.hypot(COUNTER.h, COUNTER.h) * 0.85;
  const a = box(len, 0.5, 0.1, 0, 0, 0, C.cream).rotateZ(Math.PI / 4);
  const b = box(len, 0.5, 0.1, 0, 0, 0, C.cream).rotateZ(-Math.PI / 4);
  const geo = mergeGeometries([a, b]);
  geo.rotateY(Math.atan2(n.x, n.z));
  geo.translate(n.x * (half + 0.06), COUNTER.h / 2, n.z * (half + 0.06));
  const m = new THREE.Mesh(geo, toon(0xffffff, { vertexColors: true }));
  addOutline(m, 1.5);
  m.visible = false;
  return m;
}

// Darken a run of linear vertex colors by `k` in sRGB, the way the eye reads it.
function darkened(src: Float32Array, k: number) {
  const out = new Float32Array(src.length);
  const c = new THREE.Color();
  for (let i = 0; i < src.length; i += 3) {
    c.setRGB(src[i], src[i + 1], src[i + 2]).convertLinearToSRGB().multiplyScalar(k).convertSRGBToLinear();
    out[i] = c.r;
    out[i + 1] = c.g;
    out[i + 2] = c.b;
  }
  return out;
}

const KIOSK_STYLE: Record<FacilityType, { a: number; b: number; counter: number; icon: IconName }> = {
  dogs: { a: C.gold, b: C.cream, counter: C.bad, icon: 'hot-dog' },
  beer: { a: C.cream, b: C.home, counter: C.gold, icon: 'beer-stein' },
  bath: { a: C.water, b: C.cream, counter: C.water, icon: 'plunger' },
  merch: { a: C.home, b: C.cream, counter: C.home, icon: 't-shirt' },
};

function buildKiosk(id: number, type: FacilityType, side: Side, x: number, z: number, root: THREE.Group, kiosks: Kiosk[], wearViz: KioskWearViz[]) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(KIOSK_SCALE);
  // local frame: +Z of the group points toward the field
  const rot = side === 'west' ? Math.PI / 2 : side === 'east' ? -Math.PI / 2 : side === 'north' ? 0 : Math.PI;
  g.rotation.y = rot;
  const st = KIOSK_STYLE[type];
  const parts: THREE.BufferGeometry[] = [];
  parts.push(box(COUNTER.w, COUNTER.h, COUNTER.d, 0, COUNTER.h / 2, 0, st.counter, C.cream));
  parts.push(box(5.8, 0.25, 0.5, 0, 2.3, 1.2, C.cream));
  for (let i = 0; i < 4; i++) parts.push(box(1.55, 0.45, 1.8, -2.32 + i * 1.55, 3.0, 1.0, i % 2 ? st.b : st.a));
  parts.push(box(0.35, 2.8, 0.35, -2.6, 1.4, 1.7, C.cream));
  parts.push(box(0.35, 2.8, 0.35, 2.6, 1.4, 1.7, C.cream));
  const m = new THREE.Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
  m.castShadow = true;
  addOutline(m, 2);
  g.add(m);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshBasicMaterial({ map: iconTexture(st.icon, st.a, C.ink) }));
  sign.position.set(0, 4.15, 0.4);
  g.add(sign);
  root.add(g);
  g.updateMatrixWorld();
  // sign faces the camera (55 degree pitch) regardless of kiosk rotation
  sign.rotation.set(0, 0, 0);
  sign.quaternion.copy(g.quaternion).invert().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.96, 0, 0)));
  const vDir = new THREE.Vector3(0, 0, -1).applyQuaternion(g.quaternion); // outward (away from field)
  const uDir = new THREE.Vector3(1, 0, 0).applyQuaternion(g.quaternion);
  const pos = new THREE.Vector3(x, 0, z);
  const front = pos.clone().addScaledVector(vDir, -2.8 * KIOSK_SCALE);
  kiosks.push({ id, type, pos, front, uDir, vDir, wear: 'good' });
  const colors = m.geometry.getAttribute('color') as THREE.BufferAttribute;
  const good = (colors.array as Float32Array).slice(0, COUNTER_VERTS * 3);
  const tape = tapeX(g);
  g.add(tape);
  wearViz[id] = { colors, good, failing: darkened(good, FAILING_DARKEN), tape };
}

function buildField(root: THREE.Group) {
  const geoms: THREE.BufferGeometry[] = [];
  geoms.push(box(70, 0.2, 140, 0, -0.1, 0, C.field));
  for (let i = 0; i < 10; i++) {
    if (i % 2) continue;
    geoms.push(box(FIELD.halfW * 2, 0.04, 10, 0, 0.02, -45 + i * 10, C.fieldStripe));
  }
  geoms.push(box(FIELD.halfW * 2, 0.06, 10, 0, 0.03, -55, C.home));
  geoms.push(box(FIELD.halfW * 2, 0.06, 10, 0, 0.03, 55, C.home));
  for (let y = 0; y <= 100; y += 10) geoms.push(box(FIELD.halfW * 2, 0.08, 0.35, 0, 0.05, FIELD.goal - y, C.cream));
  for (const s of [-1, 1]) {
    geoms.push(box(0.7, 0.08, FIELD.halfL * 2 + 0.7, s * (FIELD.halfW + 0.35), 0.05, 0, C.cream));
    geoms.push(box(FIELD.halfW * 2 + 1.4, 0.08, 0.7, 0, 0.05, s * (FIELD.halfL + 0.35), C.cream));
  }
  // midfield logo: a low-poly possum-gray coin with a cobalt core
  geoms.push(shape(new THREE.CylinderGeometry(7, 7, 0.1, 7), C.cream, 0, 0.06, 0));
  geoms.push(shape(new THREE.CylinderGeometry(5.4, 5.4, 0.12, 7), C.home, 0, 0.08, 0));
  geoms.push(shape(new THREE.CylinderGeometry(2.2, 2.2, 0.14, 5), C.gold, 0, 0.1, 0));
  const field = new THREE.Mesh(mergeGeometries(geoms), toon(0xffffff, { vertexColors: true }));
  field.receiveShadow = true;
  root.add(field);
}

// The world outside the bowl has its own material so night can darken it while the
// floodlit stadium stays bright.
export const groundMat = toon(0xffffff, { vertexColors: true });
function buildGround(root: THREE.Group) {
  const geoms: THREE.BufferGeometry[] = [];
  geoms.push(box(420, 0.2, 420, 0, -0.3, 0, C.grassOut));
  geoms.push(box(136, 0.2, 200, 0, -0.14, 2, C.concrete));
  geoms.push(box(40, 0.22, 10, 0, -0.12, 99, C.asphalt));
  // parking stripes around the staff room
  for (let i = 0; i < 7; i++) geoms.push(box(0.4, 0.24, 6, -54 + i * 6, -0.1, 99, C.cream));
  for (let i = 0; i < 7; i++) geoms.push(box(0.4, 0.24, 6, 18 + i * 6, -0.1, 99, C.cream));
  geoms.push(box(44, 0.22, 10, -36, -0.12, 99, C.asphalt));
  geoms.push(box(44, 0.22, 10, 36, -0.12, 99, C.asphalt));
  const g = new THREE.Mesh(mergeGeometries(geoms), groundMat);
  g.receiveShadow = true;
  root.add(g);
}

function buildCannon(root: THREE.Group) {
  const grp = new THREE.Group();
  grp.position.set(CANNON.x, 0, CANNON.z);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(box(3.2, 1.6, 3.6, 0, 0.8, 0, C.home, C.home));
  parts.push(shape(new THREE.CylinderGeometry(0.9, 1.25, 1.2, 6), C.cream, 0, 2.0, 0));
  const barrel = shape(new THREE.CylinderGeometry(0.85, 1.05, 6.2, 8), C.cream);
  barrel.rotateZ(-Math.PI / 2 + 0.62);
  barrel.translate(2.2, 3.6, 0);
  parts.push(barrel);
  const band = shape(new THREE.CylinderGeometry(1.15, 1.15, 0.5, 8), C.home);
  band.rotateZ(-Math.PI / 2 + 0.62);
  band.translate(3.6, 4.6, 0);
  parts.push(band);
  const m = new THREE.Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
  m.castShadow = true;
  addOutline(m, 2.2);
  grp.add(m);
  root.add(grp);
  return { grp, muzzle: new THREE.Vector3(CANNON.x + 4.6, 5.4, CANNON.z) };
}

function buildTowers(root: THREE.Group, lampMat: THREE.MeshBasicMaterial) {
  const parts: THREE.BufferGeometry[] = [];
  const lamps: THREE.BufferGeometry[] = [];
  const spots: [number, number][] = [[-47, -73], [47, -73], [-47, 73], [47, 73]];
  for (const [x, z] of spots) {
    parts.push(shape(new THREE.CylinderGeometry(0.6, 1.1, 34, 6), C.concrete, x, 17, z));
    const ang = Math.atan2(-x, -z);
    const head = box(10, 5.5, 1.4, 0, 0, 0, C.asphalt);
    head.rotateX(0.5);
    head.rotateY(ang);
    head.translate(x, 35, z);
    parts.push(head);
    const face = new THREE.PlaneGeometry(8.6, 4.2);
    face.rotateX(0.5);
    face.translate(0, 0, 0.75);
    face.rotateY(ang);
    face.translate(x, 35, z);
    lamps.push(face);
  }
  const m = new THREE.Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
  m.castShadow = true;
  addOutline(m, 2);
  root.add(m);
  root.add(new THREE.Mesh(mergeGeometries(lamps), lampMat));
}

// Landmark: the scoreboard, crowned by a giant low-poly possum.
function buildScoreboard(root: THREE.Group) {
  const parts: THREE.BufferGeometry[] = [];
  const z0 = -(END_STAND.inner + END_STAND.depth + 4.5);
  parts.push(box(1.6, 16, 1.6, -11, 8, z0, C.concrete));
  parts.push(box(1.6, 16, 1.6, 11, 8, z0, C.concrete));
  parts.push(box(32, 13, 2, 0, 21, z0, C.asphalt));
  // possum head
  const head = shape(new THREE.IcosahedronGeometry(5, 0), C.concrete);
  head.scale(1.25, 0.95, 1.05);
  head.translate(0, 34.5, z0 + 0.5);
  parts.push(head);
  const snout = shape(new THREE.ConeGeometry(2.4, 5.5, 6), C.cream);
  snout.rotateX(Math.PI / 2);
  snout.translate(0, 33.5, z0 + 6.6);
  parts.push(snout);
  parts.push(shape(new THREE.IcosahedronGeometry(1.0, 0), C.bad, 0, 33.5, z0 + 9.4));
  for (const s of [-1, 1]) {
    const ear = shape(new THREE.ConeGeometry(1.9, 3.2, 5), C.concrete);
    ear.rotateZ(-s * 0.5);
    ear.translate(s * 4.4, 39.1, z0);
    parts.push(ear);
    const inner = shape(new THREE.ConeGeometry(1.1, 2.2, 5), C.bad);
    inner.rotateZ(-s * 0.5);
    inner.translate(s * 4.45, 38.9, z0 + 0.9);
    parts.push(inner);
    parts.push(box(1.1, 1.3, 0.6, s * 2.3, 35.9, z0 + 5.0, C.ink));
    parts.push(box(0.4, 0.4, 0.3, s * 2.1, 36.2, z0 + 5.35, C.cream));
  }
  // the tail curls off the side of the board
  for (let i = 0; i < 6; i++) {
    const a = i * 0.55;
    parts.push(shape(new THREE.IcosahedronGeometry(0.9 - i * 0.08, 0), C.bad, 16.5 + Math.sin(a) * 2.6, 18 + i * 1.4 - Math.cos(a) * 1.4, z0 + 0.5));
  }
  const m = new THREE.Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
  m.castShadow = true;
  addOutline(m, 2.5);
  root.add(m);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(29, 10.6), new THREE.MeshBasicMaterial({ map: tex }));
  screen.position.set(0, 21, z0 + 1.05);
  root.add(screen);
  return { canvas, tex };
}

function buildStaffRoom(root: THREE.Group) {
  const parts: THREE.BufferGeometry[] = [];
  const z = STAFF_ROOM.z - 1;
  parts.push(box(16, 4.4, 6, 0, 2.2, z, C.cream, C.cream));
  parts.push(box(17, 0.8, 7, 0, 4.8, z, C.home));
  parts.push(box(3, 3.2, 0.3, 0, 1.6, z - 3.1, C.ink));
  parts.push(box(2.4, 1.4, 0.3, -5, 2.6, z - 3.1, C.water));
  parts.push(box(2.4, 1.4, 0.3, 5, 2.6, z - 3.1, C.water));
  const m = new THREE.Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
  m.castShadow = true;
  addOutline(m, 2);
  root.add(m);
}

export function buildStadium(): StadiumBuild {
  const root = new THREE.Group();
  buildGround(root);
  buildField(root);
  const geoms: THREE.BufferGeometry[] = [];
  const seats: Seat[] = [];
  for (const s of SECTIONS) buildSection(s, geoms, seats);
  const bowlMat = toon(0xffffff, { vertexColors: true });
  const bowl = new THREE.Mesh(mergeGeometries(geoms), bowlMat);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  const bowlOutline = addOutline(bowl, 2.5);
  root.add(bowl);

  const kiosks: Kiosk[] = [];
  const wearViz: KioskWearViz[] = [];
  for (const f of FACILITIES) buildKiosk(f.id, f.type, f.side, f.x, f.z, root, kiosks, wearViz);
  const setWear = (facilityId: number, wear: Wear) => {
    const k = kiosks.find((q) => q.id === facilityId);
    const v = wearViz[facilityId];
    if (!k || !v) return;
    k.wear = wear;
    v.tape.visible = wear === 'worn';
    (v.colors.array as Float32Array).set(wear === 'failing' ? v.failing : v.good, 0);
    v.colors.needsUpdate = true;
  };

  const lampMat = new THREE.MeshBasicMaterial({ color: C.concrete });
  buildTowers(root, lampMat);
  const scoreboard = buildScoreboard(root);
  const cannon = buildCannon(root);
  buildStaffRoom(root);

  const tops = SECTIONS.map((s) => {
    const st = standInfo(s.side);
    const [x, z] = toWorld(s.side, (s.a0 + s.a1) / 2, st.depth * 0.55);
    return new THREE.Vector3(x, ROW.baseH + s.rows * ROW.stepH * 0.6, z);
  });

  return {
    root, bowl, bowlMat, bowlOutline, seats, kiosks, scoreboard, lampMat,
    cannonMuzzle: cannon.muzzle, cannonGroup: cannon.grp,
    sectionTop: (id) => tops[id],
    setWear,
  };
}
