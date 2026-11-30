import '@fontsource/lilita-one/latin-400.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { C, hex, TEAM, RELOCATION_CITIES } from './config.ts';
import { botAct, type Strategy } from './sim/bots.ts';
import { Sim, TICK, type SimEvent, type Problem } from './sim/sim.ts';
import { SECTIONS, FACILITIES, STAFF_ROOM } from './sim/layout.ts';
import { PRESETS, type Preset } from './sim/presets.ts';
import { newSeason, gameSim, endGame, SEASON, type Season, type GameReport } from './sim/season.ts';
import {
  openBreak, closeBreak, addOrder, cancelOrder, release, canRelease, whyNot, available, orderCost, projectedWear,
  type Break, type Order, type Refusal,
} from './sim/break.ts';
import type { Wear } from './sim/infra.ts';
import type { StaffMember } from './sim/staff.ts';
import { TITLE, type System, type XpKind } from './sim/kinds.ts';
import { QUIRKS } from './sim/quirks.ts';
import { buildStadium, groundMat } from './render/stadium.ts';
import { Crowd } from './render/crowd.ts';
import { FieldViz } from './render/field.ts';
import { StaffViz } from './render/staffViz.ts';
import { Fx } from './render/fx.ts';
import { PostMarkers, type PostScreen } from './render/posts.ts';
import { toon, addOutline, outlineUniforms, rimUniform } from './render/toon.ts';
import { Hud, TRAIN_KINDS, type BreakHit, type BreakPanel, type BreakView, type Screen, type Tag } from './ui/hud.ts';
import { REFUSAL_WORD, BREAK_EXT, fitStage } from './ui/breakLayout.ts';
import { retarget, startDrag, ownsPointer, type DragState, type DropScene } from './ui/drop.ts';
import { TapGate, viewKey, SETTLE_MS } from './ui/tapGate.ts';
import { GameAudio } from './audio/audio.ts';

// ---- debug / verification params ----
const params = new URLSearchParams(location.search);
const SPEED = Math.max(0.1, Number(params.get('speed') || 1));
const botParam = params.get('bot'); // 1|nearest, specialist, lazy
const BOT: Strategy | null = botParam === '1' || botParam === 'nearest' ? 'nearest' : botParam === 'specialist' || botParam === 'lazy' ? botParam : null;
// The game is a three-game season (?seed= is the season's seed). ?mode=presets is the single-game flow instead: the
// presets screen, one game, the final card (the headless checks (a)-(k) run it).
const MODE: 'season' | 'presets' = params.get('mode') === 'presets' ? 'presets' : 'season';
const AUTOSTART = params.has('autostart'); // straight into the game (in a season: game 1, past the intro and posting)
const FORCE_CUT = params.get('shot') === 'drag';
const SKIP = Number(params.get('skip') || 0); // verification: fast-forward N sim seconds at start
// Presets mode: ?preset=rookies|deepBench|shinyPipes picks the crew and skips the presets screen (?autostart: rookies unless set)
const PRESET_PARAM: Preset | null = MODE === 'presets' ? (PRESETS.find((p) => p.id === params.get('preset')) ?? null) : null;
let preset: Preset = PRESET_PARAM ?? PRESETS[0];
let seed = Number(params.get('seed') || Math.floor(Math.random() * 1e6));

// ---- renderer ----
const glCanvas = document.getElementById('gl') as HTMLCanvasElement;
const hudCanvas = document.getElementById('hud') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(C.skyDay);

const PITCH = THREE.MathUtils.degToRad(55);
const camDir = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
const camera = new THREE.OrthographicCamera(-60, 60, 90, -80, 1, 900);
const camBase = camDir.clone().multiplyScalar(320);
camera.position.copy(camBase);
camera.lookAt(0, 0, 0);
const camRight = new THREE.Vector3(1, 0, 0);
const camUp = new THREE.Vector3(0, Math.cos(PITCH), -Math.sin(PITCH));

const ambient = new THREE.AmbientLight(0x8d92cc, 1.15);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.3);
sun.position.set(-70, 130, 80);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
const sc = sun.shadow.camera as THREE.OrthographicCamera;
sc.left = -115; sc.right = 115; sc.top = 115; sc.bottom = -115; sc.near = 10; sc.far = 400;
sun.shadow.bias = -0.0015;
scene.add(ambient, sun, sun.target);

const stadium = buildStadium();
scene.add(stadium.root);
const crowd = new Crowd(stadium.seats, stadium.kiosks, scene);
const field = new FieldViz(scene);
const fx = new Fx(scene, stadium);
const postMarkers = new PostMarkers(scene);
const vizDeps = { fx, crowd, kiosks: stadium.kiosks };
const NO_TROUBLE = { problems: [] }; // what Fx draws during the break

// Season mode: the season, the report of the game just played, and the open break (null between breaks).
let season: Season | null = MODE === 'season' ? newSeason(seed) : null;
let report: GameReport | null = null;
let brk: Break | null = null;
let view: BreakView | null = null; // the break screen's open card and stand positions, while a break is open
let sim = season ? gameSim(season) : new Sim(seed, { preset });
let staffViz = new StaffViz(sim, scene, vizDeps);
// Wear holds still during a game: it's painted when a game is set up, and at the break after the game's wear.
const paintWear = (wear: readonly Wear[]) => wear.forEach((w, fid) => stadium.setWear(fid, w));
paintWear(sim.infra.wear);
const gameLabel = (s: Season) => `GAME ${s.game + 1} OF ${SEASON.games}`;
const hud = new Hud(hudCanvas);
hud.season = season;
hud.crewTitle = season ? gameLabel(season) : preset.title;
hud.newGame(sim.seed);
const audio = new GameAudio();

// ---- Kenney props (CC0): tailgate tents and the moving trucks ----
// Loaded after the first screen from a lazy chunk; parsed from memory (see props.ts).
const trucks: THREE.Object3D[] = [];
void import('./props.ts').then(({ MODELS, COLORMAP_DATA_URL }) => {
  // An <img>-based texture works under the host's image rules (data:/blob: allowed).
  const map = new THREE.TextureLoader().load(COLORMAP_DATA_URL);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.magFilter = THREE.NearestFilter;
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((u) => (u.endsWith('colormap.png') ? COLORMAP_DATA_URL : u));
  const loader = new GLTFLoader(manager);
  const place = (key: string, width: number, cb: (o: THREE.Object3D) => void) => {
    loader.parse(MODELS[key](), '', (g) => {
      const o = g.scene;
      const meshes: THREE.Mesh[] = [];
      o.traverse((n) => {
        if ((n as THREE.Mesh).isMesh) meshes.push(n as THREE.Mesh);
      });
      // collected first: adding outline children while traversing would recurse forever
      for (const m of meshes) {
        m.material = toon(0xffffff, { map });
        m.castShadow = true;
        addOutline(m, 2);
      }
      const bb = new THREE.Box3().setFromObject(o);
      o.scale.setScalar(width / Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z));
      cb(o);
    }, (err) => console.warn('prop parse failed', key, err));
  };
  place('tents', 13, (o) => {
    o.position.set(-36, 0, 92);
    const o2 = o.clone();
    o2.position.set(36, 0, 92);
    o2.rotation.y = Math.PI;
    scene.add(o, o2);
  });
  ['truck-purple', 'truck-red', 'truck-yellow'].forEach((k, i) =>
    place(k, 12, (o) => {
      o.position.set(-20 + i * 10, 0, 101);
      scene.add(o);
      trucks[i] = o;
    }),
  );
});

// ---- state ----
let screen: Screen = 'loading';
let drag: DragState | null = null;
let cut = 0;
let shakeT = 0;
let freezeT = 0;
// Clutch slow-mo: real seconds left, and how slow it runs. Holds at `scale`, easing back to 1 over the last 0.4 s.
const SLOWMO = { seconds: 1.2, scale: 0.3 };
let slowT = 0;
let night = 0; // 0 day .. 1 night, stepped
let lightsStep = -1;
let lightsTimer = 0;
let finalDelay = -1;
let vansT = -1;
const VANS_S = 4; // season mode: seconds of vans before the game report
let scoreFlash = 0;
let animT = 0;
let acc = 0;
let tags: Tag[] = [];
let posts: readonly PostScreen[] = [];
let frames = 0;
let switching = false; // a screen-changing tap is in flight
const gate = new TapGate(); // a fresh screen or card takes no taps until it has settled and been drawn
const showing = () => viewKey(screen, view);
const tapsOpen = () => !switching && gate.open(showing(), hud.drawnFor, performance.now());

// ---- layout ----
// What the camera frames, in its view plane: the whole bowl with the scoreboard and the staff room on game day; on the
// break's shorter stage, BREAK_EXT (the HUD places the stands' badges from the same fit: breakLayout's standPoints).
const GAME_EXT = { l: -59, r: 59, b: -79, t: 92 };
let framed = '';
function frameCamera() {
  const onBreak = screen === 'break';
  const key = `${hud.w}x${hud.h}:${onBreak}`;
  if (key === framed) return;
  framed = key;
  const w = hud.w, h = hud.h;
  // fit the stadium between the HUD's top block and the staff bench (on the break, its stage)
  const availTop = onBreak ? hud.breakFrame.stage.top : hud.topBottom + 2;
  const availBot = onBreak ? hud.breakFrame.stage.bottom : hud.benchTop + 6;
  const { ppw, sy, cyv } = fitStage(w, availTop, availBot, onBreak ? BREAK_EXT : GAME_EXT);
  camera.left = -w / 2 / ppw;
  camera.right = w / 2 / ppw;
  camera.top = cyv + sy / ppw;
  camera.bottom = cyv - (h - sy) / ppw;
  camera.updateProjectionMatrix();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  hud.resize(w, h, dpr);
  outlineUniforms.uResolution.value.set(w, h);
  framed = '';
  frameCamera();
}
window.addEventListener('resize', resize);
resize();

// ---- scoreboard screen ----
function drawScoreboard() {
  const { canvas, tex } = stadium.scoreboard;
  const c = canvas.getContext('2d')!;
  c.fillStyle = hex(C.skyNight);
  c.fillRect(0, 0, 512, 192);
  c.font = '44px "Lilita One"';
  c.textBaseline = 'middle';
  if (scoreFlash > 0 && Math.sin(animT * 14) > -0.3) {
    c.textAlign = 'center';
    c.fillStyle = hex(C.gold);
    c.font = '76px "Lilita One"';
    c.fillText('TOUCHDOWN!', 256, 100);
  } else if (sim.phase === 'title' || sim.phase === 'pregame') {
    c.textAlign = 'center';
    c.fillStyle = hex(C.cream);
    c.font = '58px "Lilita One"';
    c.fillText('WELCOME', 256, 66);
    c.fillStyle = hex(C.gold);
    c.fillText('POSSUM FANS', 256, 132);
  } else {
    c.textAlign = 'left';
    c.fillStyle = hex(C.water);
    c.fillText(TEAM.home.name, 24, 52);
    c.fillStyle = hex(0xe57aa8);
    c.fillText(TEAM.away.name, 24, 136);
    c.textAlign = 'right';
    c.fillStyle = hex(C.cream);
    c.font = '64px "Lilita One"';
    c.fillText(String(sim.score.home), 488, 52);
    c.fillText(String(sim.score.away), 488, 136);
  }
  tex.needsUpdate = true;
}

// ---- lighting ----
const dayLook = { bg: new THREE.Color(C.skyDay), amb: new THREE.Color(0x8d92cc), ambI: 1.15, sun: new THREE.Color(0xfff1dc), sunI: 2.3, sunPos: new THREE.Vector3(-70, 130, 80), lamp: new THREE.Color(C.concrete) };
const nightLook = { bg: new THREE.Color(C.skyNight), amb: new THREE.Color(0x3a3f86), ambI: 0.85, sun: new THREE.Color(0xf4f3ff), sunI: 2.7, sunPos: new THREE.Vector3(10, 160, 30), lamp: new THREE.Color(0xfffbe8) };
const groundNight = new THREE.Color(0x353a6e);
const white = new THREE.Color(0xffffff);
function applyLight(k: number) {
  (scene.background as THREE.Color).copy(dayLook.bg).lerp(nightLook.bg, k);
  ambient.color.copy(dayLook.amb).lerp(nightLook.amb, k);
  ambient.intensity = dayLook.ambI + (nightLook.ambI - dayLook.ambI) * k;
  sun.color.copy(dayLook.sun).lerp(nightLook.sun, k);
  sun.intensity = dayLook.sunI + (nightLook.sunI - dayLook.sunI) * k;
  sun.position.copy(dayLook.sunPos).lerp(nightLook.sunPos, k);
  stadium.lampMat.color.copy(dayLook.lamp).lerp(nightLook.lamp, k);
  groundMat.color.copy(white).lerp(groundNight, k);
  rimUniform.value = 0.16 + k * 0.1;
  document.body.style.background = '#' + (scene.background as THREE.Color).getHexString();
}
applyLight(0);

// ---- game flow ----
// Presets mode: presets -> posting -> play -> final/relocated -> presets.
// Season mode: intro -> (posting -> play -> report -> break) x3 -> wrap-up -> intro; a relocation goes from the vans
// to the report, then straight to the wrap-up.

// The day's look back to normal: daylight, no vans, no drag, no toasts.
function resetStage() {
  night = 0;
  lightsStep = -1;
  hud.sweep = -1;
  applyLight(0);
  finalDelay = -1;
  slowT = 0;
  scoreFlash = 0;
  vansT = -1;
  trucks.forEach((t, i) => t && t.position.set(-20 + i * 10, 0, 101));
  cancelDrag();
  hud.clearToasts();
}

// Put a game on the field: its staff figures, its stands' wear, the money counter from zero, a fresh stage (nothing of
// the last game's trouble left on it). Every new Sim, in either mode, comes through here.
function setupGame(next: Sim) {
  sim = next;
  staffViz.dispose();
  staffViz = new StaffViz(sim, scene, vizDeps);
  fx.clear();
  paintWear(sim.infra.wear);
  hud.newGame(sim.seed);
  resetStage();
}

// A fresh Sim for this seed and crew; its staff stand at the preset's posts until the player moves them.
function newSim(p: Preset) {
  preset = p;
  hud.crewTitle = p.title;
  setupGame(new Sim(seed, { preset: p }));
}

function choosePreset(i: number) {
  newSim(PRESETS[i]);
  screen = 'posting';
}

function startGame() {
  screen = 'play';
  cancelDrag();
  audio.unlock();
  sim.start();
  for (let i = 0; i < SKIP / TICK && sim.phase !== 'final' && sim.phase !== 'relocated'; i++) {
    if (BOT) botAct(sim, BOT);
    sim.tick(TICK);
    for (const e of sim.drainEvents()) handle(e);
  }
  if (SKIP) {
    hud.clearToasts();
    slowT = 0;
  }
}

// Back to the presets screen after a game. NEXT GAME DAY / TRY AGAIN rolls a new game; SAME GAME, NEW CREW keeps
// the seed so the same game day can be replayed with another crew.
function backToPresets(newSeed: boolean) {
  if (newSeed) seed = (seed * 31 + 7) % 1000003;
  newSim(preset);
  screen = 'presets';
}

// Season mode: the season's next game, ready for posting (the crew stands where it finished last game).
function setupSeasonGame(s: Season) {
  report = null;
  hud.report = null;
  hud.crewTitle = gameLabel(s);
  setupGame(gameSim(s));
}

// A new season on this seed, at its intro.
function startSeason() {
  season = newSeason(seed);
  closeView();
  hud.season = season;
  setupSeasonGame(season);
  screen = 'intro';
}

// The season settles each game once, the moment its sim ends (the final whistle or the vans).
let settled: Sim | null = null;
function settle() {
  if (!season || settled === sim) return;
  settled = sim;
  report = endGame(season, sim);
  hud.report = report;
}

// TO THE BREAK, or SEASON WRAP-UP once the season is over (after game 3, or the vans).
function leaveReport() {
  if (!season || !report) return;
  if (report.seasonOver) {
    screen = 'summary';
    return;
  }
  brk = openBreak(season);
  view = { brk, panel: 'none', staff: null, picking: false, sure: 0 };
  hud.brkView = view;
  resetStage();
  // the break's stage: the stands as the game left them, no trouble and no staff (the next game builds its own)
  fx.clear();
  staffViz.dispose();
  paintBreakWear();
  screen = 'break';
}

function closeView() {
  brk = null;
  view = null;
  hud.brkView = null;
}

// KICK OFF: the break's orders land, then the next game's posting.
function kickOff() {
  if (!season || !brk) return;
  closeBreak(brk);
  closeView();
  setupSeasonGame(season);
  screen = 'posting';
}

// ---- the break: taps place and cancel work orders ----
// Every stand painted as it will be after the pending patches.
function paintBreakWear() {
  if (brk) FACILITIES.forEach((_, i) => stadium.setWear(i, projectedWear(brk!, i)));
}

// Refused: nothing happens but a bonk and the reason, in one word, popped where the tap was aimed.
function refuse(r: Refusal, at: { x: number; y: number }) {
  audio.drop(false);
  hud.pop(REFUSAL_WORD[r], at.x, at.y, C.cream);
}

// Place an order (after the squash), or refuse it on the spot with the word its target shows.
function order(o: Order, key: string, at: { x: number; y: number }, then?: () => void) {
  if (!brk) return;
  const why = whyNot(brk, o);
  if (why) return refuse(why, at);
  hud.pressKey(key);
  later(() => {
    if (!brk || addOrder(brk, o) !== true) return;
    audio.drop(true);
    paintBreakWear();
    then?.();
  });
}

// Squash a target, then act; taps during the squash are ignored, so a double tap acts once.
function act(key: string, fn: () => void) {
  hud.pressKey(key);
  audio.pickup();
  later(fn);
}

// A target that just changed under the finger ignores taps for a moment, so the second tap of a slower double tap
// can't act on what it turned into: the order that slid into a cancelled slot, SURE? on RELEASE, a toggle's undo.
// (A card opening or closing settles the whole screen: tapsOpen.)
const changed = new Map<string, number>();
const justChanged = (...keys: string[]) => keys.forEach((k) => changed.set(k, performance.now()));
const unsettled = (key: string) => performance.now() - (changed.get(key) ?? -Infinity) < SETTLE_MS;
// A hit's key: what squashes (hud.pressKey) and what just changed. Panel targets go by their id.
const hitKey = (h: BreakHit) =>
  h.kind === 'panel' ? h.id : h.kind === 'stand' ? `stand:${h.facility}` : h.kind === 'kickoff' ? 'kickoff' : `${h.kind}:${h.i}`;

function breakTap(p: { x: number; y: number }) {
  if (!brk || !view || !season) return;
  const b = brk, v = view, crew = season.crew;
  // which card is open (a staffer's, the hiring board, upgrades, or none), fresh: no picker, no SURE?
  const show = (panel: BreakPanel, staff: StaffMember | null = null) => Object.assign(v, { panel, staff, picking: false, sure: 0 });
  const hit = hud.hitBreak(p.x, p.y);
  if (!hit || unsettled(hitKey(hit))) return;
  const above = (r?: { x: number; y: number; w: number }) => (r ? { x: r.x + r.w / 2, y: r.y } : p);
  switch (hit.kind) {
    case 'kickoff':
      hud.pressButton(0);
      later(kickOff);
      return;
    case 'slot':
      if (b.orders[hit.i]) {
        act(hitKey(hit), () => {
          cancelOrder(b, hit.i);
          paintBreakWear();
          justChanged(...[0, 1, 2].filter((j) => j >= hit.i).map((j) => `slot:${j}`)); // the orders after it slid left
        });
      }
      return;
    case 'token':
      act(hitKey(hit), () => show('staff', crew[hit.i]));
      return;
    case 'stand': {
      // the word pops over the stand's badge, or over the stand itself (a good one, fanned out)
      const t = hud.standHits.find((r) => r.facility === hit.facility);
      const s = hud.breakStandPts[hit.facility];
      order({ kind: 'patch', facility: hit.facility }, hitKey(hit), t ? { x: t.x + t.w / 2, y: t.y } : { x: s.x, y: s.top - 12 });
      return;
    }
  }
  const id = hit.id;
  const at = above(hud.panelHits.find((r) => r.id === id));
  const m = v.staff;
  if (id === 'hire' || id === 'upgrades') {
    act(id, () => {
      show(v.panel === id ? 'none' : id);
      justChanged(id);
    });
  } else if (id === 'close') act(id, () => show('none'));
  else if (id.startsWith('cand:')) order({ kind: 'hire', candidate: Number(id.slice(5)) }, id, at);
  else if (id.startsWith('sys:')) order({ kind: 'upgrade', system: id.slice(4) as System }, id, at);
  else if (!m) return;
  else if (id === 'train') {
    const why = whyNot(b, { kind: 'train', staff: m, xp: 'service' }); // the kind doesn't change the answer
    if (why) refuse(why, at);
    else act(id, () => { v.picking = !v.picking; justChanged(id); });
  } else if (id.startsWith('kind:')) {
    const xp = id.slice(5) as XpKind;
    if (TRAIN_KINDS.includes(xp)) order({ kind: 'train', staff: m, xp }, id, at, () => { v.picking = false; });
  } else if (id === 'release') {
    if (!canRelease(b, m)) refuse('lastActive', at);
    else if (v.sure > 0) act(id, () => { if (release(b, m)) show('none'); });
    else act(id, () => { v.sure = 2; justChanged(id); });
  }
}

// RUN IT BACK: a new season on a new seed.
function runItBack() {
  seed = (seed * 31 + 7) % 1000003;
  startSeason();
}

// What each season card's one button does: START SEASON, TO THE BREAK / SEASON WRAP-UP, RUN IT BACK. (The break has
// its own taps: breakTap.)
const SEASON_BUTTON = {
  intro: () => { screen = 'posting'; },
  report: leaveReport,
  summary: runItBack,
};

// Run a screen change after the button's squash, once per tap. If it changed the screen or the break's card, its
// settle starts now: the second tap of a double tap lands inside it and is dropped (tapsOpen).
function later(fn: () => void) {
  switching = true;
  setTimeout(() => {
    switching = false;
    fn();
    gate.see(showing(), performance.now());
  }, 160);
}

const worldToScreen = (x: number, y: number, z: number) => {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * hud.w, y: (-v.y * 0.5 + 0.5) * hud.h };
};

// The section a problem is in: its stand's section, or the cannon's target.
function sectionOf(p: Problem) {
  const sid = p.facilityId != null ? FACILITIES[p.facilityId].sectionId : p.sectionId;
  return sid == null ? '' : SECTIONS[sid].label.replace('SEC ', '');
}

const nameOf = (staffId: number) => sim.staff[staffId]?.name.toUpperCase() ?? '';

function handle(e: SimEvent) {
  switch (e.type) {
    case 'phase':
      if (e.phase === 'pregame') hud.toast('GATES OPEN!', C.gold, true, 'FANS ARE POURING IN', 1.8);
      if (e.phase === 'q1') hud.toast('KICKOFF!', C.cream, true, undefined, 1.4);
      if (e.phase === 'half') {
        hud.toast('HALFTIME RUSH!', C.gold, true, 'EVERYBODY NEEDS EVERYTHING', 2.2);
        audio.march(19);
      }
      if (e.phase === 'q3') {
        lightsStep = 0;
        lightsTimer = 0;
        hud.toast('LIGHTS!', C.gold, true, undefined, 1.6);
      }
      if (e.phase === 'q4') hud.toast('FOURTH QUARTER', C.home, false);
      if (e.phase === 'final') {
        cancelDrag(); // the final whistle ends any drag: token back, stadium solid again under the FINAL card
        finalDelay = 1.4;
        hud.toast('FINAL WHISTLE', C.cream, true, undefined, 1.4);
      }
      break;
    case 'score': {
      const home = e.team === 'home';
      crowd.erupt(e.team);
      field.celebrateScore(e.team);
      fx.eruption(e.team);
      if (home) {
        shakeT = e.kind === 'TD' ? 0.22 : 0.12;
        freezeT = 0.08;
        scoreFlash = e.kind === 'TD' ? 2.4 : 0;
        hud.toast(e.kind === 'TD' ? 'TOUCHDOWN!' : 'FIELD GOAL!', C.gold, true, `${TEAM.home.name} SCORE`, 1.9);
        if (e.kind === 'TD') audio.touchdown();
        else audio.fieldGoal();
      } else {
        hud.toast(`${TEAM.away.name} SCORE`, C.away, true, e.kind === 'TD' ? 'THE CROWD DEFLATES' : 'BOOOO', 1.6);
        audio.awayScores();
      }
      break;
    }
    case 'problem': {
      const p = sim.problems.find((p) => p.id === e.id);
      const title = TITLE[e.kind][p?.size ?? 'big'];
      const where = !p ? '' : p.kind === 'cannon' ? ` AIMED AT ${sectionOf(p)}` : ` IN ${sectionOf(p)}`;
      hud.toast(title + where, C.trouble, false);
      if (e.kind === 'geyser' || e.kind === 'foam') audio.glug();
      else if (e.kind === 'fire') audio.crackle();
      else if (e.kind === 'gulls') audio.squawk();
      else if (e.kind === 'cannon') audio.thoomp();
      audio.alarm();
      break;
    }
    case 'escalated': {
      const p = sim.problems.find((q) => q.id === e.id);
      if (p) {
        fx.escalated(p);
        hud.toast(`${TITLE[p.kind].small} → ${TITLE[p.kind].big} IN ${sectionOf(p)}`, C.trouble, false);
      }
      break;
    }
    case 'clutch': {
      const s = sim.staff[e.staffId];
      staffViz.rebuild(e.staffId);
      hud.cutIn('CLUTCH!', C.gold, `${nameOf(e.staffId)} HITS LEVEL ${e.level}`, 2.0); // shows during its own slow-mo
      slowT = SLOWMO.seconds;
      crowd.erupt('home');
      fx.eruption('home');
      fx.burst(s.x, 5, s.z, [C.gold, C.cream, C.gold], 28, 24);
      shakeT = 0.18;
      audio.clutch();
      break;
    }
    case 'quirk':
      hud.toast(`${nameOf(e.staffId)}: ${QUIRKS[e.quirk].name}`, C.away, false);
      break;
    case 'assigned':
      if (e.loud) hud.popToken(e.staffId, 'I GOT IT!');
      break;
    case 'fixed': {
      fx.fixed(e.kind, e.x, e.z, e.size);
      staffViz.fixed(e);
      audio.fixed();
      const s = worldToScreen(e.x, 12, e.z);
      hud.pop(e.kind === 'line' ? '+2 MOOD' : '+3 MOOD', s.x, s.y, C.good);
      if (e.specialist && e.kind !== 'line') hud.pop('PRO!', s.x, s.y - 30, C.gold);
      break;
    }
    case 'arrived': {
      staffViz.landed(e.staffId);
      const s = sim.staff[e.staffId];
      fx.burst(s.x, 3, s.z, [C.gold, C.cream], 12, 16);
      break;
    }
    case 'relocated':
      settle();
      slowT = 0;
      screen = 'relocated'; // the vans; in a season the report follows them (VANS_S)
      hud.city = RELOCATION_CITIES[sim.seed % RELOCATION_CITIES.length];
      night = 1;
      applyLight(1);
      vansT = 0;
      cancelDrag();
      audio.vans();
      break;
    case 'final':
      settle();
      slowT = 0;
      audio.finalHorn(e.stars);
      break;
  }
}

// ---- input ----
function pointer(e: PointerEvent) {
  const r = hudCanvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

const landscape = () => window.innerWidth > window.innerHeight * 1.05; // the rotate prompt covers everything
const dropScene = (): DropScene => ({ bench: hud.bench, tags, posts });
const openProblem = (id: number) => sim.problems.some((p) => p.id === id && p.staffId == null);

// Drop the drag without doing anything: the token springs back onto the bench and the cutaway fades.
function cancelDrag() {
  if (drag) hud.pressToken(drag.staffId);
  drag = null;
}

hudCanvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const p = pointer(e);
  audio.unlock();
  if (switching || drag || landscape()) return; // one finger drags at a time; nothing under the rotate prompt
  // A tap (a button, a card, the break's targets) waits for a fresh screen or card to settle and be drawn; a staff
  // token's drag on game day doesn't.
  const taps = tapsOpen();
  if (!taps && screen !== 'posting' && screen !== 'play') return;
  if (screen === 'break') return breakTap(p);
  if (screen === 'intro' || screen === 'report' || screen === 'summary') {
    if (hud.hitButton(p.x, p.y)) {
      hud.pressButton(0);
      later(SEASON_BUTTON[screen]);
    }
    return;
  }
  if (screen === 'presets') {
    const i = hud.hitPreset(p.x, p.y);
    if (i != null) {
      hud.pressPreset(i);
      later(() => choosePreset(i));
    }
    return;
  }
  if (screen === 'final' || screen === 'relocated') {
    if (screen === 'final' && finalDelay >= 0) return;
    if (hud.hitButton(p.x, p.y)) {
      hud.pressButton(0);
      later(() => backToPresets(true));
    } else if (hud.hitAltButton(p.x, p.y)) {
      hud.pressButton(1);
      later(() => backToPresets(false));
    }
    return;
  }
  if (screen === 'posting' && taps && hud.hitButton(p.x, p.y)) {
    hud.pressButton(0);
    later(startGame);
    return;
  }
  if (screen !== 'play' && screen !== 'posting') return;
  if (screen === 'play' && taps && hud.hitMute(p.x, p.y)) {
    audio.toggleMute();
    return;
  }
  const id = hud.hitToken(p.x, p.y);
  if (id != null && (screen === 'posting' || sim.canAssign(id))) {
    drag = startDrag(id, p.x, p.y, e.pointerId);
    hud.pressToken(id);
    audio.pickup();
    hudCanvas.setPointerCapture(e.pointerId);
  }
});

// Only the finger that lifted the token moves or ends the drag; a second touch is ignored.
hudCanvas.addEventListener('pointermove', (e) => {
  if (!ownsPointer(drag, e.pointerId)) return;
  const p = pointer(e);
  drag.x = p.x;
  drag.y = p.y;
  retarget(drag, dropScene(), openProblem);
});

// Release: do what the target shown says, if it still holds. Anything else springs the token back.
function endDrag(e: PointerEvent) {
  if (!ownsPointer(drag, e.pointerId)) return;
  if (landscape()) return cancelDrag(); // released under the rotate prompt: the player can't see what they'd hit
  const p = pointer(e);
  drag.x = p.x;
  drag.y = p.y;
  retarget(drag, dropScene(), openProblem);
  const { staffId, target } = drag;
  drag = null;
  let ok = false;
  if (target.kind === 'problem' && screen === 'play') {
    ok = sim.assign(staffId, target.id);
    if (ok) hud.pop('GO!', p.x, p.y - 90, C.gold);
  } else if (target.kind === 'post' && sim.staff[staffId].postId !== target.id) {
    if (screen === 'posting') ok = sim.setPost(staffId, target.id);
    else if (screen === 'play') ok = sim.moveTo(staffId, target.id);
  }
  audio.drop(ok);
  if (!ok) hud.pressToken(staffId); // spring back onto the bench
}
hudCanvas.addEventListener('pointerup', endDrag);
hudCanvas.addEventListener('pointercancel', (e) => {
  if (ownsPointer(drag, e.pointerId)) cancelDrag();
});

// ---- frame ----
let last = performance.now();
let ready = false;
document.fonts.load('20px "Lilita One"').then(() => {
  hud.fontReady = true;
  ready = true;
  screen = season ? 'intro' : PRESET_PARAM ? 'posting' : 'presets';
  drawScoreboard();
  if (AUTOSTART) startGame();
});

function frame(now: number) {
  const rdt = Math.min(0.1, (now - last) / 1000);
  last = now;
  let dt = rdt;
  if (freezeT > 0) {
    freezeT -= rdt;
    dt = 0;
  }
  if (slowT > 0) {
    slowT = Math.max(0, slowT - rdt);
    dt *= SLOWMO.scale + (1 - SLOWMO.scale) * (1 - Math.min(1, slowT / 0.4));
  }
  animT += dt;

  if ((screen === 'play' || screen === 'final') && !landscape()) { // the rotate prompt pauses play
    acc += dt * SPEED;
    let guard = 0;
    while (acc >= TICK && guard++ < 400) {
      if (BOT) botAct(sim, BOT);
      sim.tick(TICK);
      acc -= TICK;
      for (const e of sim.drainEvents()) handle(e);
    }
  }
  if (finalDelay >= 0) {
    finalDelay -= rdt;
    if (finalDelay < 0) screen = season ? 'report' : 'final';
  }
  if (lightsStep >= 0) {
    lightsTimer += rdt;
    const step = Math.min(3, Math.floor(lightsTimer / 0.22) + 1);
    if (step !== lightsStep) {
      lightsStep = step;
      night = step / 3;
      applyLight(night);
      audio.lightsOn(step);
      shakeT = 0.06;
    }
    hud.sweep = Math.min(1, lightsTimer / 0.9);
    if (lightsTimer > 0.9) {
      lightsStep = -1;
      hud.sweep = -1;
    }
  }
  scoreFlash = Math.max(0, scoreFlash - rdt);

  // cutaway while dragging, while posting the crew, and through the break
  const wantCut = drag || FORCE_CUT || screen === 'posting' || screen === 'break' ? 1 : 0;
  cut += (wantCut - cut) * Math.min(1, rdt * 14);
  if (Math.abs(cut - wantCut) < 0.01) cut = wantCut;
  const op = 1 - 0.84 * cut;
  const transparent = op < 0.999;
  if (stadium.bowlMat.transparent !== transparent) {
    stadium.bowlMat.transparent = transparent;
    stadium.bowlMat.depthWrite = !transparent;
    stadium.bowlMat.needsUpdate = true;
  }
  stadium.bowlMat.opacity = op;
  stadium.bowlOutline.visible = cut < 0.05;
  crowd.setOpacity(1 - 0.85 * cut);
  postMarkers.setVisible(cut > 0.5 && screen !== 'break');

  crowd.update(sim, animT, dt);
  field.update(sim, animT, dt);
  staffViz.update(sim, animT, dt);
  fx.update(screen === 'break' ? NO_TROUBLE : sim, animT, dt, cut); // the finished game's trouble stays off the break

  // vans drive off with the team; in a season the game report comes up once they've had their moment
  if (vansT >= 0) {
    vansT += rdt;
    if (season && screen === 'relocated' && vansT >= VANS_S) screen = 'report';
    trucks.forEach((t, i) => {
      if (!t) return;
      // the convoy rumbles across midfield and out of town
      t.position.set(-95 + ((vansT * 26 + 60 - i * 17) % 200), Math.abs(Math.sin(vansT * 10 + i)) * 0.5, 4 + i * 3);
      t.rotation.y = Math.PI / 2;
    });
  }

  // shake
  camera.position.copy(camBase);
  if (shakeT > 0) {
    shakeT -= rdt;
    camera.position.addScaledVector(camRight, (Math.random() - 0.5) * 2.4).addScaledVector(camUp, (Math.random() - 0.5) * 2.4);
  }

  if (Math.floor(animT * 10) % 3 === 0) drawScoreboard();
  frameCamera();

  // problem tags and post markers on screen
  tags = sim.problems.map((p) => {
    const s = worldToScreen(p.x, 21, p.z);
    return { id: p.id, kind: p.kind, size: p.size, x: s.x, y: s.y, assigned: p.staffId != null, progress: p.progress, age: p.age };
  });
  posts = postMarkers.screenPositions(camera, hud.w, hud.h);
  if (drag) retarget(drag, dropScene(), openProblem);
  if (view) view.sure = Math.max(0, view.sure - rdt);

  audio.crowd(sim.excitement, sim.mood, screen === 'play', rdt);
  renderer.render(scene, camera);
  gate.see(showing(), performance.now()); // a screen the frame changed (the report after the whistle) settles from now
  hud.draw(sim, ready ? screen : 'loading', tags, drag, posts, animT, rdt, audio.muted);
  frames++;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// expose for headless verification
(window as unknown as { __game: unknown }).__game = {
  get sim() { return sim; },
  get screen() { return screen; },
  /** Test-only: jump to a screen (play.mjs check n builds a rich season, then shows its wrap-up). */
  set screen(v: Screen) { screen = v; },
  get tags() { return tags; },
  get frames() { return frames; },
  get drag() { return drag; },
  get cut() { return cut; },
  get seed() { return seed; },
  get season() { return season; },
  /** What a fix pays, by game index (the table the sim and the posting line both read). */
  get fixMood() { return SEASON.fixMood; },
  get report() { return report; },
  get brk() { return brk; },
  /** The break's money left to spend, and what an order would cost (null with no break open). */
  get available() { return brk ? available(brk) : null; },
  cost: (o: Order) => (brk ? orderCost(brk, o) : null),
  /** How much trouble the stage shows: beacons, geysers, gulls, hot dogs, flames and smoke. */
  get troubleShown() { return fx.troubleShown(); },
  get slow() { return slowT; },
  /** Whether a tap would act now: false during a squash, and while a fresh screen or card settles. */
  get tapsOpen() { return tapsOpen(); },
  get props() { return trucks.filter(Boolean).length; },
  get info() { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; },
  postScreens: () => postMarkers.screenPositions(camera, hud.w, hud.h),
  /** Test-only: remove a problem with no fix (play.mjs check e). */
  resolveProblem: (id: number) => sim.debugResolve(id),
  hud,
  STAFF_ROOM,
};
