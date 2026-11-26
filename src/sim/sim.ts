// Game-day simulation. Plain TypeScript, no rendering, fixed tick. Testable headless.
import { SECTIONS, FACILITIES, STAFF_ROOM, CANNON, dist, type FacilityType, type FacilityDef, type SectionDef } from './layout.ts';
import { rollGameScript, QUARTER_LEN, PLAY_TIME, pts, type GameScript, type Team, type Drive } from './gameScript.ts';
import { mulberry32, range, weighted, pick, type Rng } from './rng.ts';

export type Phase = 'title' | 'pregame' | 'q1' | 'q2' | 'half' | 'q3' | 'q4' | 'final' | 'relocated';
export type ProblemKind = 'geyser' | 'fire' | 'gulls' | 'foam' | 'cannon' | 'line';
export type Role = 'plumber' | 'chef' | 'security' | 'intern';

export const PREGAME_LEN = 18;
export const HALF_LEN = 20;
export const GAME_LEN = PREGAME_LEN + PLAY_TIME + HALF_LEN;
export const FANS_PER_PARTY = 8;
export const REVENUE_TARGET = 30000;
export const TICK = 1 / 30;

export const SPECIALIST: Record<ProblemKind, Role> = {
  geyser: 'plumber', foam: 'plumber', fire: 'chef', gulls: 'security', cannon: 'security', line: 'intern',
};

export const PROBLEM_TITLE: Record<ProblemKind, string> = {
  geyser: 'BATHROOM GEYSER', fire: 'GRILL FIRE', gulls: 'SEAGULL RAID', foam: 'TAP BLOWOUT',
  cannon: 'HOT DOG CANNON JAMMED', line: 'LINE OUT THE DOOR',
};

const PRICE: Record<FacilityType, number> = { dogs: 90, beer: 120, merch: 260, bath: 0 };
const RATE: Record<FacilityType, number> = { dogs: 0.52, beer: 0.58, merch: 0.38, bath: 0.78 };
const WALK_SPEED = 14;

interface Party {
  sectionId: number;
  facilityId: number;
  state: 'walk' | 'queue' | 'serve' | 'back';
  t: number;
}

export interface Section {
  def: SectionDef;
  cap: number;
  arrival: number;
  fled: number;
  leftEarly: number;
  away: number; // parties currently out of their seats
  acc: number;
}

export interface Facility {
  def: FacilityDef;
  queue: Party[];
  serving: Party | null;
  progress: number;
  boost: number;
  problemId: number | null;
  served: number;
}

export interface Problem {
  id: number;
  kind: ProblemKind;
  facilityId: number | null;
  sectionId: number | null; // cannon target
  x: number;
  z: number;
  age: number;
  staffId: number | null;
  progress: number; // 0..1 while a staffer works it
}

export interface Staff {
  id: number;
  role: Role;
  name: string;
  state: 'bench' | 'run' | 'work' | 'back';
  x: number;
  z: number;
  tx: number;
  tz: number;
  problemId: number | null;
  speed: number;
  workT: number; // seconds left on register duty
  facilityId: number | null;
}

export type SimEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'score'; team: Team; kind: 'TD' | 'FG' }
  | { type: 'problem'; id: number; kind: ProblemKind }
  | { type: 'fixed'; id: number; kind: ProblemKind; x: number; z: number; specialist: boolean }
  | { type: 'assigned'; staffId: number; problemId: number }
  | { type: 'arrived'; staffId: number }
  | { type: 'gaveup'; sectionId: number }
  | { type: 'relocated' }
  | { type: 'final'; stars: number };

const ROLES: { role: Role; name: string; speed: number }[] = [
  { role: 'plumber', name: 'PLUMBER', speed: 46 },
  { role: 'chef', name: 'CHEF', speed: 46 },
  { role: 'security', name: 'SECURITY', speed: 46 },
  { role: 'intern', name: 'INTERN', speed: 64 },
];

export class Sim {
  r: Rng;
  seed: number;
  script: GameScript;
  phase: Phase = 'title';
  time = 0; // seconds since gates opened
  mood = 62;
  revenue = 0;
  excitement = 0.3;
  score = { home: 0, away: 0 };
  sections: Section[];
  facilities: Facility[];
  problems: Problem[] = [];
  staff: Staff[];
  events: SimEvent[] = [];
  stars = 0;
  served = 0;
  gaveUp = 0;
  fixedCount = 0;
  private nextProblemId = 1;
  private spawnT = 9;
  private scoredDrives = 0;

  constructor(seed: number) {
    this.seed = seed;
    this.r = mulberry32(seed * 7919 + 13);
    this.script = rollGameScript(seed);
    this.sections = SECTIONS.map((def) => ({
      def, cap: def.rows * def.seatsPerRow, arrival: 0.12, fled: 0, leftEarly: 0, away: 0, acc: this.r(),
    }));
    this.facilities = FACILITIES.map((def) => ({
      def, queue: [], serving: null, progress: 0, boost: 0, problemId: null, served: 0,
    }));
    this.staff = ROLES.map((r, id) => ({
      id, role: r.role, name: r.name, state: 'bench', x: STAFF_ROOM.x, z: STAFF_ROOM.z,
      tx: STAFF_ROOM.x, tz: STAFF_ROOM.z, problemId: null, speed: r.speed, workT: 0, facilityId: null,
    }));
  }

  start() {
    this.phase = 'pregame';
    this.events.push({ type: 'phase', phase: 'pregame' });
  }

  // ---- derived values ----
  get playTime(): number {
    const t = this.time - PREGAME_LEN;
    if (t <= 0) return 0;
    if (t < QUARTER_LEN * 2) return t;
    if (t < QUARTER_LEN * 2 + HALF_LEN) return QUARTER_LEN * 2;
    return Math.min(PLAY_TIME, t - HALF_LEN);
  }

  phaseAt(time: number): Phase {
    if (time < PREGAME_LEN) return 'pregame';
    const t = time - PREGAME_LEN;
    if (t < QUARTER_LEN) return 'q1';
    if (t < QUARTER_LEN * 2) return 'q2';
    if (t < QUARTER_LEN * 2 + HALF_LEN) return 'half';
    if (t < QUARTER_LEN * 3 + HALF_LEN) return 'q3';
    if (t < QUARTER_LEN * 4 + HALF_LEN) return 'q4';
    return 'final';
  }

  get quarterClock(): number {
    // seconds of "15:00" game clock left in the current quarter
    const pt = this.playTime;
    const inQ = pt - Math.min(3, Math.floor(pt / QUARTER_LEN)) * QUARTER_LEN;
    if (this.phase === 'half' || this.phase === 'final') return 0;
    if (this.phase === 'pregame') return 900;
    return Math.max(0, 900 * (1 - inQ / QUARTER_LEN));
  }

  phaseTimeLeft(): number {
    if (this.phase === 'pregame') return PREGAME_LEN - this.time;
    if (this.phase === 'half') return PREGAME_LEN + QUARTER_LEN * 2 + HALF_LEN - this.time;
    return 0;
  }

  get diff() {
    return this.score.home - this.score.away;
  }

  get closeQ4() {
    return this.phase === 'q4' && Math.abs(this.diff) <= 8;
  }

  get blowout() {
    return (this.phase === 'q4' || this.phase === 'q3') && Math.abs(this.diff) >= 17;
  }

  currentDrive(): Drive | null {
    if (this.phase === 'pregame' || this.phase === 'half' || this.phase === 'title') return null;
    const pt = this.playTime;
    for (const d of this.script.drives) if (pt >= d.t0 && pt < d.t1) return d;
    return null;
  }

  lastDrive(): Drive | null {
    const pt = this.playTime;
    let last: Drive | null = null;
    for (const d of this.script.drives) if (d.t1 <= pt) last = d;
    return last;
  }

  presentFans(s: Section): number {
    return Math.max(0, s.cap * s.arrival * (1 - s.leftEarly) - s.away * FANS_PER_PARTY - s.fled);
  }

  facilityDown(f: Facility): boolean {
    if (f.problemId == null) return false;
    const p = this.problems.find((p) => p.id === f.problemId);
    return !!p && p.kind !== 'line';
  }

  // ---- player action ----
  canAssign(staffId: number): boolean {
    const s = this.staff[staffId];
    return !!s && (s.state === 'bench' || s.state === 'back');
  }

  assign(staffId: number, problemId: number): boolean {
    const s = this.staff[staffId];
    const p = this.problems.find((p) => p.id === problemId);
    if (!s || !p || p.staffId != null || !this.canAssign(staffId)) return false;
    if (this.phase === 'final' || this.phase === 'relocated') return false;
    p.staffId = s.id;
    s.problemId = p.id;
    s.state = 'run';
    s.tx = p.x;
    s.tz = p.z;
    this.events.push({ type: 'assigned', staffId, problemId });
    return true;
  }

  // ---- tick ----
  tick(dt = TICK) {
    if (this.phase === 'title' || this.phase === 'final' || this.phase === 'relocated') return;
    this.time += dt;
    const ph = this.phaseAt(this.time);
    if (ph !== this.phase) {
      this.phase = ph;
      this.events.push({ type: 'phase', phase: ph });
      if (ph === 'final') return this.finish();
    }
    this.tickScore();
    this.tickSections(dt);
    this.tickFacilities(dt);
    this.tickProblems(dt);
    this.tickStaff(dt);
    this.excitement = Math.max(this.closeQ4 ? 0.6 : 0.3, this.excitement - dt * 0.12);
    this.mood = Math.max(0, Math.min(100, this.mood));
    if (this.mood <= 0) {
      this.phase = 'relocated';
      this.events.push({ type: 'relocated' });
    }
  }

  private finish() {
    let stars = 1;
    if (this.mood >= 45) stars++;
    if (this.mood >= 70 && this.revenue >= REVENUE_TARGET) stars++;
    this.stars = stars;
    this.events.push({ type: 'final', stars });
  }

  private tickScore() {
    const pt = this.playTime;
    const done = this.script.drives.filter((d) => d.t1 <= pt);
    while (this.scoredDrives < done.length) {
      const d = done[this.scoredDrives++];
      const p = pts(d.result);
      if (!p) continue;
      this.score[d.team] += p;
      const kind = d.result as 'TD' | 'FG';
      this.events.push({ type: 'score', team: d.team, kind });
      if (d.team === 'home') {
        this.gain(kind === 'TD' ? 6 : 3);
        this.excitement = 1;
      } else {
        this.mood -= kind === 'TD' ? 6 : 3;
        this.excitement = Math.max(this.excitement, 0.55);
      }
    }
  }

  private demandMult(): number {
    switch (this.phase) {
      case 'pregame': return this.time > 5 ? 1.15 : 0.3;
      case 'q1': return 0.9;
      case 'q2': return 1.05;
      case 'half': return 4.2;
      case 'q3': return 1.0;
      case 'q4': return this.closeQ4 ? 0.35 : this.blowout ? 0.6 : 0.9;
      default: return 0;
    }
  }

  private tickSections(dt: number) {
    const mult = this.demandMult();
    const cannon = this.problems.find((p) => p.kind === 'cannon');
    for (const s of this.sections) {
      s.arrival = this.phase === 'pregame' ? Math.min(0.97, 0.12 + 0.85 * (this.time / (PREGAME_LEN * 0.85))) : 0.97;
      if (cannon && cannon.sectionId === s.def.id) s.fled = Math.min(s.cap * 0.6, s.fled + 7 * dt);
      else s.fled = Math.max(0, s.fled - 4 * dt);
      if (this.blowout && this.phase === 'q4') {
        const losing = s.def.team === 'home' ? this.diff < 0 : this.diff > 0;
        s.leftEarly = Math.min(losing ? 0.6 : 0.35, s.leftEarly + (losing ? 0.012 : 0.006) * dt);
      }
      const frac = this.presentFans(s) / s.cap;
      s.acc += 0.21 * mult * frac * dt * (0.85 + this.r() * 0.3);
      while (s.acc >= 1) {
        s.acc -= 1;
        this.spawnParty(s);
      }
    }
  }

  private spawnParty(s: Section) {
    const type = weighted<FacilityType>(this.r, { bath: 0.35, dogs: 0.27, beer: 0.28, merch: 0.1 });
    let best: Facility | null = null;
    let bestCost = Infinity;
    for (const f of this.facilities) {
      if (f.def.type !== type || this.facilityDown(f)) continue;
      const walk = dist(s.def.cx, s.def.cz, f.def.x, f.def.z) / WALK_SPEED;
      const wait = (f.queue.length + (f.serving ? 1 : 0)) / RATE[type];
      const cost = walk + wait;
      if (cost < bestCost) {
        bestCost = cost;
        best = f;
      }
    }
    if (!best) {
      this.mood -= 0.35;
      this.gaveUp++;
      this.events.push({ type: 'gaveup', sectionId: s.def.id });
      return;
    }
    const walk = Math.min(9, dist(s.def.cx, s.def.cz, best.def.x, best.def.z) / WALK_SPEED);
    s.away++;
    const party: Party = { sectionId: s.def.id, facilityId: best.def.id, state: 'walk', t: walk };
    this.walking.push(party);
  }

  private walking: Party[] = [];

  private tickFacilities(dt: number) {
    // walkers
    for (let i = this.walking.length - 1; i >= 0; i--) {
      const p = this.walking[i];
      p.t -= dt;
      if (p.t > 0) continue;
      this.walking.splice(i, 1);
      if (p.state === 'walk') {
        p.state = 'queue';
        this.facilities[p.facilityId].queue.push(p);
      } else {
        this.sections[p.sectionId].away = Math.max(0, this.sections[p.sectionId].away - 1);
      }
    }
    for (const f of this.facilities) {
      f.boost = Math.max(0, f.boost - dt);
      const over = Math.max(0, f.queue.length - 5);
      this.mood -= 0.03 * over * dt;
      if (this.facilityDown(f)) continue;
      if (!f.serving && f.queue.length) {
        f.serving = f.queue.shift()!;
        f.serving.state = 'serve';
        f.progress = 0;
      }
      if (f.serving) {
        f.progress += dt * RATE[f.def.type] * (f.boost > 0 ? 2.4 : 1);
        if (f.progress >= 1) {
          const p = f.serving;
          f.serving = null;
          f.served++;
          this.served++;
          this.revenue += PRICE[f.def.type];
          const s = this.sections[p.sectionId];
          p.state = 'back';
          p.t = Math.min(9, dist(s.def.cx, s.def.cz, f.def.x, f.def.z) / WALK_SPEED);
          this.walking.push(p);
        }
      }
      // line trouble
      if (f.problemId == null && f.queue.length >= 8) this.addProblem('line', f);
    }
  }

  private addProblem(kind: ProblemKind, f: Facility | null, sectionId: number | null = null) {
    const p: Problem = {
      id: this.nextProblemId++, kind, facilityId: f ? f.def.id : null, sectionId,
      x: f ? f.def.x : CANNON.x, z: f ? f.def.z : CANNON.z, age: 0, staffId: null, progress: 0,
    };
    this.problems.push(p);
    if (f) f.problemId = p.id;
    this.events.push({ type: 'problem', id: p.id, kind });
    return p;
  }

  private spawnProblem() {
    const spectacles = this.problems.filter((p) => p.kind !== 'line');
    const max = this.phase === 'half' ? 4 : 3;
    if (spectacles.length >= max) return;
    for (let tries = 0; tries < 6; tries++) {
      const kind = weighted<Exclude<ProblemKind, 'line'>>(this.r, { geyser: 0.24, fire: 0.22, gulls: 0.2, foam: 0.16, cannon: 0.18 });
      if (kind === 'cannon') {
        if (this.problems.some((p) => p.kind === 'cannon')) continue;
        const target = pick(this.r, this.sections.filter((s) => s.def.team === 'home' && s.def.side !== 'west'));
        this.addProblem('cannon', null, target.def.id);
        return;
      }
      const types: FacilityType[] = kind === 'geyser' ? ['bath'] : kind === 'fire' ? ['dogs'] : kind === 'foam' ? ['beer'] : ['dogs', 'beer'];
      const options = this.facilities.filter((f) => types.includes(f.def.type) && f.problemId == null);
      if (!options.length) continue;
      this.addProblem(kind, pick(this.r, options));
      return;
    }
  }

  private tickProblems(dt: number) {
    if (this.phase !== 'final') {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.spawnProblem();
        this.spawnT = this.phase === 'half' ? range(this.r, 4.5, 7) : this.phase === 'q4' ? range(this.r, 8, 11.5) : range(this.r, 9, 13.5);
      }
    }
    for (let i = this.problems.length - 1; i >= 0; i--) {
      const p = this.problems[i];
      p.age += dt;
      if (p.kind !== 'line') this.mood -= Math.min(1.3, 0.24 * (1 + p.age / 25)) * dt;
      if (p.kind === 'line' && p.staffId == null) {
        const f = this.facilities[p.facilityId!];
        if (f.queue.length <= 3) this.removeProblem(p);
      }
    }
  }

  private removeProblem(p: Problem) {
    this.problems = this.problems.filter((q) => q !== p);
    if (p.facilityId != null && this.facilities[p.facilityId].problemId === p.id) this.facilities[p.facilityId].problemId = null;
  }

  private fixTime(s: Staff, p: Problem) {
    if (SPECIALIST[p.kind] === s.role) return 2.0;
    return s.role === 'intern' ? 6.0 : 5.0;
  }

  private tickStaff(dt: number) {
    for (const s of this.staff) {
      if (s.state === 'run' || s.state === 'back') {
        const dx = s.tx - s.x, dz = s.tz - s.z;
        const d = Math.hypot(dx, dz);
        const step = s.speed * dt;
        if (d <= step) {
          s.x = s.tx;
          s.z = s.tz;
          if (s.state === 'run') {
            s.state = 'work';
            this.events.push({ type: 'arrived', staffId: s.id });
            const p = this.problems.find((p) => p.id === s.problemId);
            if (p && p.kind === 'line') {
              const f = this.facilities[p.facilityId!];
              s.workT = s.role === 'intern' ? 12 : 8;
              s.facilityId = f.def.id;
              f.boost = s.workT;
              this.resolve(p, s);
            }
          } else {
            s.state = 'bench';
          }
        } else {
          s.x += (dx / d) * step;
          s.z += (dz / d) * step;
        }
      } else if (s.state === 'work') {
        if (s.problemId != null) {
          const p = this.problems.find((p) => p.id === s.problemId);
          if (!p) {
            this.sendBack(s);
            continue;
          }
          p.progress += dt / this.fixTime(s, p);
          if (p.progress >= 1) {
            this.resolve(p, s);
            this.sendBack(s);
          }
        } else {
          s.workT -= dt;
          if (s.workT <= 0) this.sendBack(s);
        }
      }
    }
  }

  // Gains shrink as the crowd gets happier, so mood can't pin at 100.
  private gain(n: number) {
    this.mood += n * (this.mood > 75 ? 0.4 : this.mood > 60 ? 0.7 : 1);
  }

  private resolve(p: Problem, s: Staff) {
    this.removeProblem(p);
    this.fixedCount++;
    const specialist = SPECIALIST[p.kind] === s.role;
    this.gain(p.kind === 'line' ? 2 : 3);
    s.problemId = null;
    this.events.push({ type: 'fixed', id: p.id, kind: p.kind, x: p.x, z: p.z, specialist });
  }

  private sendBack(s: Staff) {
    s.state = 'back';
    s.problemId = null;
    s.facilityId = null;
    s.tx = STAFF_ROOM.x;
    s.tz = STAFF_ROOM.z;
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // For the renderer: queue length per facility and walkers heading there.
  queueLen(fid: number) {
    const f = this.facilities[fid];
    return f.queue.length + (f.serving ? 1 : 0);
  }
}

// A decent player, for headless balancing and the ?bot=1 verification run.
export function botAct(sim: Sim, lazy = false) {
  if (lazy) return;
  const open = sim.problems.filter((p) => p.staffId == null).sort((a, b) => b.age - a.age);
  for (const p of open) {
    const avail = sim.staff.filter((s) => sim.canAssign(s.id));
    if (!avail.length) return;
    const spec = avail.find((s) => s.role === SPECIALIST[p.kind]);
    const pick2 = spec ?? (p.kind === 'line' ? avail[0] : avail.find((s) => s.role !== 'intern') ?? avail[0]);
    if (p.age < 1.2) continue; // human reaction time
    sim.assign(pick2.id, p.id);
  }
}
