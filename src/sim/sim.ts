// Game-day simulation. Plain TypeScript, no rendering, fixed tick. Testable headless.
import { SECTIONS, FACILITIES, CANNON, dist, type FacilityType, type FacilityDef, type SectionDef } from './layout.ts';
import { rollGameScript, QUARTER_LEN, PLAY_TIME, pts, type GameScript, type Team, type Drive } from './gameScript.ts';
import { KIND_OF, FACILITY_KINDS, type ProblemKind, type Size } from './kinds.ts';
import { mulberry32, range, weighted, pick, type Rng } from './rng.ts';
import { makeStaff, resetForGame, runSpeed, fixSeconds, bankXp, type StaffMember, type Level } from './staff.ts';
import { CLUTCH, canClutch, clutchOdds } from './clutch.ts';
import {
  hesitation, moodBonus, refixChance, addQuirk, earnOnFix, earnOnArrive, earnAtPhaseEnd, marathonerOf, type FixContext, type QuirkId,
} from './quirks.ts';
import { POSTS, postById, nearestPost, standingSpot, type Post } from './posts.ts';
import { cloneInfra, troubleRate, bigChance, type Infra } from './infra.ts';
import { presetById, type Preset } from './presets.ts';

export type Phase = 'title' | 'pregame' | 'q1' | 'q2' | 'half' | 'q3' | 'q4' | 'final' | 'relocated';
export type { ProblemKind };

export const PREGAME_LEN = 18;
export const HALF_LEN = 20;
export const GAME_LEN = PREGAME_LEN + PLAY_TIME + HALF_LEN;
export const FANS_PER_PARTY = 8;
export const REVENUE_TARGET = 30000;
export const TICK = 1 / 30;
export const ESCALATE_S = 12; // small trouble left alone turns big after this long
export interface FixMood { small: number; big: number; line: number }
/** Mood a fix pays: game 1's table. Later season games pay less (SEASON.fixMood). */
export const DEFAULT_FIX_MOOD: FixMood = { small: 3, big: 3, line: 2 };
export function fixMoodFor(kind: ProblemKind, size: Size, fm: FixMood): number {
  return kind === 'line' ? fm.line : size === 'big' ? fm.big : fm.small;
}
export const LINE_WORK_S = 10; // seconds on the register after clearing a line

const PLAY_PHASES: readonly Phase[] = ['pregame', 'q1', 'q2', 'half', 'q3', 'q4'];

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
  bigSeen: boolean; // any problem here has been big this game (spawned big or escalated)
}

export interface Problem {
  id: number;
  kind: ProblemKind;
  size: Size;
  escalateIn: number; // seconds until unassigned small trouble turns big
  facilityId: number | null;
  sectionId: number | null; // cannon target
  x: number;
  z: number;
  age: number;
  staffId: number | null;
  progress: number; // 0..1 while a staffer works it
}

export type Highlight = { type: 'quirk'; staffId: number; quirk: QuirkId } | { type: 'clutch'; staffId: number };

export type SimEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'score'; team: Team; kind: 'TD' | 'FG' }
  | { type: 'problem'; id: number; kind: ProblemKind }
  | { type: 'escalated'; id: number }
  | { type: 'fixed'; id: number; kind: ProblemKind; size: Size; staffId: number; x: number; z: number; specialist: boolean }
  | { type: 'assigned'; staffId: number; problemId: number; loud: boolean }
  | { type: 'arrived'; staffId: number }
  | { type: 'moved'; staffId: number; postId: string }
  | { type: 'quirk'; staffId: number; quirk: QuirkId }
  | { type: 'clutch'; staffId: number; level: Level }
  | { type: 'gaveup'; sectionId: number }
  | { type: 'relocated' }
  | { type: 'final'; stars: number };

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
  staff: StaffMember[] = [];
  infra: Infra;
  pressure: number;
  crowd: number;
  fixMood: FixMood;
  events: SimEvent[] = [];
  stars = 0;
  served = 0;
  gaveUp = 0;
  fixedCount = 0;
  private nextProblemId = 1;
  private cannonT = 0;
  private scoredDrives = 0;
  private lastHomeTD = -Infinity; // sim time of the last home touchdown
  private spot: number[] = []; // standing-spot index each staffer holds at its post
  /** The staffer whose clutch level-up fired this game; at most one per game. */
  clutchHero: number | null = null;
  /** Earned quirks and the clutch this game, for the season's story lines. */
  highlights: Highlight[] = [];
  /** Test-only: used instead of this.r() for the clutch roll when set. */
  debugClutchRoll?: number;
  // A clutch that won its roll and fires at half progress; only counts while that staffer is still on that problem.
  private clutchPending: { staffId: number; problemId: number } | null = null;
  /** Test-only: overrides refixChance(quirks) for the Speed Demon refix roll when set. */
  debugRefixChance?: number;

  constructor(seed: number, opts: { preset?: Preset; crew?: StaffMember[]; infra?: Infra; mood?: number; pressure?: number; crowd?: number; fixMood?: FixMood } = {}) {
    this.seed = seed;
    this.r = mulberry32(seed * 7919 + 13);
    this.script = rollGameScript(seed);
    this.sections = SECTIONS.map((def) => ({
      def, cap: def.rows * def.seatsPerRow, arrival: 0.12, fled: 0, leftEarly: 0, away: 0, acc: this.r(),
    }));
    this.facilities = FACILITIES.map((def) => ({
      def, queue: [], serving: null, progress: 0, boost: 0, problemId: null, served: 0, bigSeen: false,
    }));
    // PRESETS are shared module state: copy what we take.
    const preset = opts.preset ?? presetById('rookies');
    this.pressure = opts.pressure ?? 1;
    this.cannonT = range(this.r, 40, 60);
    this.crowd = opts.crowd ?? 1;
    this.fixMood = opts.fixMood ?? DEFAULT_FIX_MOOD;
    this.mood = opts.mood ?? 62;
    this.infra = cloneInfra(opts.infra ?? preset.infra);
    const people = opts.crew
      ? opts.crew.map((m, id) => { resetForGame(m, id); return m; })
      : preset.crew.map((c, id) => makeStaff(id, { ...c, xp: c.xp && { ...c.xp }, quirks: c.quirks && [...c.quirks] }));
    people.forEach((m) => {
      this.staff.push(m);
      this.claimSpot(m, postById(m.postId));
      m.x = m.tx;
      m.z = m.tz;
    });
  }

  start() {
    for (const s of this.staff) {
      s.game.halfFixes = 0;
      s.game.distance = 0;
      s.game.closeQ4Posted = 0;
    }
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

  private get inPlay(): boolean {
    return PLAY_PHASES.includes(this.phase);
  }

  private fixCtx(): FixContext {
    return { phase: this.phase, closeQ4: this.closeQ4 };
  }

  // ---- player commands ----
  /** Title screen only: teleport a staffer to a post's next free standing spot. */
  setPost(staffId: number, postId: string): boolean {
    const s = this.staff[staffId];
    const post = POSTS.find((p) => p.id === postId);
    if (!s || !post || this.phase !== 'title') return false;
    this.claimSpot(s, post);
    s.x = s.tx;
    s.z = s.tz;
    s.state = 'posted';
    return true;
  }

  /** During play: walk an idle (posted or moving) staffer to a post. */
  moveTo(staffId: number, postId: string): boolean {
    const s = this.staff[staffId];
    const post = POSTS.find((p) => p.id === postId);
    if (!s || !post || !this.canAssign(staffId)) return false;
    this.claimSpot(s, post);
    s.state = 'move';
    this.events.push({ type: 'moved', staffId, postId });
    return true;
  }

  canAssign(staffId: number): boolean {
    const s = this.staff[staffId];
    return !!s && (s.state === 'posted' || s.state === 'move') && this.inPlay;
  }

  assign(staffId: number, problemId: number): boolean {
    const s = this.staff[staffId];
    const p = this.problems.find((p) => p.id === problemId);
    if (!s || !p || p.staffId != null || !this.canAssign(staffId)) return false;
    p.staffId = s.id;
    s.problemId = p.id;
    s.state = 'run'; // stands still until hesitate counts down, then runs
    s.hesitate = hesitation(s.quirks, KIND_OF[p.kind], this.fixCtx());
    s.tx = p.x;
    s.tz = p.z;
    this.events.push({ type: 'assigned', staffId, problemId, loud: s.quirks.includes('loudmouth') });
    return true;
  }

  /** Seconds until this staffer would have the problem fixed: run + hesitation + fix. Lines clear on arrival. */
  etaTo(staffId: number, problemId: number): number {
    const s = this.staff[staffId];
    const p = this.problems.find((q) => q.id === problemId);
    if (!s || !p) return Infinity;
    const kind = KIND_OF[p.kind];
    const ctx = this.fixCtx();
    const fix = p.kind === 'line' ? 0 : fixSeconds(s, kind, p.size, ctx);
    return dist(s.x, s.z, p.x, p.z) / runSpeed(s) + hesitation(s.quirks, kind, ctx) + fix;
  }

  // The lowest standing-spot index at the post that no other staffer posted there holds.
  private claimSpot(s: StaffMember, post: Post) {
    const taken = new Set(this.staff.filter((o) => o !== s && o.postId === post.id).map((o) => this.spot[o.id]));
    let i = 0;
    while (taken.has(i)) i++;
    s.postId = post.id;
    this.spot[s.id] = i;
    const at = standingSpot(post, i);
    s.tx = at.x;
    s.tz = at.z;
  }

  // ---- test-only hooks: never called by game code ----
  /** Test-only: hand-place trouble. A cannon targets the facility's section. */
  debugAddProblem(kind: ProblemKind, facilityId: number, size: Size): Problem {
    if (this.facilities[facilityId].problemId != null) throw new Error(`facility ${facilityId} already has trouble`);
    if (kind === 'cannon') return this.addProblem('cannon', null, FACILITIES[facilityId].sectionId, size);
    return this.addProblem(kind, this.facilities[facilityId], null, size);
  }

  /** Test-only: remove trouble with no fix, no xp. */
  debugResolve(problemId: number) {
    const p = this.problems.find((q) => q.id === problemId);
    if (p) this.removeProblem(p);
  }

  // ---- tick ----
  tick(dt = TICK) {
    if (!this.inPlay) return;
    this.time += dt;
    const ph = this.phaseAt(this.time);
    if (ph !== this.phase) {
      const ended = this.phase;
      const wasCloseQ4 = this.closeQ4; // read before the phase flips
      this.phase = ph;
      this.events.push({ type: 'phase', phase: ph });
      if (ended === 'half' || ended === 'q4') this.phaseEnded(ended, wasCloseQ4);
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

  private phaseEnded(ended: Phase, closeQ4: boolean) {
    for (const s of this.staff) this.quirk(s, earnAtPhaseEnd(s, ended, { closeQ4, roll: this.r() }));
  }

  private finish() {
    const m = marathonerOf(this.staff);
    if (m != null && addQuirk(this.staff[m], 'marathoner')) this.quirk(this.staff[m], 'marathoner');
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
        if (kind === 'TD') this.lastHomeTD = this.time;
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
      s.acc += 0.21 * this.crowd * mult * frac * dt * (0.85 + this.r() * 0.3);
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

  // Small trouble starts a countdown to big; lines and big trouble never escalate.
  private addProblem(kind: ProblemKind, f: Facility | null, sectionId: number | null = null, size: Size = 'big') {
    const p: Problem = {
      id: this.nextProblemId++, kind, size, escalateIn: size === 'small' ? ESCALATE_S : 0,
      facilityId: f ? f.def.id : null, sectionId,
      x: f ? f.def.x : CANNON.x, z: f ? f.def.z : CANNON.z, age: 0, staffId: null, progress: 0,
    };
    this.problems.push(p);
    if (f) {
      f.problemId = p.id;
      if (size === 'big') f.bigSeen = true;
    }
    this.events.push({ type: 'problem', id: p.id, kind });
    return p;
  }

  private spectacleCount(): number {
    return this.problems.filter((p) => p.kind !== 'line').length;
  }

  private spectacleCap(): number {
    return this.phase === 'half' ? 4 : 3;
  }

  // Each stand without trouble rolls each of its kinds; level, wear and phase set the odds.
  private spawnStandTrouble(dt: number) {
    // Start the scan at a random stand so the spectacle cap doesn't always favor the early ones.
    const n = this.facilities.length;
    const start = Math.floor(this.r() * n);
    for (let k = 0; k < n; k++) {
      const f = this.facilities[(start + k) % n];
      for (const kind of FACILITY_KINDS[f.def.type]) {
        if (f.problemId != null) break;
        if (this.spectacleCount() >= this.spectacleCap()) return;
        const rate = troubleRate(this.infra, f.def.id, kind, this.phase, this.pressure);
        if (rate <= 0 || this.r() >= rate * dt) continue;
        this.addProblem(kind, f, null, this.r() < bigChance(this.infra, f.def.id) ? 'big' : 'small');
      }
    }
  }

  // The hot dog cannon is a wildcard: its own timer, blind to infra, always starts small.
  private spawnCannon(dt: number) {
    this.cannonT -= dt;
    if (this.cannonT > 0) return;
    this.cannonT = range(this.r, 40, 60);
    if (this.pressure <= 0 || this.problems.some((p) => p.kind === 'cannon')) return;
    if (this.spectacleCount() >= this.spectacleCap()) return;
    const target = pick(this.r, this.sections.filter((s) => s.def.team === 'home' && s.def.side !== 'west'));
    this.addProblem('cannon', null, target.def.id, 'small');
  }

  private tickProblems(dt: number) {
    if (this.phase !== 'final') {
      this.spawnStandTrouble(dt);
      this.spawnCannon(dt);
    }
    for (let i = this.problems.length - 1; i >= 0; i--) {
      const p = this.problems[i];
      p.age += dt;
      if (p.kind !== 'line') {
        this.mood -= (p.size === 'small' ? 0.08 : Math.min(1.3, 0.24 * (1 + p.age / 25))) * dt;
      }
      if (p.size === 'small' && p.kind !== 'line' && p.staffId == null) {
        p.escalateIn -= dt;
        if (p.escalateIn <= 0) {
          p.escalateIn = 0;
          p.size = 'big';
          if (p.facilityId != null) this.facilities[p.facilityId].bigSeen = true;
          this.events.push({ type: 'escalated', id: p.id });
        }
      }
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

  private tickStaff(dt: number) {
    const close = this.closeQ4;
    for (const s of this.staff) {
      switch (s.state) {
        case 'posted':
          if (close && postById(s.postId).kind === 'stand') s.game.closeQ4Posted += dt;
          break;
        case 'move':
          if (this.step(s, dt)) s.state = 'posted';
          break;
        case 'run': {
          const p = this.problemOf(s);
          if (!p) { // trouble vanished on the way (test hook): post up where we are
            this.repost(s, s.x, s.z);
            break;
          }
          const wait = Math.min(s.hesitate, dt);
          s.hesitate -= wait;
          if (dt - wait > 0 && this.step(s, dt - wait)) this.arrive(s, p);
          break;
        }
        case 'work':
          this.tickWork(s, dt);
          break;
      }
    }
  }

  // Moves toward (tx, tz) at run speed. True on arrival.
  private step(s: StaffMember, dt: number): boolean {
    const dx = s.tx - s.x, dz = s.tz - s.z;
    const d = Math.hypot(dx, dz);
    const max = runSpeed(s) * dt;
    if (d <= max) {
      s.x = s.tx;
      s.z = s.tz;
      s.game.distance += d;
      return true;
    }
    s.x += (dx / d) * max;
    s.z += (dz / d) * max;
    s.game.distance += max;
    return false;
  }

  private problemOf(s: StaffMember): Problem | undefined {
    return s.problemId == null ? undefined : this.problems.find((p) => p.id === s.problemId);
  }

  private arrive(s: StaffMember, p: Problem) {
    s.state = 'work';
    this.events.push({ type: 'arrived', staffId: s.id });
    this.quirk(s, earnOnArrive(s, { kind: KIND_OF[p.kind], size: p.size, age: p.age }));
    if (p.kind !== 'line') this.rollClutch(s, p);
    if (p.kind === 'line') {
      const f = this.facilities[p.facilityId!];
      s.workT = LINE_WORK_S;
      s.facilityId = f.def.id;
      f.boost = LINE_WORK_S;
      bankXp(s, 'service', 1);
      this.resolve(p, s);
    }
  }

  private tickWork(s: StaffMember, dt: number) {
    if (s.problemId == null) { // on the register after clearing a line
      s.workT -= dt;
      if (s.workT <= 0) {
        s.facilityId = null;
        this.repost(s, s.x, s.z);
      }
      return;
    }
    const p = this.problemOf(s);
    if (!p) {
      this.repost(s, s.x, s.z);
      return;
    }
    p.progress += dt / fixSeconds(s, KIND_OF[p.kind], p.size, this.fixCtx());
    const c = this.clutchPending;
    if (c && c.staffId === s.id && c.problemId === p.id && p.progress >= CLUTCH.at) {
      this.clutchPending = null;
      this.clutchHero = s.id;
      s.lv = (s.lv + 1) as Level; // one level, no specialty; the rest of this fix runs at the new speed
      this.events.push({ type: 'clutch', staffId: s.id, level: s.lv });
      this.highlights.push({ type: 'clutch', staffId: s.id });
    }
    if (p.progress >= 1) {
      this.resolve(p, s);
      this.repost(s, p.x, p.z);
    }
  }

  // One roll when a fix starts. The odds climb as the crowd sinks; the rng is only drawn when he's eligible.
  private rollClutch(s: StaffMember, p: Problem) {
    const c = this.clutchPending;
    const live = !!c && this.staff[c.staffId].problemId === c.problemId;
    if (this.clutchHero != null || live || !canClutch(s, p.size, this.mood)) return;
    const roll = this.debugClutchRoll ?? this.r();
    if (roll < clutchOdds(this.mood)) this.clutchPending = { staffId: s.id, problemId: p.id };
  }

  // After a job: the nearest post becomes theirs and they walk to its next free spot. No staff-room trip.
  private repost(s: StaffMember, x: number, z: number) {
    s.problemId = null;
    s.hesitate = 0;
    this.claimSpot(s, nearestPost(x, z, true)); // never the staff room
    s.state = 'move';
  }

  // Gains shrink as the crowd gets happier, so mood can't pin at 100.
  private gain(n: number) {
    this.mood += n * (this.mood > 75 ? 0.4 : this.mood > 60 ? 0.7 : 1);
  }

  private resolve(p: Problem, s: StaffMember) {
    this.removeProblem(p);
    this.fixedCount++;
    const kind = KIND_OF[p.kind];
    const specialist = s.specialties.includes(kind);
    this.gain(fixMoodFor(p.kind, p.size, this.fixMood) + moodBonus(s.quirks));
    if (this.phase === 'half') s.game.halfFixes++;
    s.problemId = null;
    this.events.push({ type: 'fixed', id: p.id, kind: p.kind, size: p.size, staffId: s.id, x: p.x, z: p.z, specialist });
    if (p.kind !== 'line') bankXp(s, kind, p.size === 'small' ? 1 : 3); // lines pay on arrival; xp banks until between games
    this.quirk(s, earnOnFix(s, { kind, size: p.size, secondsSinceHomeTD: this.time - this.lastHomeTD }));
    // Speed Demon: sometimes the rush leaves a little mess behind, but never a second problem at one stand.
    const refix = this.debugRefixChance ?? refixChance(s.quirks);
    if (p.facilityId != null && p.kind !== 'line' && refix > 0 && this.r() < refix) {
      const f = this.facilities[p.facilityId];
      if (f.problemId == null) this.addProblem(p.kind, f, null, 'small');
    }
  }

  private quirk(s: StaffMember, q: QuirkId | null) {
    if (!q) return;
    this.events.push({ type: 'quirk', staffId: s.id, quirk: q });
    this.highlights.push({ type: 'quirk', staffId: s.id, quirk: q });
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
