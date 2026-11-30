// The whole on-screen UI is drawn in a canvas in the cel style: chunky flat panels,
// ink borders, diagonal cuts, hard offset shadows. No HTML UI.
import { C, hex, TEAM } from '../config.ts';
import { drawIcon, type IconName } from './icons.ts';
import { LINE_WORK_S, DEFAULT_FIX_MOOD, type Sim, type ProblemKind, REVENUE_TARGET } from '../sim/sim.ts';
import { KIND_OF, SPEC_TITLE, type Size, type System, type XpKind } from '../sim/kinds.ts';

export { SPEC_TITLE };
import { primarySpecialty, level, levelProgress, wage, XP_KINDS, SPECIALTY_XP, type StaffMember } from '../sim/staff.ts';
import { growthBadge } from './growth.ts';
import { finalLayout } from './finalLayout.ts';
import { cardLayout } from './cardLayout.ts';
import { viewKey } from './tapGate.ts';
import {
  breakLayout, slotLabel, standPoints, standTargets, standAt, REFUSAL_WORD, type BreakLayout, type StandLayout, type StandPoint,
} from './breakLayout.ts';
import { SEASON, type Season, type GameReport, type Story } from '../sim/season.ts';
import {
  available, canRelease, orderCost, orderIndex, projectedSystem, whyNot, type Break, type Order,
} from '../sim/break.ts';
import { FACILITIES, type FacilityType } from '../sim/layout.ts';
import { QUIRKS } from '../sim/quirks.ts';
import { PRESETS } from '../sim/presets.ts';
import { LOOK, type Spec } from '../render/staffViz.ts';
import type { PostScreen } from '../render/posts.ts';
import { ToastQueue, TOAST_DUR, type ShownToast } from './toastQueue.ts';
import { GHOST_DY, TAG_LIFT, type DragState } from './drop.ts';

export type { DragState } from './drop.ts';

const FONT = '"Lilita One", system-ui, sans-serif';
const INK = hex(C.ink);
const ARROW_W = 1.0; // width of the drawn arrow (Lilita One has no → glyph), in ems

export const PROBLEM_ICON: Record<ProblemKind, IconName> = {
  geyser: 'water-splash', foam: 'beer-stein', fire: 'flame', gulls: 'seagull', cannon: 'cannon', line: 'stopwatch',
};
// Light token colors take an ink icon; darker ones a cream icon with an ink outline.
const INK_ICON: ReadonlySet<Spec> = new Set<Spec>(['grills', 'taps', 'service', 'generic']);

// 'presets' and 'final' are the single-game flow (?mode=presets); 'intro', 'report', 'break' and 'summary' the season's.
export type Screen = 'loading' | 'presets' | 'posting' | 'play' | 'final' | 'relocated' | 'intro' | 'report' | 'break' | 'summary';

export interface Tag {
  id: number;
  kind: ProblemKind;
  size: Size;
  x: number;
  y: number;
  assigned: boolean;
  progress: number;
  age: number;
}

interface BigToast {
  text: string;
  sub?: string;
  color: number;
  t: number;
  dur: number;
}

interface Pop {
  text: string;
  x: number;
  y: number;
  t: number;
  color: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const inRect = (r: Rect, x: number, y: number, pad = 0) => x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

interface Wrapped {
  lines: string[];
  size: number;
}

// The break screen's view: which card is open. Main owns it; the HUD draws it.
export type BreakPanel = 'none' | 'hire' | 'upgrades' | 'staff';
export interface BreakView {
  brk: Break;
  panel: BreakPanel;
  staff: StaffMember | null; // the staff card's staffer
  picking: boolean; // the staff card shows TRAIN's kind picker
  sure: number; // seconds left to confirm RELEASE (0: not asked)
}
/** What a tap on the break screen landed on. Panel ids: hire, upgrades, close, train, release, kind:<xp>, cand:<i>, sys:<system>. */
export type BreakHit =
  | { kind: 'kickoff' }
  | { kind: 'slot'; i: number }
  | { kind: 'token'; i: number }
  | { kind: 'stand'; facility: number }
  | { kind: 'panel'; id: string };
// What the play checks read: each stand's target (wear as it stands, the word if an order is refused, a pending
// patch), and each of the open panel's targets.
export interface StandHit extends Rect { facility: number; wear: string; off: string | null; ordered: boolean }
export interface PanelHit extends Rect { id: string; off: string | null; ordered: boolean }

// TRAIN's picker: the kinds a staffer can train in (the cannon is a wildcard, learned only on the job).
export const TRAIN_KINDS: XpKind[] = ['plumbing', 'grills', 'taps', 'netting', 'service'];
const SYSTEMS: System[] = ['plumbing', 'grills', 'taps', 'netting'];
const STAND_ICON: Record<FacilityType, IconName> = { bath: 'plunger', dogs: 'hot-dog', beer: 'beer-stein', merch: 't-shirt' };
const STAND_KIND: Record<FacilityType, Spec> = { bath: 'plumbing', dogs: 'grills', beer: 'taps', merch: 'generic' };
// The staff card's TRAIN and RELEASE row, the CLOSE button on a card's top edge, a hiring-board card's fixed rows.
const CARD = { pad: 30, row: 48, close: 84, gap: 8, story: 16 } as const;

// Season card geometry. Report: card top to its first story line, and a story line's height. Wrap-up: a game row,
// and a crew row's name line plus each of its story lines.
const REPORT = { head: 222, line: 18 } as const;
const WRAP = { cell: 32, cellGap: 6, crew: 28, line: 17 } as const; // the wrap-up's star grid cell, its gap, a crew row, a story line

const dollars = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const titleOf = (m: StaffMember) => (m.specialties.length ? SPEC_TITLE[m.specialties[0]] : 'GENERALIST');

// A staffer's line on the wrap-up: his newest story this season, else the first sentence of his first quirk's story.
function crewStory(s: Season, m: StaffMember): string {
  let newest: Story | null = null;
  for (const x of s.stories) if (x.staff === m.name && (!newest || x.seq > newest.seq)) newest = x;
  if (newest) return newest.text;
  const q = m.quirks[0];
  return q ? QUIRKS[q].story.split('.')[0].toUpperCase() : 'A QUIET SEASON';
}

export class Hud {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w = 375;
  h = 812;
  dpr = 1;
  safe = { top: 0, bottom: 0, left: 0, right: 0 };
  fontReady = false;
  tokens: Rect[] = []; // index = staff id
  presetButtons: Rect[] = [];
  button: Rect | null = null; // PLAY BALL, NEXT GAME DAY, TRY AGAIN, START SEASON, TO THE BREAK, KICK OFF, RUN IT BACK...
  altButton: Rect | null = null; // SAME GAME, NEW CREW
  // The view the last frame's hit rects (the buttons, the break's slots, tokens, stands and card) were drawn for
  // (tapGate's viewKey): main matches a tap against them only while that view shows.
  drawnFor = '';
  // What the cards drew this frame, for the play checks: one chip per staffer shown (final card, intro, wrap-up),
  // the report's story lines, the wrap-up's game rows, and every string drawn.
  crewChips: Rect[] = [];
  storyRows: Rect[] = [];
  gameRows: Rect[] = [];
  texts: string[] = [];
  // The break screen (season mode): its view, its frame, and what it drew this frame for taps and the play checks.
  brkView: BreakView | null = null;
  breakFrame!: BreakLayout;
  breakStandPts: StandPoint[] = []; // each stand on the break's stage (the camera frames it from the same numbers)
  private standLayout: StandLayout = { targets: [], fanned: false };
  slotRects: Rect[] = [];
  standHits: StandHit[] = [];
  benchTokens: Rect[] = [];
  panelHits: PanelHit[] = [];
  private cardRect: Rect | null = null;
  private shownMoney = 0;
  private moneyView: BreakView | null = null;
  private pressK: { key: string; t: number } | null = null; // a break target squashing, by key (slot:0, cand:1, hire...)
  muteRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  bench: Rect = { x: 0, y: 0, w: 0, h: 0 }; // the bench panel, its STAFF tab included
  topBottom = 0; // y where the HUD's top block ends
  benchTop = 0;
  private tw = 50; // token width
  private th = 44; // token height
  private labelW = 56; // room for a token's two text lines
  private tokenCount = -1;
  private bigs: BigToast[] = [];
  private queue = new ToastQueue();
  private toastY = new WeakMap<ShownToast, number>();
  private pops: Pop[] = [];
  private shownRevenue = 0;
  private press: { kind: 'token' | 'button' | 'preset'; id: number; t: number } | null = null;
  sweep = -1;
  city = '';
  crewTitle = ''; // the line under POST YOUR CREW: the chosen preset, or which game of the season
  season: Season | null = null; // season mode's live season; null in ?mode=presets
  report: GameReport | null = null; // the game report on screen
  gameDay = 0; // the game's seed, shown on the presets screen so a game day can be replayed with another crew

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  resize(w: number, h: number, dpr: number) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const probe = document.getElementById('safe')!;
    const cs = getComputedStyle(probe);
    this.safe = {
      top: parseFloat(cs.paddingTop) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0,
      right: parseFloat(cs.paddingRight) || 0,
    };
    this.layout();
  }

  private layout() {
    const bw = Math.min(this.w - 16, 420);
    // Room for 6 tokens with 8 px gaps; never under 44 px.
    this.tw = Math.max(44, Math.min(56, (bw - 7 * 8) / 6));
    this.th = Math.max(44, this.tw - 6);
    // tab clearance, token, pips, two 14 px lines, padding
    const benchH = Math.ceil(16 + this.th + 44 + 8);
    this.benchTop = this.h - this.safe.bottom - benchH - 8;
    const bx = (this.w - bw) / 2;
    this.bench = { x: bx, y: this.benchTop - 12, w: bw, h: benchH + 12 };
    this.tokenCount = -1;
    this.topBottom = this.safe.top + 8 + 62 + 10 + 34;
    this.breakFrame = breakLayout({ w: this.w, h: this.h, safeTop: this.safe.top, safeBottom: this.safe.bottom });
    this.breakStandPts = standPoints(this.w, this.breakFrame.stage);
  }

  // As many tokens as there are staff (1–6), centred; fewer staff get wider spacing so names fit.
  private layoutTokens(n: number) {
    const bw = this.bench.w;
    const pitch = Math.min((bw - 8) / n, this.tw + 40);
    this.labelW = pitch - 4;
    this.tokens = Array.from({ length: n }, (_, i) => ({
      x: this.w / 2 + (i - (n - 1) / 2) * pitch - this.tw / 2, y: this.benchTop + 16, w: this.tw, h: this.th,
    }));
    this.tokenCount = n;
  }

  /** Small toasts queue (at most 2 visible); big ones play one at a time in the centre. */
  toast(text: string, color: number, big = false, sub?: string, dur = TOAST_DUR) {
    if (big) this.bigs.push({ text, sub, color, t: 0, dur });
    else this.queue.push({ text, color, dur });
  }

  /** A big toast that can't wait its turn (CLUTCH!): it shows now; the one it cut in front of finishes after. */
  cutIn(text: string, color: number, sub?: string, dur = TOAST_DUR) {
    this.bigs.unshift({ text, sub, color, t: 0, dur });
  }

  /** A fresh game: its number, and the money counter starts from zero instead of draining from the last total. */
  newGame(seed: number) {
    this.gameDay = seed;
    this.shownRevenue = 0;
  }

  clearToasts() {
    this.bigs = [];
    this.queue.clear();
  }

  pop(text: string, x: number, y: number, color: number = C.gold) {
    this.pops.push({ text, x, y, t: 0, color });
  }

  /** A pop over a staffer's bench token. */
  popToken(staffId: number, text: string, color: number = C.gold) {
    const r = this.tokens[staffId];
    if (r) this.pop(text, r.x + r.w / 2, r.y - 8, color);
  }

  pressToken(id: number) {
    this.press = { kind: 'token', id, t: 0.18 };
  }

  pressButton(id = 0) {
    this.press = { kind: 'button', id, t: 0.18 };
  }

  pressPreset(i: number) {
    this.press = { kind: 'preset', id: i, t: 0.18 };
  }

  /** Squash a break target: slot:<i>, token:<i>, stand:<f>, or a panel id. */
  pressKey(key: string) {
    this.pressK = { key, t: 0.18 };
  }

  private pressedK(key: string) {
    return this.pressK && this.pressK.key === key ? this.pressK.t / 0.18 : 0;
  }

  /** The break target under (x, y). An open card covers the stage (and the bench, when it reaches that far). */
  hitBreak(x: number, y: number): BreakHit | null {
    if (this.button && inRect(this.button, x, y, 6)) return { kind: 'kickoff' };
    const p = this.panelHits.find((r) => inRect(r, x, y, 2));
    if (p) return { kind: 'panel', id: p.id };
    if (this.cardRect && inRect(this.cardRect, x, y)) return null;
    const s = this.slotRects.findIndex((r) => inRect(r, x, y, 2));
    if (s >= 0) return { kind: 'slot', i: s };
    // a token plus its pips and name below, as on game day
    const t = this.benchTokens.findIndex((r) => x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 8 && y <= r.y + r.h + 40);
    if (t >= 0) return { kind: 'token', i: t };
    if (this.brkView?.panel !== 'none') return null;
    const f = standAt(this.standLayout, this.breakStandPts, x, y);
    return f == null ? null : { kind: 'stand', facility: f };
  }

  hitToken(x: number, y: number): number | null {
    // the token plus its pips and name below; a narrow side pad so neighbours never overlap
    for (let i = 0; i < this.tokens.length; i++) {
      const r = this.tokens[i];
      if (x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 8 && y <= r.y + r.h + 40) return i;
    }
    return null;
  }

  hitButton(x: number, y: number) {
    return !!this.button && inRect(this.button, x, y, 6);
  }

  hitAltButton(x: number, y: number) {
    return !!this.altButton && inRect(this.altButton, x, y, 6);
  }

  hitPreset(x: number, y: number): number | null {
    const i = this.presetButtons.findIndex((r) => inRect(r, x, y, 4));
    return i < 0 ? null : i;
  }

  hitMute(x: number, y: number) {
    return inRect(this.muteRect, x, y, 6);
  }

  // ---------- primitives ----------
  private shapePath(x: number, y: number, w: number, h: number, cut: number) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(x + cut, y);
    c.lineTo(x + w, y);
    c.lineTo(x + w, y + h - cut);
    c.lineTo(x + w - cut, y + h);
    c.lineTo(x, y + h);
    c.lineTo(x, y + cut);
    c.closePath();
  }

  panel(x: number, y: number, w: number, h: number, fill: number, cut = 10, shadow = 4, border = 3) {
    const c = this.ctx;
    if (shadow) {
      this.shapePath(x + shadow, y + shadow, w, h, cut);
      c.fillStyle = INK;
      c.fill();
    }
    this.shapePath(x, y, w, h, cut);
    c.fillStyle = hex(fill);
    c.fill();
    c.lineWidth = border;
    c.strokeStyle = INK;
    c.lineJoin = 'round';
    c.stroke();
  }

  text(s: string, x: number, y: number, size: number, fill: number, align: CanvasTextAlign = 'center', stroke = 3) {
    const c = this.ctx;
    this.texts.push(s);
    c.font = `${size}px ${FONT}`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    if (stroke) {
      c.lineWidth = stroke * 2;
      c.strokeStyle = INK;
      c.strokeText(s, x, y);
    }
    c.fillStyle = hex(fill);
    c.fillText(s, x, y);
  }

  private fit(s: string, size: number, maxW: number) {
    this.ctx.font = `${size}px ${FONT}`;
    const w = this.ctx.measureText(s).width;
    return w > maxW ? Math.max(14, Math.floor((size * maxW) / w)) : size;
  }

  private measure(s: string, size: number) {
    this.ctx.font = `${size}px ${FONT}`;
    return this.ctx.measureText(s).width;
  }

  // Text that may hold "→": Lilita One has no arrow glyph, so the arrow is drawn as a shape.
  private richWidth(s: string, size: number) {
    const parts = s.split('→');
    return parts.reduce((a, p) => a + this.measure(p, size), 0) + (parts.length - 1) * size * ARROW_W;
  }

  private richText(s: string, x: number, y: number, size: number, fill: number, stroke: number) {
    const parts = s.split('→');
    if (parts.length === 1) return this.text(s, x, y, size, fill, 'center', stroke);
    let px = x - this.richWidth(s, size) / 2;
    parts.forEach((p, i) => {
      this.text(p, px, y, size, fill, 'left', stroke);
      px += this.measure(p, size);
      if (i < parts.length - 1) {
        this.arrow(px + size * 0.1, y, size * 0.8, size * 0.62, fill, stroke);
        px += size * ARROW_W;
      }
    });
  }

  private arrow(x: number, y: number, w: number, h: number, fill: number, stroke: number) {
    const c = this.ctx;
    const shaft = h * 0.4, head = w * 0.48;
    c.beginPath();
    c.moveTo(x, y - shaft / 2);
    c.lineTo(x + w - head, y - shaft / 2);
    c.lineTo(x + w - head, y - h / 2);
    c.lineTo(x + w, y);
    c.lineTo(x + w - head, y + h / 2);
    c.lineTo(x + w - head, y + shaft / 2);
    c.lineTo(x, y + shaft / 2);
    c.closePath();
    c.lineJoin = 'round';
    if (stroke) {
      c.lineWidth = stroke * 2;
      c.strokeStyle = INK;
      c.stroke();
    }
    c.fillStyle = hex(fill);
    c.fill();
  }

  // A one-line 14 px label that fits maxW: the full text, else its first word, else trimmed letters.
  private shortLabel(s: string, maxW: number) {
    if (this.measure(s, 14) <= maxW) return s;
    let out = s.split(' ')[0];
    while (out.length > 1 && this.measure(out, 14) > maxW) out = out.slice(0, -1);
    return out;
  }

  // ---------- frame ----------
  draw(sim: Sim, screen: Screen, tags: Tag[], drag: DragState | null, posts: readonly PostScreen[], t: number, dt: number, muted: boolean) {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.button = null;
    this.altButton = null;
    this.presetButtons = [];
    this.crewChips = [];
    this.storyRows = [];
    this.gameRows = [];
    this.texts = [];
    this.slotRects = [];
    this.standHits = [];
    this.benchTokens = [];
    this.panelHits = [];
    this.cardRect = null;
    this.drawnFor = viewKey(screen, this.brkView);
    if (this.tokenCount !== sim.staff.length) this.layoutTokens(sim.staff.length);
    if (this.press) {
      this.press.t -= dt;
      if (this.press.t <= 0) this.press = null;
    }
    if (this.pressK) {
      this.pressK.t -= dt;
      if (this.pressK.t <= 0) this.pressK = null;
    }
    if (this.w > this.h * 1.05) return this.rotatePrompt();
    if (screen === 'loading' || !this.fontReady) return this.loading(t);
    this.vignette();
    if (this.sweep >= 0) this.drawSweep();
    if (screen === 'presets') return this.presets(t);
    if (screen === 'intro') return this.intro(t);
    if (screen === 'break') return this.breakScreen(t, dt);
    if (screen === 'summary') return this.wrapUp();
    if (screen === 'posting') {
      this.postLabels(posts, drag, true);
      this.postingHeader(t);
      this.benchPanel(sim, drag, t, tags, screen);
      if (drag) this.dragGhost(sim, drag, screen);
      return;
    }
    this.scorebug(sim);
    this.moodRow(sim, t, dt, muted);
    if (screen === 'play') {
      if (drag) this.postLabels(posts, drag, false);
      this.drawTags(sim, tags, drag, t);
      this.benchPanel(sim, drag, t, tags, screen);
    }
    this.drawPops(dt);
    this.drawToasts(dt, !!drag);
    if (drag) this.dragGhost(sim, drag, screen);
    if (screen === 'final') this.finalScreen(sim, t);
    if (screen === 'report') this.reportCard(sim, t);
    if (screen === 'relocated') this.relocated(t, !this.season); // in a season the vans play, then the report
  }

  private vig: HTMLCanvasElement | null = null;
  private vignette() {
    // drawn once per size into an offscreen canvas, then blitted (cheap on phones)
    if (!this.vig || this.vig.width !== this.canvas.width || this.vig.height !== this.canvas.height) {
      this.vig = document.createElement('canvas');
      this.vig.width = this.canvas.width;
      this.vig.height = this.canvas.height;
      const v = this.vig.getContext('2d')!;
      const W = this.vig.width, H = this.vig.height;
      const g = v.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.72);
      g.addColorStop(0, 'rgba(27,26,46,0)');
      g.addColorStop(1, 'rgba(27,26,46,0.38)');
      v.fillStyle = g;
      v.fillRect(0, 0, W, H);
    }
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.drawImage(this.vig, 0, 0);
    this.ctx.restore();
  }

  private drawSweep() {
    const c = this.ctx;
    const k = this.sweep;
    const x = -this.w * 0.6 + k * this.w * 2.2;
    c.save();
    c.globalAlpha = 0.55 * Math.sin(k * Math.PI);
    c.fillStyle = hex(C.cream);
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x + 70, 0);
    c.lineTo(x + 70 - this.h * 0.5, this.h);
    c.lineTo(x - this.h * 0.5, this.h);
    c.closePath();
    c.fill();
    c.restore();
  }

  private loading(t: number) {
    const c = this.ctx;
    c.fillStyle = hex(C.skyDay);
    c.fillRect(0, 0, this.w, this.h);
    if (!this.fontReady) return;
    const y = this.h / 2 + Math.abs(Math.sin(t * 6)) * -24;
    drawIcon(c, 'american-football-ball', this.w / 2, y - 40, 56, hex(C.skinB), INK, 3);
    this.text('LOADING THE STADIUM', this.w / 2, this.h / 2 + 30, 22, C.cream);
  }

  private rotatePrompt() {
    const c = this.ctx;
    c.fillStyle = INK;
    c.fillRect(0, 0, this.w, this.h);
    if (!this.fontReady) return;
    this.panel(this.w / 2 - 160, this.h / 2 - 50, 320, 100, C.home, 12);
    this.text('TURN YOUR PHONE', this.w / 2, this.h / 2 - 14, 26, C.cream);
    this.text('UPRIGHT TO PLAY', this.w / 2, this.h / 2 + 18, 22, C.gold);
  }

  private scorebug(sim: Sim) {
    const W = Math.min(this.w - 16, 400);
    const x0 = (this.w - W) / 2;
    const y0 = this.safe.top + 8;
    const H = 62;
    const side = W * 0.37;
    const mid = W - side * 2;
    this.panel(x0, y0, W, H, C.ink, 12, 5, 3);
    // home
    this.panel(x0 + 4, y0 + 4, side - 6, H - 8, C.home, 9, 0, 2);
    this.text(TEAM.home.name, x0 + 14, y0 + 19, 15, C.cream, 'left', 2);
    this.text(String(sim.score.home), x0 + side - 12, y0 + H / 2 + 2, 34, C.cream, 'right', 3);
    // away
    const ax = x0 + side + mid + 2;
    this.panel(ax, y0 + 4, side - 6, H - 8, C.away, 9, 0, 2);
    this.text(TEAM.away.name, ax + side - 16, y0 + 19, 15, C.cream, 'right', 2);
    this.text(String(sim.score.away), ax + 10, y0 + H / 2 + 2, 34, C.cream, 'left', 3);
    // clock
    const cx = x0 + side + mid / 2;
    let top = '', bottom = '';
    switch (sim.phase) {
      case 'title':
      case 'pregame':
        top = 'GATES';
        bottom = `0:${String(Math.ceil(Math.max(0, sim.phaseTimeLeft()))).padStart(2, '0')}`;
        break;
      case 'half':
        top = 'HALF';
        bottom = `0:${String(Math.ceil(Math.max(0, sim.phaseTimeLeft()))).padStart(2, '0')}`;
        break;
      case 'final':
      case 'relocated':
        top = 'FINAL';
        bottom = '0:00';
        break;
      default: {
        top = sim.phase.toUpperCase();
        const s = Math.ceil(sim.quarterClock);
        bottom = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      }
    }
    this.text(top, cx, y0 + 19, 15, C.gold, 'center', 2);
    this.text(bottom, cx, y0 + 42, 22, C.cream, 'center', 2);
    // possession
    const d = sim.currentDrive();
    if (d) {
      const px = d.team === 'home' ? x0 + side - 54 : ax + 44;
      drawIcon(this.ctx, 'american-football-ball', px, y0 + 44, 16, hex(C.gold), INK, 1.5);
    }
  }

  private moodRow(sim: Sim, t: number, dt: number, muted: boolean) {
    const W = Math.min(this.w - 16, 400);
    const x0 = (this.w - W) / 2;
    const y = this.safe.top + 8 + 62 + 12;
    const H = 32;
    const muteW = 40;
    const moneyW = Math.min(124, W * 0.32);
    const barW = W - moneyW - muteW - 16;
    const m = sim.mood;
    const danger = m < 22 && sim.phase !== 'title';
    const shake = danger ? Math.sin(t * 40) * 1.5 : 0;
    this.panel(x0 + shake, y, barW, H, C.cream, 8, 4, 3);
    const fill = m >= 55 ? C.good : m >= 30 ? C.gold : C.bad;
    const innerW = Math.max(0, (barW - 8) * (m / 100));
    const c = this.ctx;
    if (innerW > 2) {
      c.fillStyle = hex(fill);
      c.fillRect(x0 + 4 + shake, y + 4, innerW, H - 8);
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.fillRect(x0 + 4 + shake, y + 4, innerW, 5);
    }
    this.text('FAN MOOD', x0 + 12 + shake, y + H / 2 + 1, 15, danger && Math.sin(t * 12) > 0 ? C.bad : C.cream, 'left', 2.5);
    // money
    this.shownRevenue += (sim.revenue - this.shownRevenue) * Math.min(1, dt * 6);
    const mx = x0 + barW + 8;
    this.panel(mx, y, moneyW, H, C.asphalt, 8, 4, 3);
    drawIcon(c, 'two-coins', mx + 16, y + H / 2, 20, hex(C.gold), INK, 1.5);
    const money = '$' + Math.round(this.shownRevenue).toLocaleString('en-US');
    this.text(money, mx + moneyW - 8, y + H / 2 + 1, this.fit(money, 19, moneyW - 34), C.gold, 'right', 2.5);
    // mute
    const ux = mx + moneyW + 8;
    this.muteRect = { x: ux - 2, y: y - 6, w: muteW + 4, h: 44 };
    this.panel(ux, y, muteW, H, muted ? C.concrete : C.home, 6, 4, 3);
    drawIcon(c, 'sound-on', ux + muteW / 2, y + H / 2, 22, hex(C.cream), INK, 1.5);
    if (muted) {
      c.strokeStyle = INK;
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(ux + 8, y + 6);
      c.lineTo(ux + muteW - 8, y + H - 6);
      c.stroke();
    }
  }

  private drawTags(sim: Sim, tags: Tag[], drag: DragState | null, t: number) {
    const c = this.ctx;
    for (const g of tags) {
      const hot = !!drag && drag.target.kind === 'problem' && drag.target.id === g.id;
      const small = g.size === 'small';
      // small trouble reads smaller and calm; big trouble pulses until someone takes it
      const pulse = !small && !g.assigned ? 1 + 0.06 * Math.sin(t * 7 + g.id) : 1;
      const s = (small ? 0.8 : pulse) * (drag ? 1.15 : 1) * (hot ? 1.2 : 1);
      const shake = !small && g.age > 12 && !g.assigned ? Math.sin(t * 30 + g.id) * 2 : 0;
      const w = 60 * s, h = 36 * s;
      const gx = Math.max(w / 2 + 6, Math.min(this.w - w / 2 - 6, g.x));
      const x = gx - w / 2 + shake;
      const y = g.y - h - 14;
      this.panel(x, y, w, h, hot ? C.gold : C.trouble, 8, 3, 3);
      drawIcon(c, PROBLEM_ICON[g.kind], x + h / 2 + 2, y + h / 2, h * 0.72, hex(C.cream), INK, 2);
      const need = KIND_OF[g.kind];
      const rx = x + w - h / 2 - 2;
      c.beginPath();
      c.arc(rx, y + h / 2, h * 0.36, 0, Math.PI * 2);
      c.fillStyle = hex(LOOK[need].color);
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = INK;
      c.stroke();
      drawIcon(c, LOOK[need].icon, rx, y + h / 2, h * 0.5, INK_ICON.has(need) ? INK : hex(C.cream));
      // pointer
      c.beginPath();
      const px = Math.max(x + 10, Math.min(x + w - 10, g.x));
      c.moveTo(px - 7 + shake, y + h);
      c.lineTo(px + 7 + shake, y + h);
      c.lineTo(px + shake, y + h + 10);
      c.closePath();
      c.fillStyle = hex(hot ? C.gold : C.trouble);
      c.fill();
      c.stroke();
      if (g.assigned) {
        const bw = w;
        this.panel(x, y - 14, bw, 10, C.ink, 3, 0, 2);
        c.fillStyle = hex(C.good);
        c.fillRect(x + 2, y - 12, (bw - 4) * Math.min(1, g.progress), 6);
      } else if (drag) {
        // how long the dragged staffer would take to have it fixed
        const eta = sim.etaTo(drag.staffId, g.id);
        if (Number.isFinite(eta)) this.text(Math.ceil(eta) + 's', gx, y - 14, hot ? 24 : 19, hot ? C.gold : C.cream, 'center', 3);
      }
    }
  }

  // Post ids at the post markers (all of them on the posting screen; only the hot one mid-game).
  private postLabels(posts: readonly PostScreen[], drag: DragState | null, all: boolean) {
    const c = this.ctx;
    const hotId = drag && drag.target.kind === 'post' ? drag.target.id : null;
    for (const p of posts) {
      const hot = p.id === hotId;
      if (!all && !hot) continue;
      if (hot) {
        c.beginPath();
        c.ellipse(p.x, p.y, 24, 16, 0, 0, Math.PI * 2);
        c.lineWidth = 7;
        c.strokeStyle = INK;
        c.stroke();
        c.lineWidth = 4;
        c.strokeStyle = hex(C.gold);
        c.stroke();
      }
      // below the ring, unless that would run into the bench
      const ly = p.y + 24 > this.bench.y - 10 ? p.y - 26 : p.y + 24;
      this.text(p.id, p.x, ly, hot ? 20 : 14, hot ? C.gold : C.cream, 'center', 2.5);
    }
  }

  private benchPanel(sim: Sim, drag: DragState | null, t: number, tags: Tag[], screen: Screen) {
    const { x: bx, w: bw } = this.bench;
    const by = this.benchTop;
    this.panel(bx, by, bw, this.h - this.safe.bottom - 8 - by, C.cream, 12, 5, 3);
    this.panel(bx + 10, by - 12, 92, 24, C.home, 6, 3, 2.5);
    this.text('STAFF', bx + 56, by, 16, C.cream, 'center', 2);
    const wanted = new Set(tags.filter((g) => !g.assigned).map((g) => KIND_OF[g.kind]));
    sim.staff.forEach((s, i) => {
      const r = this.tokens[i];
      if (r) this.token(sim, s, r, drag, t, wanted, screen);
    });
  }

  private token(sim: Sim, s: StaffMember, r: Rect, drag: DragState | null, t: number, wanted: Set<XpKind>, screen: Screen) {
    const c = this.ctx;
    const i = s.id;
    const spec = primarySpecialty(s);
    const look = LOOK[spec];
    const pressed = this.press && this.press.kind === 'token' && this.press.id === i ? this.press.t / 0.18 : 0;
    const dragging = !!drag && drag.staffId === i;
    const avail = screen === 'posting' || sim.canAssign(i);
    const sq = 1 - pressed * 0.12;
    const w = r.w * (1 + pressed * 0.12), h = r.h * sq;
    const x = r.x + (r.w - w) / 2, y = r.y + (r.h - h);
    const cx = r.x + r.w / 2;
    if (screen === 'play' && avail && s.specialties.some((k) => wanted.has(k)) && !dragging) {
      const p = 0.5 + 0.5 * Math.sin(t * 8);
      this.panel(x - 5 - p * 2, y - 5 - p * 2, w + 10 + p * 4, h + 10 + p * 4, C.gold, 12, 0, 3);
    }
    this.panel(x, y, w, h, dragging ? C.concrete : look.color, 10, 4, 3);
    if (!dragging) {
      const ink = INK_ICON.has(spec);
      drawIcon(c, look.icon, cx, y + h / 2, h * 0.66, ink ? INK : hex(C.cream), ink ? undefined : INK, 2);
    }
    if (!avail) {
      c.fillStyle = 'rgba(27,26,46,0.55)';
      this.shapePath(x, y, w, h, 10);
      c.fill();
      if (s.state === 'work') {
        const p = s.problemId != null ? (sim.problems.find((p) => p.id === s.problemId)?.progress ?? 0) : 1 - s.workT / LINE_WORK_S;
        c.fillStyle = hex(C.good);
        c.fillRect(x + 6, y + h - 12, (w - 12) * Math.min(1, p), 6);
      }
    }
    // level pips
    const lv = level(s);
    const py = r.y + r.h + 8;
    for (let k = 0; k < lv; k++) {
      c.beginPath();
      c.arc(cx + (k - (lv - 1) / 2) * 9, py, 3.2, 0, Math.PI * 2);
      c.fillStyle = hex(C.gold);
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = INK;
      c.stroke();
    }
    // name, then post or what they're doing
    let state = s.postId;
    let sc: number = C.home;
    if (s.state === 'run') { state = 'RUNNING'; sc = C.away; }
    else if (s.state === 'work') { state = 'FIXING'; sc = C.away; }
    else if (s.state === 'move') { state = 'MOVING'; sc = C.away; }
    this.text(this.shortLabel(s.name.toUpperCase(), this.labelW), cx, r.y + r.h + 22, 14, C.ink, 'center', 0);
    this.text(this.shortLabel(state, this.labelW), cx, r.y + r.h + 38, 14, sc, 'center', 0);
  }

  private dragGhost(sim: Sim, d: DragState, screen: Screen) {
    const s = sim.staff[d.staffId];
    if (!s) return;
    const spec = primarySpecialty(s);
    const size = 64;
    const x = d.x - size / 2, y = d.y - GHOST_DY - size / 2;
    // go see-through over a target so the tag or post stays readable
    this.ctx.globalAlpha = d.target.kind !== 'cancel' ? 0.55 : 1;
    this.panel(x, y, size, size - 6, LOOK[spec].color, 10, 6, 3);
    drawIcon(this.ctx, LOOK[spec].icon, d.x, y + (size - 6) / 2, 42, INK_ICON.has(spec) ? INK : hex(C.cream));
    this.ctx.globalAlpha = 1;
    if (d.target.kind === 'cancel') {
      const home = inRect(this.bench, d.x, d.y - GHOST_DY);
      const hint = home ? 'BACK TO THE BENCH' : screen === 'posting' ? 'DROP ON A POST' : 'DROP ON TROUBLE OR A POST';
      this.text(hint, this.w / 2, this.bench.y - 18, this.fit(hint, 18, this.w - 24), C.cream);
    }
  }

  private drawPops(dt: number) {
    for (const p of this.pops) {
      p.t += dt;
      const k = p.t / 1.1;
      const s = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.5);
      const half = this.measure(p.text, 24 * s) / 2 + 6;
      const x = Math.max(half, Math.min(this.w - half, p.x)); // keep pops over edge tokens on screen
      this.ctx.globalAlpha = Math.max(0, 1 - Math.max(0, k - 0.6) / 0.4);
      this.text(p.text, x, p.y - k * 50, 24 * s, p.color);
      this.ctx.globalAlpha = 1;
    }
    this.pops = this.pops.filter((p) => p.t < 1.1);
  }

  // One line at 17 px (down to 15); longer copy breaks after its arrow, or at the middle space, onto two lines.
  private toastLines(s: string, maxW: number): { lines: string[]; size: number } {
    for (const size of [17, 16, 15]) if (this.richWidth(s, size) <= maxW) return { lines: [s], size };
    let a: string, b: string;
    const ai = s.indexOf(' → ');
    if (ai >= 0) {
      a = s.slice(0, ai + 2);
      b = s.slice(ai + 3);
    } else {
      const mid = s.length / 2;
      let cut = -1;
      for (let i = 0; i < s.length; i++) if (s[i] === ' ' && (cut < 0 || Math.abs(i - mid) < Math.abs(cut - mid))) cut = i;
      if (cut < 0) return { lines: [s], size: 14 };
      a = s.slice(0, cut);
      b = s.slice(cut + 1);
    }
    let size = 16;
    while (size > 14 && Math.max(this.richWidth(a, size), this.richWidth(b, size)) > maxW) size--;
    return { lines: [a, b], size };
  }

  // Mid-drag the small toasts go see-through: they sit over the north stands and must never hide a target.
  private drawToasts(dt: number, dim: boolean) {
    const c = this.ctx;
    const fade = dim ? 0.25 : 1;
    this.queue.update(dt);
    let slot = this.topBottom + 6;
    for (const e of this.queue.shown) {
      const dur = e.spec.dur ?? TOAST_DUR;
      const maxW = Math.min(this.w - 24, 360);
      const { lines, size } = this.toastLines(e.spec.text, maxW - 24);
      const tw = Math.max(...lines.map((l) => this.richWidth(l, size)));
      const w = Math.min(maxW, tw + 28);
      const h = lines.length === 1 ? 32 : 52;
      // slide up when the one above leaves
      const prev = this.toastY.get(e) ?? slot;
      const y = prev + (slot - prev) * Math.min(1, dt * 12);
      this.toastY.set(e, y);
      const k = Math.min(1, e.t / 0.18);
      const s = k < 1 ? 0.5 + k * 0.65 : 1.15 - Math.min(0.15, (e.t - 0.18) * 1.5);
      c.globalAlpha = fade * Math.max(0, e.t > dur - 0.25 ? (dur - e.t) / 0.25 : 1);
      c.save();
      c.translate(this.w / 2, y + h / 2);
      c.scale(s, s);
      this.panel(-w / 2, -h / 2, w, h, e.spec.color, 8, 4, 3);
      lines.forEach((l, i) => this.richText(l, 0, (i - (lines.length - 1) / 2) * (size + 4) + 1, size, C.cream, 2.5));
      c.restore();
      c.globalAlpha = 1;
      slot += h + 8;
    }
    const big = this.bigs[0];
    if (big) {
      big.t += dt;
      const k = big.t;
      // squash in, hold, stretch out
      let sx = 1, sy = 1;
      if (k < 0.12) { sx = 0.3 + (k / 0.12) * 1.0; sy = 1.6 - (k / 0.12) * 0.8; }
      else if (k < 0.3) { const q = (k - 0.12) / 0.18; sx = 1.3 - q * 0.3; sy = 0.8 + q * 0.2; }
      const out = big.t > big.dur - 0.2 ? Math.max(0, (big.dur - big.t) / 0.2) : 1;
      c.save();
      c.translate(this.w / 2, this.h * 0.43);
      c.scale(sx, sy * out + (1 - out) * 0.1);
      c.rotate(-0.06);
      const size = this.fit(big.text, 52, this.w - 40);
      this.text(big.text, 4, 5, size, C.ink, 'center', 0);
      this.text(big.text, 0, 0, size, big.color, 'center', 4);
      if (big.sub) this.text(big.sub, 0, size * 0.85, 20, C.cream, 'center', 3);
      c.restore();
      if (big.t >= big.dur) this.bigs.shift();
    }
  }

  // id 0 is the main button (58 px tall); id 1 the second, smaller one (48 px). Both keep 12+ px apart when stacked.
  private button_(label: string, cx: number, cy: number, w: number, fill: number, id = 0) {
    const H = id === 0 ? 58 : 48;
    const p = this.press && this.press.kind === 'button' && this.press.id === id ? this.press.t / 0.18 : 0;
    const h = H * (1 - p * 0.15);
    const ww = w * (1 + p * 0.08);
    const r = { x: cx - w / 2, y: cy - H / 2, w, h: H };
    if (id === 0) this.button = r;
    else this.altButton = r;
    this.panel(cx - ww / 2, cy - h / 2 + p * 6, ww, h, fill, 12, 6 - p * 4, 3);
    this.text(label, cx, cy + 2 + p * 6, this.fit(label, id === 0 ? 26 : 22, ww - 24), C.cream, 'center', 3);
  }

  // The logo over the darkened stadium. Returns the y under it.
  private logo(t: number) {
    const c = this.ctx;
    const cx = this.w / 2;
    const top = this.safe.top + Math.max(32, this.h * 0.06);
    c.fillStyle = 'rgba(27,26,46,0.35)';
    c.fillRect(0, 0, this.w, this.h);
    const wob = Math.sin(t * 2.2) * 0.03;
    c.save();
    c.translate(cx, top + 40);
    c.rotate(-0.05 + wob);
    const s1 = this.fit('STADIUM', 64, this.w - 40);
    this.text('STADIUM', 5, 6, s1, C.ink, 'center', 0);
    this.text('STADIUM', 0, 0, s1, C.gold, 'center', 4);
    this.text('TYCOON', 5, s1 * 0.95 + 6, s1, C.ink, 'center', 0);
    this.text('TYCOON', 0, s1 * 0.95, s1, C.cream, 'center', 4);
    c.restore();
    return top + 40 + 64 * 1.7;
  }

  // Title layout: the logo and the game-day banner. Returns the y under the banner.
  private titleTop(t: number) {
    const cx = this.w / 2;
    const py = this.logo(t);
    // the game day's number: the same number is the same game, whichever crew runs it
    const day = `GAME DAY #${this.gameDay}`;
    const match = `${TEAM.home.name} vs ${TEAM.away.name}`;
    this.panel(cx - 150, py, 300, 52, C.home, 8, 4, 3);
    this.text(day, cx, py + 17, this.fit(day, 20, 280), C.gold, 'center', 2.5);
    this.text(match, cx, py + 37, this.fit(match, 16, 280), C.cream, 'center', 2);
    return py + 52;
  }

  private presets(t: number) {
    const cx = this.w / 2;
    const top = this.titleTop(t);
    const lw = Math.min(this.w - 32, 340);
    const bh = 70, gap = 14;
    this.text('PICK YOUR CREW', cx, top + 30, 22, C.cream, 'center', 3);
    const listY = top + 52;
    PRESETS.forEach((p, i) => {
      const y = listY + i * (bh + gap);
      const r = { x: cx - lw / 2, y, w: lw, h: bh };
      this.presetButtons.push(r);
      const k = this.press && this.press.kind === 'preset' && this.press.id === i ? this.press.t / 0.18 : 0;
      const hh = bh * (1 - k * 0.1), ww = lw * (1 + k * 0.04);
      const yy = y + (bh - hh) + k * 4;
      this.panel(cx - ww / 2, yy, ww, hh, C.home, 12, 6 - k * 4, 3);
      this.text(p.title, cx, yy + hh * 0.36, this.fit(p.title, 22, ww - 28), C.gold, 'center', 3);
      const blurb = p.blurb.toUpperCase();
      this.text(blurb, cx, yy + hh * 0.72, this.fit(blurb, 15, ww - 28), C.cream, 'center', 2.5);
    });
    this.howTo(listY + PRESETS.length * (bh + gap) + 10, lw);
    this.credits();
  }

  // How to play, under y, as many rows as fit above the credits (none when fewer than two fit).
  private howTo(ry: number, lw: number) {
    const c = this.ctx;
    const cx = this.w / 2;
    const credits = this.h - this.safe.bottom - 44;
    const rows: [IconName, string, string, number][] = [
      ['water-splash', 'TROUBLE ERUPTS ALL GAME', 'SMALL TROUBLE LEFT ALONE TURNS BIG', C.trouble],
      ['monkey-wrench', 'DRAG STAFF ONTO IT', 'THE MATCHING SPECIALIST IS FASTEST', C.water],
      ['trophy', 'KEEP FAN MOOD UP', 'HIT ZERO AND THE TEAM MOVES AWAY', C.gold],
    ];
    const rowH = 50;
    const fit = Math.min(rows.length, Math.floor((credits - 10 - ry - 12) / rowH));
    if (fit >= 2) {
      const shown = rows.slice(0, fit);
      this.panel(cx - lw / 2, ry, lw, shown.length * rowH + 10, C.cream, 12, 5, 3);
      shown.forEach(([icon, a, b, col], i) => {
        const y = ry + 5 + i * rowH;
        c.beginPath();
        c.arc(cx - lw / 2 + 30, y + rowH / 2, 18, 0, Math.PI * 2);
        c.fillStyle = hex(col);
        c.fill();
        c.lineWidth = 3;
        c.strokeStyle = INK;
        c.stroke();
        drawIcon(c, icon, cx - lw / 2 + 30, y + rowH / 2, 24, hex(C.cream), INK, 1.5);
        this.text(a, cx - lw / 2 + 58, y + 16, this.fit(a, 17, lw - 72), C.ink, 'left', 0);
        this.text(b, cx - lw / 2 + 58, y + 35, this.fit(b, 14, lw - 72), C.home, 'left', 0);
      });
    }
  }

  private credits() {
    const cx = this.w / 2;
    this.text('ICONS: GAME-ICONS.NET (CC BY 3.0)', cx, this.h - this.safe.bottom - 32, 14, C.cream, 'center', 2);
    this.text('PROPS: KENNEY (CC0)', cx, this.h - this.safe.bottom - 14, 14, C.cream, 'center', 2);
  }

  // Posting: header and PLAY BALL where the scorebug sits, a hint where the mood row sits.
  private postingHeader(t: number) {
    const W = Math.min(this.w - 16, 400);
    const x0 = (this.w - W) / 2;
    const y0 = this.safe.top + 8;
    const H = 62;
    const btnW = Math.min(150, W * 0.42);
    const hw = W - btnW - 12;
    this.panel(x0, y0, hw, H, C.home, 12, 5, 3);
    this.text('POST YOUR CREW', x0 + hw / 2, y0 + 22, this.fit('POST YOUR CREW', 22, hw - 20), C.cream, 'center', 3);
    if (this.crewTitle) this.text(this.crewTitle, x0 + hw / 2, y0 + 45, this.fit(this.crewTitle, 15, hw - 20), C.gold, 'center', 2.5);
    this.button_('PLAY BALL', x0 + W - btnW / 2, y0 + H / 2 + Math.sin(t * 5) * 2, btnW, C.good);
    this.text('DRAG STAFF ONTO A RING', this.w / 2, y0 + H + 28, 18, C.cream, 'center', 3);
    // Fans expect more: from game 3 a small fix pays less mood (the table the sim pays from), so say so.
    const s = this.season;
    const pays = s && s.game >= 2 ? SEASON.fixMood[s.game]?.small : undefined;
    if (pays !== undefined && pays < DEFAULT_FIX_MOOD.small) {
      const line = `FANS EXPECT MORE: FIXES +${pays}`;
      const lw = Math.min(W, this.measure(line, 15) + 28);
      this.panel(this.w / 2 - lw / 2, y0 + H + 40, lw, 26, C.cream, 8, 3, 2);
      this.text(line, this.w / 2, y0 + H + 53, 15, C.ink, 'center', 0);
    }
  }

  private finalScreen(sim: Sim, t: number) {
    const c = this.ctx;
    c.fillStyle = 'rgba(27,26,46,0.45)';
    c.fillRect(0, 0, this.w, this.h);
    const cx = this.w / 2;
    const pw = Math.min(this.w - 32, 340);
    // The crew's banked growth sits between the star hint and the buttons, two chips a row. On short screens the
    // card drops its stat lines, then the crew; the buttons always fit (finalLayout).
    const L = finalLayout({ h: this.h, topBottom: this.topBottom, safeBottom: this.safe.bottom, staff: sim.staff.length });
    const { py, ph } = L;
    this.panel(cx - pw / 2, py, pw, ph, C.cream, 14, 6, 3);
    this.panel(cx - 80, py - 20, 160, 40, C.home, 8, 4, 3);
    this.text('FINAL', cx, py + 1, 26, C.cream);
    const won = sim.score.home > sim.score.away;
    this.text(`${TEAM.home.name} ${sim.score.home}  -  ${sim.score.away} ${TEAM.away.name}`, cx, py + 46, this.fit(`${TEAM.home.name} ${sim.score.home}  -  ${sim.score.away} ${TEAM.away.name}`, 22, pw - 30), won ? C.home : C.away, 'center', 0);
    for (let i = 0; i < 3; i++) {
      const on = i < sim.stars;
      const pop = Math.min(1, Math.max(0, (t - i * 0.25) * 4));
      const s = on ? 54 * (pop < 1 ? 0.5 + pop * 0.7 : 1.05 + Math.sin(t * 4 + i) * 0.04) : 46;
      drawIcon(c, 'round-star', cx + (i - 1) * 74, py + 104, s, on ? hex(C.gold) : hex(C.concrete), INK, 3);
    }
    const lines: [string, string][] = [
      ['FAN MOOD', String(Math.round(sim.mood))],
      ['GATE + CONCESSIONS', '$' + sim.revenue.toLocaleString('en-US')],
      ['TROUBLE HANDLED', String(sim.fixedCount)],
    ];
    if (L.tier !== 'compact') {
      lines.forEach(([a, b], i) => {
        const y = py + 156 + i * 30;
        this.text(a, cx - pw / 2 + 22, y, 16, C.ink, 'left', 0);
        this.text(b, cx + pw / 2 - 22, y, 18, C.home, 'right', 0);
      });
      const hint = sim.stars >= 3 ? 'A PERFECT GAME DAY' : sim.mood < 45 ? '2 STARS: FINISH WITH FAN MOOD 45+' : `3 STARS: MOOD 70+ AND $${(REVENUE_TARGET / 1000).toFixed(0)}K+`;
      this.text(hint, cx, py + 252, this.fit(hint, 15, pw - 24), C.away, 'center', 0);
    }
    const cw = (pw - 44 - 8) / 2;
    this.crewChips = L.tier === 'bare' ? [] : sim.staff.map((m, i) => {
      const r = { x: cx - pw / 2 + 22 + (i % 2) * (cw + 8), y: L.crewTop + Math.floor(i / 2) * (L.chipH + 5), w: cw, h: L.chipH };
      this.crewChip(m, r, sim.clutchHero === m.id);
      return r;
    });
    this.button_('NEXT GAME DAY', cx, L.buttonY, pw - 60, C.good);
    this.button_('SAME GAME, NEW CREW', cx, L.altY, pw - 60, C.home, 1);
  }

  // One staffer on the final card: name (a star for the clutch hero), applied level pips, a bar toward the next
  // level, and what's banked for the break.
  private crewChip(m: StaffMember, r: Rect, hero: boolean) {
    const c = this.ctx;
    const badge = growthBadge(m);
    this.panel(r.x, r.y, r.w, r.h, badge ? C.seat : C.cream, 6, 2, 2);
    const top = r.y + Math.min(12, r.h * 0.3);
    let nx = r.x + 8;
    if (hero) {
      drawIcon(c, 'round-star', nx + 7, top, 16, hex(C.gold), INK, 2);
      nx += 20;
    }
    const lv = level(m);
    const pipsW = lv * 7;
    this.text(this.shortLabel(m.name.toUpperCase(), r.x + r.w - 10 - pipsW - 4 - nx), nx, top + 1, 13, C.ink, 'left', 0);
    for (let k = 0; k < lv; k++) {
      c.beginPath();
      c.arc(r.x + r.w - 10 - pipsW + 3.5 + k * 7, top, 2.6, 0, Math.PI * 2);
      c.fillStyle = hex(C.gold);
      c.fill();
      c.lineWidth = 1.2;
      c.strokeStyle = INK;
      c.stroke();
    }
    const bx = r.x + 8;
    const bw = r.w - 16;
    const by = top + 7;
    const p = levelProgress(m);
    c.fillStyle = hex(C.concrete);
    c.fillRect(bx, by, bw, 5);
    c.fillStyle = hex(p >= 1 ? C.good : C.gold);
    c.fillRect(bx, by, bw * p, 5);
    c.lineWidth = 1.2;
    c.strokeStyle = INK;
    c.strokeRect(bx, by, bw, 5);
    if (badge) this.text(badge, r.x + r.w / 2, r.y + r.h - 7, this.fit(badge, 11, r.w - 12), badge === 'SPECIALTY READY' ? C.home : C.away, 'center', 0);
  }

  // ---------- season cards ----------
  private dim(alpha = 0.45) {
    this.ctx.fillStyle = `rgba(27,26,46,${alpha})`;
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  // A card's title tab, straddling its top edge.
  private tab(label: string, cx: number, py: number) {
    const w = Math.min(this.w - 48, Math.max(160, this.measure(label, 26) + 40));
    this.panel(cx - w / 2, py - 20, w, 40, C.home, 8, 4, 3);
    this.text(label, cx, py + 1, this.fit(label, 26, w - 24), C.cream);
  }

  // Copy that fits maxW: one line at `size` (shrinking to 14), else two lines broken at a space, the second cut short
  // when it still runs over.
  private wrap(s: string, maxW: number, size = 15): Wrapped {
    for (let z = size; z >= 14; z--) if (this.measure(s, z) <= maxW) return { lines: [s], size: z };
    const words = s.split(' ');
    let a = words[0];
    let i = 1;
    while (i < words.length && this.measure(`${a} ${words[i]}`, size) <= maxW) a += ` ${words[i++]}`;
    let b = words.slice(i).join(' ');
    if (this.measure(b, size) > maxW) {
      while (b.length > 1 && this.measure(`${b}...`, size) > maxW) b = b.slice(0, -1);
      b = `${b.trimEnd()}...`;
    }
    return { lines: [a, b], size };
  }

  // A staffer's name, left-aligned at x: at `size` (down to 14) within maxW, else cut to what fits. Returns its width.
  private staffName(m: StaffMember, x: number, y: number, size: number, maxW: number) {
    const name = m.name.toUpperCase();
    const z = this.fit(name, size, maxW);
    const shown = this.measure(name, z) <= maxW ? name : this.shortLabel(name, maxW);
    this.text(shown, x, y, z, C.ink, 'left', 0);
    return this.measure(shown, z);
  }

  // Level pips, left to right from x.
  private pips(x: number, y: number, lv: number) {
    const c = this.ctx;
    for (let k = 0; k < lv; k++) {
      c.beginPath();
      c.arc(x + k * 8, y, 3, 0, Math.PI * 2);
      c.fillStyle = hex(C.gold);
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = INK;
      c.stroke();
    }
  }

  // Season mode's first screen: the logo, then the season card (its number on the tab, the pitch, the four starters,
  // START SEASON), how to play when there's room, and the credits.
  private intro(t: number) {
    const s = this.season;
    if (!s) return;
    const cx = this.w / 2;
    const pw = Math.min(this.w - 32, 340);
    const py = this.logo(t) + 24;
    const cw = (pw - 44 - 8) / 2;
    const ch = 58;
    const chipsTop = py + 58;
    const buttonY = chipsTop + Math.ceil(s.crew.length / 2) * (ch + 6) - 6 + 12 + 29;
    const ph = buttonY + 29 + 16 - py;
    this.panel(cx - pw / 2, py, pw, ph, C.cream, 14, 6, 3);
    this.tab(`SEASON #${s.seed}`, cx, py);
    const pitch = 'EIGHT HOME GAMES. KEEP THE FANS.';
    this.text(pitch, cx, py + 38, this.fit(pitch, 19, pw - 28), C.home, 'center', 0);
    s.crew.forEach((m, i) => {
      const r = { x: cx - pw / 2 + 22 + (i % 2) * (cw + 8), y: chipsTop + Math.floor(i / 2) * (ch + 6), w: cw, h: ch };
      this.starterChip(m, r);
      this.crewChips.push(r);
    });
    this.button_('START SEASON', cx, buttonY, pw - 60, C.good);
    this.howTo(py + ph + 16, pw);
    this.credits();
  }

  // A starter on the intro: name, then specialty (or GENERALIST) with the level pips, then quirk.
  private starterChip(m: StaffMember, r: Rect) {
    this.panel(r.x, r.y, r.w, r.h, C.seat, 6, 2, 2);
    this.staffName(m, r.x + 8, r.y + 13, 15, r.w - 16);
    this.text(titleOf(m), r.x + 8, r.y + 30, 14, m.specialties.length ? C.home : C.asphalt, 'left', 0);
    this.pips(r.x + r.w - 12 - (level(m) - 1) * 8, r.y + 30, level(m));
    const q = m.quirks[0];
    if (q) this.text(QUIRKS[q].name, r.x + 8, r.y + 46, this.fit(QUIRKS[q].name, 14, r.w - 16), C.away, 'left', 0);
  }

  // Season mode's game report, in place of the final card: the score (or RELOCATED), stars, the money, up to four
  // story lines, and the way on. Short screens give up story lines before the button (cardLayout).
  private reportCard(sim: Sim, t: number) {
    const r = this.report;
    if (!r) return;
    const c = this.ctx;
    this.dim();
    const cx = this.w / 2;
    const pw = Math.min(this.w - 32, 340);
    const left = cx - pw / 2 + 22;
    const right = cx + pw / 2 - 22;
    const stories = r.stories.map((s) => this.wrap(s, right - left - 22));
    const L = cardLayout({
      h: this.h, top: this.topBottom + 24, safeBottom: this.safe.bottom, head: REPORT.head, rows: stories.map((s) => s.lines.length * REPORT.line),
    });
    const { py } = L;
    this.panel(cx - pw / 2, py, pw, L.ph, C.cream, 14, 6, 3);
    this.tab(`GAME ${r.game + 1} FINAL`, cx, py);
    if (r.relocated) this.text('RELOCATED', cx, py + 44, 28, C.bad, 'center', 3);
    else {
      const score = `${TEAM.home.name} ${sim.score.home}  -  ${sim.score.away} ${TEAM.away.name}`;
      this.text(score, cx, py + 44, this.fit(score, 22, pw - 30), sim.score.home > sim.score.away ? C.home : C.away, 'center', 0);
    }
    for (let i = 0; i < 3; i++) {
      const on = i < r.stars;
      const pop = Math.min(1, Math.max(0, (t - i * 0.25) * 4));
      const s = on ? 50 * (pop < 1 ? 0.5 + pop * 0.7 : 1.05 + Math.sin(t * 4 + i) * 0.04) : 42;
      drawIcon(c, 'round-star', cx + (i - 1) * 68, py + 94, s, on ? hex(C.gold) : hex(C.concrete), INK, 3);
    }
    const lines: [string, string, number][] = [
      ['REVENUE', dollars(r.revenue), C.home],
      ['WAGES', dollars(-r.wages), C.away],
      ['BANK', dollars(r.bank), r.bank < 0 ? C.away : C.home],
    ];
    lines.forEach(([a, b, col], i) => {
      const y = py + 140 + i * 26;
      this.text(a, left, y, 16, C.ink, 'left', 0);
      this.text(b, right, y, i === 2 ? 22 : 18, col, 'right', 0);
    });
    if (L.rows.length) {
      c.fillStyle = INK;
      c.fillRect(left, py + REPORT.head - 12, right - left, 2);
    }
    L.rows.forEach((y, i) => {
      const { lines: ls, size } = stories[i];
      drawIcon(c, 'round-star', left + 7, y + REPORT.line / 2, 14, hex(C.gold), INK, 1.5);
      ls.forEach((l, k) => this.text(l, left + 22, y + REPORT.line / 2 + k * REPORT.line, size, C.ink, 'left', 0));
      this.storyRows.push({ x: left, y, w: right - left, h: ls.length * REPORT.line });
    });
    this.button_(r.seasonOver ? 'SEASON WRAP-UP' : 'TO THE BREAK', cx, L.buttonY, pw - 60, C.good);
  }

  // ---------- the break ----------
  // Top: the title, fan mood at next game's start, the money left to spend, three order slots. Middle: the stadium
  // in its cutaway with a badge on every stand that needs patching. Bottom: the bench, HIRE, UPGRADES and KICK OFF.
  // A tapped token, HIRE or UPGRADES opens a card over the stage. Anything an order can't be placed on is greyed
  // with its reason in one word.
  private breakScreen(t: number, dt: number) {
    const v = this.brkView;
    if (!v) return;
    const L = this.breakFrame;
    this.breakStands(v, t);
    if (v.panel === 'none' && !v.brk.orders.length && L.stage.bottom - L.stage.top > 300) {
      this.text('TAP A WORN STAND TO PATCH IT', this.w / 2, (L.stage.top + L.stage.bottom) / 2, 16, C.cream, 'center', 3); // over the field
    }
    this.breakTop(v, L, dt);
    this.breakBench(v, L);
    this.toggleButton('HIRE', 'hire', L.hire, v.panel === 'hire');
    this.toggleButton('UPGRADES', 'upgrades', L.upgrades, v.panel === 'upgrades');
    this.button_('KICK OFF', L.kickoff.x + L.kickoff.w / 2, L.kickoff.y + L.kickoff.h / 2, L.kickoff.w, C.good);
    if (v.panel !== 'none') {
      if (v.panel === 'staff' && v.staff) this.staffCard(v, v.staff, L);
      else if (v.panel === 'hire') this.hireBoard(v, L);
      else if (v.panel === 'upgrades') this.upgradesPanel(v, L);
    }
    this.drawPops(dt);
  }

  // The one word an order is refused with, or null when it can be placed (or is already placed: it shows a check).
  private offWord(b: Break, o: Order) {
    if (orderIndex(b, o) >= 0) return null;
    const r = whyNot(b, o);
    return r ? REFUSAL_WORD[r] : null;
  }

  // Badges on the stands that need work: gold (worn) or red (failing) with a wrench, grey when a patch can't be ordered,
  // green with a check once one is. Each badge is a 44x44 target (breakLayout's standTargets): at its stand on a tall
  // stage, fanned out to the side margins with a leader to its stand when the stands crowd. Good stands get no badge.
  private breakStands(v: BreakView, t: number) {
    const b = v.brk;
    const L = this.breakFrame;
    const pts = this.breakStandPts;
    const marked = b.season.infra.wear.map((w) => w !== 'good');
    this.standLayout = standTargets(pts, marked, { left: 8, right: this.w - 8, top: L.stage.top, bottom: L.stage.bottom });
    const { targets, fanned } = this.standLayout;
    const c = this.ctx;
    const s0 = fanned ? 34 : Math.max(20, Math.min(30, (pts[0].y - pts[0].top) * 2));
    if (fanned) { // leaders first, under every badge
      for (const tg of targets) {
        const p = pts[tg.facility];
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(tg.bx, tg.by);
        c.lineTo(p.x, p.y);
        c.strokeStyle = INK;
        c.lineWidth = 5;
        c.stroke();
        c.strokeStyle = hex(C.cream);
        c.lineWidth = 2;
        c.stroke();
        c.beginPath();
        c.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
        c.fillStyle = hex(C.cream);
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = INK;
        c.stroke();
        c.lineCap = 'butt';
      }
    }
    for (const tg of targets) {
      const i = tg.facility;
      const o: Order = { kind: 'patch', facility: i };
      const wear = b.season.infra.wear[i];
      const ordered = orderIndex(b, o) >= 0;
      const off = this.offWord(b, o);
      this.standHits.push({ x: tg.x, y: tg.y, w: tg.w, h: tg.h, facility: i, wear, off, ordered });
      if (!marked[i]) continue; // a good stand's target (room to spare): no badge, a tap says GOOD
      const k = this.pressedK(`stand:${i}`);
      const failing = wear === 'failing' && !ordered && !off;
      const s = s0 * (1 - k * 0.15) * (failing ? 1 + 0.08 * Math.sin(t * 7 + i) : 1);
      const fill = ordered ? C.good : off ? C.concrete : failing ? C.bad : C.gold;
      const x = tg.bx, y = tg.by + k * 3;
      if (!fanned) { // a pointer from the badge to its stand: sideways from a side stand's, down from an end stand's
        const p = pts[i];
        const out = Math.sign(x - p.x) * (Math.abs(x - p.x) > s / 2 ? 1 : 0);
        c.beginPath();
        if (out) {
          c.moveTo(x - out * (s / 2 - 2), y - 6);
          c.lineTo(x - out * (s / 2 - 2), y + 6);
          c.lineTo(x - out * (s / 2 + 7), y);
        } else {
          c.moveTo(x - 6, y + s / 2 - 2);
          c.lineTo(x + 6, y + s / 2 - 2);
          c.lineTo(x, y + s / 2 + 8);
        }
        c.closePath();
        c.fillStyle = hex(fill);
        c.fill();
        c.lineWidth = 2.5;
        c.strokeStyle = INK;
        c.stroke();
      }
      this.panel(x - s / 2, y - s / 2, s, s, fill, 6, 3, 2.5);
      if (ordered) this.checkMark(x, y, s * 0.62);
      else if (failing) drawIcon(c, 'monkey-wrench', x, y, s * 0.7, hex(C.cream), INK, 1.5);
      else drawIcon(c, 'monkey-wrench', x, y, s * 0.7, INK);
    }
  }

  // A check: cream with an ink outline.
  private checkMark(x: number, y: number, s: number) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(x - s * 0.42, y + s * 0.02);
    c.lineTo(x - s * 0.12, y + s * 0.32);
    c.lineTo(x + s * 0.44, y - s * 0.3);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    c.lineWidth = Math.max(5, s * 0.36);
    c.stroke();
    c.strokeStyle = hex(C.cream);
    c.lineWidth = Math.max(2.5, s * 0.18);
    c.stroke();
    c.lineCap = 'butt';
  }

  // A green check badge, centred at (x, y).
  private checkBadge(x: number, y: number, r = 11) {
    const c = this.ctx;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = hex(C.good);
    c.fill();
    c.lineWidth = 2.5;
    c.strokeStyle = INK;
    c.stroke();
    this.checkMark(x, y, r * 1.1);
  }

  // A refusal word in a small ink tag, right-aligned at x and centred on y.
  private stamp(word: string, x: number, y: number) {
    const w = this.measure(word, 14) + 14;
    this.panel(x - w, y - 10, w, 20, C.ink, 4, 0, 2);
    this.text(word, x - w / 2, y + 1, 14, C.cream, 'center', 0);
  }

  // A round badge in a kind's color with its icon, as the tokens draw it.
  private kindBadge(spec: Spec, x: number, y: number, r: number, icon: IconName = LOOK[spec].icon) {
    const c = this.ctx;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = hex(LOOK[spec].color);
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = INK;
    c.stroke();
    const ink = INK_ICON.has(spec);
    drawIcon(c, icon, x, y, r * 1.35, ink ? INK : hex(C.cream), ink ? undefined : INK, 1.2);
  }

  // Up to `max` lines of copy wrapped at spaces within maxW; the last one kept ends in "..." when there's more.
  private wrapLines(s: string, maxW: number, size: number, max: number): string[] {
    if (max <= 0) return [];
    const out: string[] = [];
    let line = '';
    for (const w of s.split(' ')) {
      const next = line ? `${line} ${w}` : w;
      if (!line || this.measure(next, size) <= maxW) line = next;
      else {
        out.push(line);
        line = w;
      }
    }
    if (line) out.push(line);
    if (out.length <= max) return out;
    // the last line kept gives up whole words (or letters, for one long word) until "..." fits
    const words = out[max - 1].split(' ');
    const cut = () => `${words.join(' ').replace(/[.,:;]+$/, '')}...`;
    while (words.length > 1 && this.measure(cut(), size) > maxW) words.pop();
    while (words[0].length > 1 && this.measure(cut(), size) > maxW) words[0] = words[0].slice(0, -1);
    return [...out.slice(0, max - 1), cut()];
  }

  // The title (BREAK · GAME n OF 8 NEXT), fan mood at next game's start, the money left (it counts down as orders go
  // in), and the three order slots: an empty one is a dashed outline; a filled one shows its icon, label and cost, and
  // a tap cancels it.
  private breakTop(v: BreakView, L: BreakLayout, dt: number) {
    const b = v.brk;
    const s = b.season;
    const c = this.ctx;
    const T = L.title;
    this.panel(T.x, T.y, T.w, T.h, C.home, 12, 5, 3);
    const next = `GAME ${s.game + 1} OF ${SEASON.games} NEXT`;
    let z = 22;
    const width = (z: number) => this.measure('BREAK', z) + z * 1.1 + this.measure(next, z);
    while (z > 14 && width(z) > T.w - 24) z--;
    let x = T.x + T.w / 2 - width(z) / 2;
    const cy = T.y + T.h / 2 + 1;
    this.text('BREAK', x, cy, z, C.gold, 'left', 3);
    x += this.measure('BREAK', z);
    c.beginPath();
    c.arc(x + z * 0.55, cy, z * 0.13, 0, Math.PI * 2);
    c.fillStyle = hex(C.cream);
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = INK;
    c.stroke();
    this.text(next, x + z * 1.1, cy, z, C.cream, 'left', 3);
    // fan mood as next game starts
    const M = L.mood;
    this.panel(M.x, M.y, M.w, M.h, C.cream, 8, 4, 3);
    const fill = s.mood >= 55 ? C.good : s.mood >= 30 ? C.gold : C.bad;
    const innerW = Math.max(0, (M.w - 8) * (s.mood / 100));
    if (innerW > 2) {
      c.fillStyle = hex(fill);
      c.fillRect(M.x + 4, M.y + 4, innerW, M.h - 8);
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.fillRect(M.x + 4, M.y + 4, innerW, 5);
    }
    this.text('FAN MOOD', M.x + 12, M.y + M.h / 2 + 1, 15, C.cream, 'left', 2.5);
    // the money left to spend
    const left = available(b);
    if (this.moneyView !== v) {
      this.moneyView = v;
      this.shownMoney = left;
    }
    const diff = left - this.shownMoney;
    const step = Math.max(Math.abs(diff) * Math.min(1, dt * 8), 3000 * dt);
    this.shownMoney = Math.abs(diff) <= step ? left : this.shownMoney + Math.sign(diff) * step;
    const N = L.money;
    this.panel(N.x, N.y, N.w, N.h, C.asphalt, 8, 4, 3);
    drawIcon(c, 'two-coins', N.x + 16, N.y + N.h / 2, 20, hex(C.gold), INK, 1.5);
    const cash = dollars(this.shownMoney);
    this.text(cash, N.x + N.w - 8, N.y + N.h / 2 + 1, this.fit(cash, 19, N.w - 34), this.shownMoney < 0 ? C.bad : C.gold, 'right', 2.5);
    // the slots
    L.slots.forEach((r, i) => {
      this.slotRects.push(r);
      const o = b.orders[i];
      if (!o) {
        c.fillStyle = 'rgba(27,26,46,0.35)';
        this.shapePath(r.x, r.y, r.w, r.h, 8);
        c.fill();
        c.setLineDash([7, 5]);
        c.lineWidth = 2.5;
        c.strokeStyle = hex(C.cream);
        c.stroke();
        c.setLineDash([]);
        return;
      }
      const k = this.pressedK(`slot:${i}`);
      const sh = r.h * (1 - k * 0.12), sw = r.w * (1 + k * 0.06);
      const sx = r.x + (r.w - sw) / 2, sy = r.y + (r.h - sh) + k * 3;
      this.panel(sx, sy, sw, sh, C.cream, 8, 4 - k * 3, 3);
      const label = slotLabel(b, o);
      this.text(label, sx + sw / 2, sy + 17, this.fit(label, 16, sw - 14), C.ink, 'center', 0);
      const cost = dollars(orderCost(b, o));
      const look = this.orderLook(b, o);
      const cw = this.measure(cost, 16);
      const gx = sx + sw / 2 - (24 + cw) / 2;
      this.kindBadge(look.spec, gx + 10, sy + sh - 17, 11, look.icon);
      this.text(cost, gx + 24, sy + sh - 16, 16, C.away, 'left', 0);
      // the cancel mark
      c.beginPath();
      c.arc(sx + sw - 3, sy + 3, 9, 0, Math.PI * 2);
      c.fillStyle = INK;
      c.fill();
      c.strokeStyle = hex(C.cream);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(sx + sw - 6.5, sy - 0.5);
      c.lineTo(sx + sw + 0.5, sy + 6.5);
      c.moveTo(sx + sw + 0.5, sy - 0.5);
      c.lineTo(sx + sw - 6.5, sy + 6.5);
      c.stroke();
    });
  }

  // A slot's icon: the stand's sign (patch), the kind trained, the hire's look, the system upgraded.
  private orderLook(b: Break, o: Order): { spec: Spec; icon: IconName } {
    switch (o.kind) {
      case 'patch': {
        const type = FACILITIES[o.facility].type;
        return { spec: STAND_KIND[type], icon: STAND_ICON[type] };
      }
      case 'train': return { spec: o.xp, icon: LOOK[o.xp].icon };
      case 'hire': {
        const spec = primarySpecialty(b.board[o.candidate].member);
        return { spec, icon: LOOK[spec].icon };
      }
      case 'upgrade': return { spec: o.system, icon: LOOK[o.system].icon };
    }
  }

  // The bench: one token per crew member, as on game day; a staffer with a TRAIN order is dimmed and SITS OUT.
  private breakBench(v: BreakView, L: BreakLayout) {
    const b = v.brk;
    const B = L.bench;
    this.panel(B.x, B.y, B.w, B.h, C.cream, 12, 5, 3);
    this.panel(B.x + 10, B.y - 12, 92, 24, C.home, 6, 3, 2.5);
    this.text('STAFF', B.x + 56, B.y, 16, C.cream, 'center', 2);
    const crew = b.season.crew;
    const n = crew.length;
    const pitch = Math.min((B.w - 8) / n, L.token.w + 40);
    crew.forEach((m, i) => {
      const r = { x: this.w / 2 + (i - (n - 1) / 2) * pitch - L.token.w / 2, y: L.token.y, w: L.token.w, h: L.token.h };
      this.benchTokens.push(r);
      const out = b.orders.some((o) => o.kind === 'train' && o.staff === m);
      this.breakToken(m, r, i, out, v.panel === 'staff' && v.staff === m, pitch - 4);
    });
  }

  private breakToken(m: StaffMember, r: Rect, i: number, out: boolean, open: boolean, labelW: number) {
    const c = this.ctx;
    const spec = primarySpecialty(m);
    const k = this.pressedK(`token:${i}`);
    const w = r.w * (1 + k * 0.12), h = r.h * (1 - k * 0.12);
    const x = r.x + (r.w - w) / 2, y = r.y + (r.h - h);
    const cx = r.x + r.w / 2;
    if (open) this.panel(x - 5, y - 5, w + 10, h + 10, C.gold, 12, 0, 3);
    this.panel(x, y, w, h, LOOK[spec].color, 10, 4, 3);
    const ink = INK_ICON.has(spec);
    drawIcon(c, LOOK[spec].icon, cx, y + h / 2, h * 0.66, ink ? INK : hex(C.cream), ink ? undefined : INK, 2);
    if (out) {
      c.fillStyle = 'rgba(27,26,46,0.55)';
      this.shapePath(x, y, w, h, 10);
      c.fill();
    }
    const lv = level(m);
    const py = r.y + r.h + 8;
    for (let q = 0; q < lv; q++) {
      c.beginPath();
      c.arc(cx + (q - (lv - 1) / 2) * 9, py, 3.2, 0, Math.PI * 2);
      c.fillStyle = hex(C.gold);
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = INK;
      c.stroke();
    }
    this.text(this.shortLabel(m.name.toUpperCase(), labelW), cx, r.y + r.h + 22, 14, C.ink, 'center', 0);
    if (out) this.text('SITS OUT', cx, r.y + r.h + 38, 14, C.away, 'center', 0);
  }

  // HIRE and UPGRADES: open their card, or close it when it's the one open (drawn gold while open).
  private toggleButton(label: string, id: string, r: Rect, active: boolean) {
    const k = this.pressedK(id);
    const h = r.h * (1 - k * 0.15), w = r.w * (1 + k * 0.08);
    const x = r.x + (r.w - w) / 2, y = r.y + (r.h - h) / 2 + k * 6;
    this.panelHits.push({ ...r, id, off: null, ordered: false });
    this.panel(x, y, w, h, active ? C.gold : C.home, 12, 6 - k * 4, 3);
    const z = this.fit(label, 22, w - 18);
    if (active) this.text(label, x + w / 2, y + h / 2 + 2, z, C.ink, 'center', 0);
    else this.text(label, x + w / 2, y + h / 2 + 2, z, C.cream, 'center', 3);
  }

  // A button inside a card: squashes when tapped, grey with its refusal word under the label when it can't act, gold
  // when `lit`, a check when its order is placed.
  private cardButton(label: string, id: string, r: Rect, fill: number, off: string | null, ordered = false, lit = false) {
    const k = this.pressedK(id);
    const h = r.h * (1 - k * 0.15), w = r.w * (1 + k * 0.06);
    const x = r.x + (r.w - w) / 2, y = r.y + (r.h - h) / 2 + k * 4;
    this.panelHits.push({ ...r, id, off, ordered });
    this.panel(x, y, w, h, off ? C.concrete : lit ? C.gold : fill, 10, 4 - k * 3, 3);
    const z = this.fit(label, 20, w - (ordered ? 40 : 16));
    if (off) {
      this.text(label, x + w / 2, y + h / 2 - 7, Math.min(z, 18), C.asphalt, 'center', 0);
      this.text(off, x + w / 2, y + h / 2 + 12, 14, C.away, 'center', 0);
    } else if (lit) this.text(label, x + w / 2, y + h / 2 + 2, z, C.ink, 'center', 0);
    else this.text(label, x + w / 2 - (ordered ? 10 : 0), y + h / 2 + 2, z, C.cream, 'center', 3);
    if (ordered) this.checkBadge(x + w - 18, y + h / 2, 10);
  }

  // A card over the stage: cream, its title on a tab at the left of its top edge and CLOSE at the right. A card that
  // reaches the bench (a short phone) covers all of it. Returns its left edge, top, width and height.
  private cardFrame(title: string, need: number, L: BreakLayout) {
    const pw = L.bench.w; // the break's column: as wide as the slots and the bench
    const x = this.w / 2 - pw / 2;
    const y = L.card.top;
    const B = L.bench;
    const over = y + need + 6 > B.y - 14;
    const ph = over ? L.card.bottom - y : need;
    this.cardRect = { x, y: y - 22, w: pw, h: ph + 22 };
    this.ctx.fillStyle = 'rgba(27,26,46,0.5)'; // the stage dims under the card, and the bench with it when covered
    this.ctx.fillRect(0, L.stage.top - 4, this.w, (over ? B.y + B.h + 8 : B.y - 14) - (L.stage.top - 4));
    this.panel(x, y, pw, ph, C.cream, 14, 6, 3);
    const room = pw - CARD.close - 36;
    const z = Math.max(14, Math.min(24, this.fit(title, 24, room - 28)));
    const tw = Math.min(room, this.measure(title, z) + 32);
    this.panel(x + 12, y - 20, tw, 40, C.home, 8, 4, 3);
    this.text(title, x + 12 + tw / 2, y + 1, z, C.cream);
    const close = { x: x + pw - CARD.close - 12, y: y - 22, w: CARD.close, h: 44 };
    this.cardButton('CLOSE', 'close', close, C.asphalt, null);
    return { x, y, w: pw, h: ph };
  }

  // A staffer's card: level, specialty, wage, a bar per kind of experience, each quirk and its story; TRAIN (then a
  // kind) and RELEASE (SURE? confirms within 2 s). While TRAIN's picker is open it takes the place of the bars and quirks.
  private staffCard(v: BreakView, m: StaffMember, L: BreakLayout) {
    const b = v.brk;
    const c = this.ctx;
    const pw = L.bench.w;
    const inner = pw - 36;
    const room = L.card.bottom - L.card.top;
    const head = CARD.pad + 26;
    const foot = 10 + CARD.row + 14;
    const bars = 3 * 22 + 6;
    const quirkText = (n: number) => m.quirks.map((q) => this.wrapLines(QUIRKS[q].story.toUpperCase(), inner, 14, n));
    let stories = quirkText(3);
    // each quirk: its name, its story's lines, 4 px between quirks
    const quirksH = () => (stories.length ? stories.reduce((a, s) => a + 20 + s.length * CARD.story, 0) + 4 * (stories.length - 1) : 20);
    const body = () => (v.picking ? 22 + 2 * CARD.row + CARD.gap : bars + quirksH());
    for (let n = 2; n >= 0 && head + body() + foot > room; n--) stories = quirkText(n);
    const { x, y, h: ph } = this.cardFrame(m.name.toUpperCase(), head + body() + foot, L);
    const left = x + 18, right = x + pw - 18;
    // level, specialty, wage
    const lv = level(m);
    this.pips(left + 3, y + CARD.pad + 2, lv);
    this.text(m.specialties.length ? SPEC_TITLE[m.specialties[0]] : 'GENERALIST', left + lv * 8 + 6, y + CARD.pad + 2, 16, m.specialties.length ? C.home : C.asphalt, 'left', 0);
    this.text(`WAGE ${dollars(wage(m))}`, right, y + CARD.pad + 2, 16, C.away, 'right', 0);
    let top = y + head;
    if (v.picking) {
      const say = `${dollars(orderCost(b, { kind: 'train', staff: m, xp: 'service' }))} · SITS OUT NEXT GAME`;
      this.text(say, x + pw / 2, top + 6, this.fit(say, 16, inner), C.away, 'center', 0);
      const kw = (inner - 2 * CARD.gap) / 3;
      TRAIN_KINDS.forEach((k, i) => {
        const r = { x: left + (i % 3) * (kw + CARD.gap), y: top + 20 + Math.floor(i / 3) * (CARD.row + CARD.gap), w: kw, h: CARD.row };
        const o: Order = { kind: 'train', staff: m, xp: k };
        const off = this.offWord(b, o);
        const p = this.pressedK(`kind:${k}`);
        this.panelHits.push({ ...r, id: `kind:${k}`, off, ordered: false });
        const hh = r.h * (1 - p * 0.15);
        const ry = r.y + (r.h - hh) + p * 3;
        this.panel(r.x, ry, r.w, hh, off ? C.concrete : C.seat, 8, 3 - p * 2, 2.5);
        // the kind's icon, how far along it he is toward a specialty, and its name under them
        this.kindBadge(k, r.x + 16, ry + 15, 10);
        const bx = r.x + 31, bw = r.w - 39;
        c.fillStyle = hex(C.concrete);
        c.fillRect(bx, ry + 11, bw, 8);
        c.fillStyle = hex(LOOK[k].color);
        c.fillRect(bx, ry + 11, bw * Math.min(1, m.xp[k] / SPECIALTY_XP), 8);
        c.lineWidth = 1.5;
        c.strokeStyle = INK;
        c.strokeRect(bx, ry + 11, bw, 8);
        const name = off ?? k.toUpperCase(); // greyed: the reason in place of the name
        this.text(name, r.x + r.w / 2, ry + hh - 12, this.fit(name, 16, r.w - 12), off ? C.away : C.ink, 'center', 0);
      });
    } else {
      // a bar per kind of experience, two columns, each led by its kind's icon; bars run to his best kind (or a specialty's worth)
      const most = Math.max(SPECIALTY_XP, ...XP_KINDS.map((k) => m.xp[k]));
      const colW = (inner - 16) / 2;
      XP_KINDS.forEach((k, i) => {
        const bx = left + (i % 2) * (colW + 16), by = top + Math.floor(i / 2) * 22 + 10;
        this.kindBadge(k, bx + 10, by, 10);
        const w = colW - 26;
        c.fillStyle = hex(C.concrete);
        c.fillRect(bx + 26, by - 5, w, 10);
        c.fillStyle = hex(LOOK[k].color);
        c.fillRect(bx + 26, by - 5, w * Math.min(1, m.xp[k] / most), 10);
        c.lineWidth = 2;
        c.strokeStyle = INK;
        c.strokeRect(bx + 26, by - 5, w, 10);
      });
      top += bars;
      if (!m.quirks.length) this.text('NO QUIRKS YET', left, top + 10, 15, C.asphalt, 'left', 0);
      m.quirks.forEach((q, i) => {
        this.text(QUIRKS[q].name, left, top + 10, 16, C.away, 'left', 0);
        stories[i].forEach((l, k) => this.text(l, left, top + 28 + k * CARD.story, 14, C.ink, 'left', 0));
        top += 20 + stories[i].length * CARD.story + 4;
      });
    }
    // TRAIN and RELEASE
    const by = y + ph - 14 - CARD.row;
    const bw = (inner - CARD.gap) / 2;
    const training = b.orders.some((o) => o.kind === 'train' && o.staff === m);
    const trainOff = training ? null : this.offWord(b, { kind: 'train', staff: m, xp: 'service' });
    this.cardButton(training ? 'TRAINING' : 'TRAIN', 'train', { x: left, y: by, w: bw, h: CARD.row }, C.home, trainOff, training, v.picking);
    const sure = v.sure > 0;
    this.cardButton(sure ? 'SURE?' : 'RELEASE', 'release', { x: left + bw + CARD.gap, y: by, w: bw, h: CARD.row }, sure ? C.bad : C.away, canRelease(b, m) ? null : REFUSAL_WORD.lastActive);
  }

  // The hiring board: three candidates as cards (name and level, specialty or GENERALIST, cost, quirk and its story).
  // Short screens give up story lines, then the stories.
  private hireBoard(v: BreakView, L: BreakLayout) {
    const b = v.brk;
    const pw = L.bench.w;
    const inner = pw - 28;
    const room = L.card.bottom - L.card.top;
    const story = (n: number) => b.board.map((cd) => this.wrapLines(QUIRKS[cd.member.quirks[0]].story.toUpperCase(), inner - 20, 14, n));
    const cardH = (s: string[]) => 70 + s.length * CARD.story + (s.length ? 4 : 0);
    const total = (ss: string[][]) => CARD.pad - 6 + ss.reduce((a, s) => a + cardH(s), 0) + 2 * CARD.gap + 14;
    let stories = story(3);
    for (let n = 2; n >= 0 && total(stories) > room; n--) stories = story(n);
    const ph = total(stories);
    const { x, y } = this.cardFrame('HIRING BOARD', ph, L);
    let cy = y + CARD.pad - 6;
    b.board.forEach((cd, i) => {
      const m = cd.member;
      const o: Order = { kind: 'hire', candidate: i };
      const off = this.offWord(b, o);
      const ordered = orderIndex(b, o) >= 0;
      const r = { x: x + 14, y: cy, w: inner, h: cardH(stories[i]) };
      this.panelHits.push({ ...r, id: `cand:${i}`, off, ordered });
      cy += r.h + CARD.gap;
      const k = this.pressedK(`cand:${i}`);
      const hh = r.h * (1 - k * 0.06);
      const ry = r.y + (r.h - hh) + k * 3;
      this.panel(r.x, ry, r.w, hh, off ? C.concrete : C.seat, 8, 3 - k * 2, 2.5);
      const lx = r.x + 10, rx = r.x + r.w - 10;
      const cost = dollars(cd.cost);
      const costW = this.measure(cost, 18);
      const nameW = this.staffName(m, lx, ry + 15, 17, rx - lx - costW - 20 - level(m) * 8);
      this.pips(lx + nameW + 9, ry + 15, level(m));
      this.text(cost, rx, ry + 15, 18, off ? C.asphalt : C.home, 'right', 0);
      this.text(titleOf(m), lx, ry + 35, 15, m.specialties.length ? C.home : C.asphalt, 'left', 0);
      if (off) this.stamp(off, rx, ry + 35);
      else if (ordered) this.checkBadge(rx - 11, ry + 35, 10);
      const q = m.quirks[0];
      this.text(QUIRKS[q].name, lx, ry + 55, 15, C.away, 'left', 0);
      stories[i].forEach((l, n) => this.text(l, lx, ry + 73 + n * CARD.story, 14, C.ink, 'left', 0));
    });
  }

  // Upgrades: the four systems, each with its level pips (a pending upgrade's pip in green) and the next level's cost.
  private upgradesPanel(v: BreakView, L: BreakLayout) {
    const b = v.brk;
    const pw = L.bench.w;
    const inner = pw - 28;
    const rowH = 52;
    const ph = CARD.pad - 6 + 4 * rowH + 3 * CARD.gap + 14;
    const { x, y } = this.cardFrame('UPGRADES', ph, L);
    SYSTEMS.forEach((sys, i) => {
      const o: Order = { kind: 'upgrade', system: sys };
      const off = this.offWord(b, o);
      const ordered = orderIndex(b, o) >= 0;
      const r = { x: x + 14, y: y + CARD.pad - 6 + i * (rowH + CARD.gap), w: inner, h: rowH };
      this.panelHits.push({ ...r, id: `sys:${sys}`, off, ordered });
      const k = this.pressedK(`sys:${sys}`);
      const hh = r.h * (1 - k * 0.1);
      const ry = r.y + (r.h - hh) + k * 3;
      this.panel(r.x, ry, r.w, hh, off ? C.concrete : C.seat, 8, 3 - k * 2, 2.5);
      this.kindBadge(sys, r.x + 26, ry + hh / 2, 16);
      const lx = r.x + 52, rx = r.x + r.w - 10;
      this.text(sys.toUpperCase(), lx, ry + 17, 18, off ? C.asphalt : C.ink, 'left', 0);
      const now = b.season.infra.systems[sys];
      const next = projectedSystem(b, sys);
      const c = this.ctx;
      for (let q = 0; q < 3; q++) {
        c.beginPath();
        c.arc(lx + 5 + q * 14, ry + 37, 5, 0, Math.PI * 2);
        c.fillStyle = hex(q < now ? C.gold : q < next ? C.good : C.concrete);
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = INK;
        c.stroke();
      }
      const cost = now >= 3 ? '' : dollars(orderCost(b, o));
      if (cost) this.text(cost, rx, ry + 17, 18, off ? C.asphalt : C.home, 'right', 0);
      if (off) this.stamp(off, rx, ry + 37);
      else if (ordered) this.checkBadge(rx - 11, ry + 37, 10);
    });
  }

  // The season's end: a 2x4 grid of the games played (G<n> and its stars, or RELOCATED), the crew lined up with
  // their stories, and RUN IT BACK. Short screens give up crew rows from the end before the button (cardLayout).
  private wrapUp() {
    const s = this.season;
    if (!s) return;
    const c = this.ctx;
    this.dim(0.55);
    const cx = this.w / 2;
    const pw = Math.min(this.w - 32, 340);
    const left = cx - pw / 2 + 22;
    const right = cx + pw / 2 - 22;
    const crew = s.crew.map((m) => ({ m, story: this.wrap(crewStory(s, m), right - left - 20, 14) }));
    const gridRows = Math.ceil(s.results.length / 2);
    const gridH = gridRows ? gridRows * WRAP.cell + (gridRows - 1) * WRAP.cellGap : 0;
    const head = 30 + gridH + 14;
    const L = cardLayout({
      h: this.h, top: this.safe.top + 30, safeBottom: this.safe.bottom, head, rows: crew.map((x) => WRAP.crew + x.story.lines.length * WRAP.line),
    });
    const { py } = L;
    this.panel(cx - pw / 2, py, pw, L.ph, C.cream, 14, 6, 3);
    this.tab('SEASON WRAP-UP', cx, py);
    const cw = (right - left - 8) / 2;
    s.results.forEach((g, i) => {
      const r = { x: left + (i % 2) * (cw + 8), y: py + 30 + Math.floor(i / 2) * (WRAP.cell + WRAP.cellGap), w: cw, h: WRAP.cell };
      const mid = r.y + r.h / 2;
      this.gameRows.push(r);
      this.panel(r.x, r.y, r.w, r.h, g.relocated ? C.cream : C.seat, 6, 2, 2);
      if (g.relocated) this.text('RELOCATED', r.x + r.w / 2, mid, this.fit('RELOCATED', 16, r.w - 12), C.bad, 'center', 2);
      else {
        this.text(`G${i + 1}`, r.x + 10, mid, 16, C.ink, 'left', 0);
        for (let k = 0; k < 3; k++) drawIcon(c, 'round-star', r.x + r.w - 16 - (2 - k) * 22, mid, k < g.stars ? 20 : 17, hex(k < g.stars ? C.gold : C.concrete), INK, 1.5);
      }
    });
    c.fillStyle = INK;
    c.fillRect(left, py + head - 9, right - left, 2);
    L.rows.forEach((y, i) => {
      const { m, story } = crew[i];
      const r = { x: left, y, w: right - left, h: WRAP.crew + story.lines.length * WRAP.line };
      this.crewRow(m, story, r);
      this.crewChips.push(r);
    });
    this.button_('RUN IT BACK', cx, L.buttonY, pw - 60, C.good);
  }

  // One staffer on the wrap-up: name and level pips, specialty (or GENERALIST), then his story.
  private crewRow(m: StaffMember, story: Wrapped, r: Rect) {
    this.panel(r.x, r.y, r.w, r.h, C.seat, 6, 2, 2);
    const title = titleOf(m);
    const lv = level(m);
    const nameW = this.staffName(m, r.x + 10, r.y + 14, 16, r.w - 20 - this.measure(title, 14) - 15 - lv * 8);
    this.pips(r.x + 10 + nameW + 9, r.y + 14, lv);
    this.text(title, r.x + r.w - 10, r.y + 14, 14, m.specialties.length ? C.home : C.asphalt, 'right', 0);
    story.lines.forEach((l, k) => this.text(l, r.x + 10, r.y + 32 + k * WRAP.line, story.size, C.away, 'left', 0));
  }

  private relocated(t: number, buttons: boolean) {
    const c = this.ctx;
    c.fillStyle = 'rgba(27,26,46,0.35)';
    c.fillRect(0, 0, this.w, this.h);
    const cx = this.w / 2;
    const y = this.topBottom + 30;
    c.save();
    c.translate(cx, y + 30);
    c.rotate(-0.05 + Math.sin(t * 3) * 0.02);
    const s = this.fit('THE POSSUMS', 46, this.w - 40);
    this.text('THE POSSUMS', 0, 0, s, C.cream, 'center', 4);
    this.text('ARE MOVING', 0, s, s, C.gold, 'center', 4);
    c.restore();
    const to = `TO ${this.city}`;
    this.panel(cx - 140, y + 30 + s * 1.7, 280, 40, C.away, 8, 4, 3);
    this.text(to, cx, y + 30 + s * 1.7 + 21, this.fit(to, 22, 260), C.cream);
    this.text('FAN MOOD HIT ZERO', cx, y + 30 + s * 1.7 + 70, 18, C.cream);
    if (!buttons) return;
    const bw = Math.min(280, this.w - 60);
    this.button_('TRY AGAIN', cx, this.h - this.safe.bottom - 136, bw, C.good);
    this.button_('SAME GAME, NEW CREW', cx, this.h - this.safe.bottom - 70, bw, C.home, 1);
  }
}
