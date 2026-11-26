import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../config.ts';
import { toon, box, shape } from './toon.ts';
import { yardToZ } from '../sim/layout.ts';
import type { Sim } from '../sim/sim.ts';

// Offense spots (x, depth behind the ball) and defense spots (x, depth ahead of the ball)
const OFF: [number, number][] = [[-6, 1], [-3, 1], [0, 1], [3, 1], [6, 1], [-14, 1.2], [14, 1.2], [0, 4], [0, 7], [-9, 3], [9, 3]];
const DEF: [number, number][] = [[-5, 1.5], [-1.7, 1.5], [1.7, 1.5], [5, 1.5], [-9, 5], [0, 5], [9, 5], [-15, 7], [15, 7], [-6, 12], [6, 12]];

export class FieldViz {
  players: THREE.InstancedMesh;
  band: THREE.InstancedMesh;
  ball: THREE.Mesh;
  private m = new THREE.Matrix4();
  private celebrate = 0;
  private celebrateTeam: 'home' | 'away' = 'home';

  constructor(root: THREE.Object3D) {
    const g = mergeGeometries([
      box(1.3, 1.6, 0.9, 0, 0.8, 0, 0xffffff),
      shape(new THREE.IcosahedronGeometry(0.62, 0), 0xffffff, 0, 2.05, 0),
    ]);
    g.deleteAttribute('color');
    const mat = toon(0xffffff);
    this.players = new THREE.InstancedMesh(g, mat, 22);
    const c = new THREE.Color();
    for (let i = 0; i < 22; i++) this.players.setColorAt(i, c.setHex(i < 11 ? C.home : C.away));
    this.players.frustumCulled = false;
    root.add(this.players);

    const bg = mergeGeometries([
      box(1.1, 1.4, 0.8, 0, 0.7, 0, C.home, C.home),
      box(0.8, 1.1, 0.8, 0, 1.95, 0, C.cream, C.cream),
      box(0.3, 0.6, 0.3, 0, 2.8, 0, C.gold, C.gold),
    ]);
    this.band = new THREE.InstancedMesh(bg, toon(0xffffff, { vertexColors: true }), 36);
    this.band.frustumCulled = false;
    root.add(this.band);

    this.ball = new THREE.Mesh(shape(new THREE.IcosahedronGeometry(0.7, 0), C.skinB), toon(0xffffff, { vertexColors: true }));
    this.ball.scale.set(1, 0.8, 1.4);
    root.add(this.ball);
  }

  celebrateScore(team: 'home' | 'away') {
    this.celebrate = 2.2;
    this.celebrateTeam = team;
  }

  update(sim: Sim, t: number, dt: number) {
    this.celebrate = Math.max(0, this.celebrate - dt);
    const e = this.m.elements;
    const drive = sim.currentDrive();
    const last = sim.lastDrive();
    const showPlayers = sim.phase !== 'half' && sim.phase !== 'title' && sim.phase !== 'pregame' && sim.phase !== 'relocated';
    let ballY = 50;
    let off: 'home' | 'away' = 'home';
    let running = false;
    if (drive) {
      const k = (sim.playTime - drive.t0) / (drive.t1 - drive.t0);
      // drives advance in bursts: plays then huddles
      const steps = 6;
      const s = Math.floor(k * steps);
      const f = k * steps - s;
      const eased = (s + Math.min(1, f * 2.2)) / steps;
      ballY = drive.y0 + (drive.y1 - drive.y0) * Math.min(1, eased);
      off = drive.team;
      running = f < 0.45;
    } else if (last) {
      ballY = last.result === 'TD' ? (last.team === 'home' ? 100 : 0) : last.y1;
      off = last.team;
    }
    const z = yardToZ(ballY);
    const dirOff = off === 'home' ? 1 : -1; // home offense faces north (-z): "behind" is +z
    for (let i = 0; i < 22; i++) {
      if (!showPlayers) {
        this.m.makeScale(0, 0, 0);
        this.players.setMatrixAt(i, this.m);
        continue;
      }
      const isHome = i < 11;
      const onOffense = (isHome && off === 'home') || (!isHome && off === 'away');
      const spot = onOffense ? OFF[i % 11] : DEF[i % 11];
      const depth = onOffense ? spot[1] * dirOff : -spot[1] * dirOff;
      const jig = running ? Math.sin(t * 9 + i) * 1.3 : 0;
      let y = 0;
      let sy = 1;
      if (this.celebrate > 0 && (isHome ? 'home' : 'away') === this.celebrateTeam) {
        const k = Math.abs(Math.sin(t * 10 + i));
        y = k * 2.2;
        sy = 0.8 + k * 0.4;
      }
      this.m.makeScale(1.5, 1.5 * sy, 1.5);
      e[12] = spot[0] * 1.15 + jig * 0.4;
      e[13] = y;
      e[14] = Math.max(-62, Math.min(62, z + depth * 1.5 + jig * 0.3 * dirOff));
      this.players.setMatrixAt(i, this.m);
    }
    this.players.instanceMatrix.needsUpdate = true;
    this.ball.visible = showPlayers;
    this.ball.position.set(0, 1.0 + (running ? Math.abs(Math.sin(t * 5)) * 1.5 : 0), z);
    this.ball.rotation.y = t * 3;

    // halftime: the house band high-steps down the field
    const half = sim.phase === 'half';
    const ht = half ? 20 - sim.phaseTimeLeft() : 0;
    for (let i = 0; i < 36; i++) {
      if (!half) {
        this.m.makeScale(0, 0, 0);
      } else {
        const col = i % 6, row = Math.floor(i / 6);
        const step = Math.abs(Math.sin(t * 8 + row * 0.6));
        this.m.makeScale(1.5, 1.4 + step * 0.3, 1.5);
        e[12] = -12.5 + col * 5;
        e[13] = step * 0.8;
        e[14] = -55 + ht * 5.2 + row * 4.5 - 22;
      }
      this.band.setMatrixAt(i, this.m);
    }
    this.band.instanceMatrix.needsUpdate = true;
  }
}
