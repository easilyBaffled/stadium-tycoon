// The whole on-screen UI is drawn in a canvas in the cel style: chunky flat panels,
// ink borders, diagonal cuts, hard offset shadows. No HTML UI.
import { C, hex, TEAM } from '../config.ts';
import { drawIcon, type IconName } from './icons.ts';
import { LINE_WORK_S, type Sim, type ProblemKind, REVENUE_TARGET } from '../sim/sim.ts';
import { KIND_OF, type Size, type XpKind } from '../sim/kinds.ts';
import { primarySpecialty, level, levelProgress, type StaffMember } from '../sim/staff.ts';
import { growthBadge } from './growth.ts';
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
export const SPEC_TITLE: Record<XpKind, string> = {
  plumbing: 'PLUMBER', grills: 'GRILL BOSS', taps: 'TAP WIZARD', netting: 'BIRD COP', cannon: 'CANNONEER', service: 'REGISTER ACE',
};
// Light token colors take an ink icon; darker ones a cream icon with an ink outline.
const INK_ICON: ReadonlySet<Spec> = new Set<Spec>(['grills', 'taps', 'service', 'generic']);

export type Screen = 'loading' | 'presets' | 'posting' | 'play' | 'final' | 'relocated';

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
  button: Rect | null = null; // PLAY BALL, NEXT GAME DAY, TRY AGAIN
  altButton: Rect | null = null; // SAME GAME, NEW CREW
  crewChips: Rect[] = []; // final card: one chip per staffer (the play checks read these)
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
  crewTitle = ''; // the chosen preset, shown on the posting screen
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
    if (this.tokenCount !== sim.staff.length) this.layoutTokens(sim.staff.length);
    if (this.press) {
      this.press.t -= dt;
      if (this.press.t <= 0) this.press = null;
    }
    if (this.w > this.h * 1.05) return this.rotatePrompt();
    if (screen === 'loading' || !this.fontReady) return this.loading(t);
    this.vignette();
    if (this.sweep >= 0) this.drawSweep();
    if (screen === 'presets') return this.presets(t);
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
    if (screen === 'relocated') this.relocated(t);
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

  // Title layout: the logo and the game-day banner. Returns the y under the banner.
  private titleTop(t: number) {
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
    const py = top + 40 + 64 * 1.7;
    // the game day's number: the same number is the same game, whichever crew runs it
    const day = `GAME DAY #${this.gameDay}`;
    const match = `${TEAM.home.name} vs ${TEAM.away.name}`;
    this.panel(cx - 150, py, 300, 52, C.home, 8, 4, 3);
    this.text(day, cx, py + 17, this.fit(day, 20, 280), C.gold, 'center', 2.5);
    this.text(match, cx, py + 37, this.fit(match, 16, 280), C.cream, 'center', 2);
    return py + 52;
  }

  private presets(t: number) {
    const c = this.ctx;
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
    // how to play, when the phone is tall enough
    const credits = this.h - this.safe.bottom - 44;
    const rows: [IconName, string, string, number][] = [
      ['water-splash', 'TROUBLE ERUPTS ALL GAME', 'SMALL TROUBLE LEFT ALONE TURNS BIG', C.trouble],
      ['monkey-wrench', 'DRAG STAFF ONTO IT', 'THE MATCHING SPECIALIST IS FASTEST', C.water],
      ['trophy', 'KEEP FAN MOOD UP', 'HIT ZERO AND THE TEAM MOVES AWAY', C.gold],
    ];
    const ry = listY + PRESETS.length * (bh + gap) + 10;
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
  }

  private finalScreen(sim: Sim, t: number) {
    const c = this.ctx;
    c.fillStyle = 'rgba(27,26,46,0.45)';
    c.fillRect(0, 0, this.w, this.h);
    const cx = this.w / 2;
    const pw = Math.min(this.w - 32, 340);
    // The crew's banked growth sits between the star hint and the buttons, two chips a row. Chips shrink (not under
    // 34 px) so the whole card, buttons included, stays on a short phone.
    const rows = Math.ceil(sim.staff.length / 2);
    const GAP = 5;
    const ABOVE = 276; // card top to the first chip row
    const BELOW = 147; // last chip row to the card bottom: both buttons and the margin
    const crewH = (ch: number) => rows * (ch + GAP) - GAP;
    let chipH = 42;
    let ph = ABOVE + crewH(chipH) + BELOW;
    let py = Math.max(this.topBottom + 10, this.h / 2 - ph / 2 - 20);
    const room = this.h - this.safe.bottom - 4 - py - ABOVE - BELOW;
    if (crewH(chipH) > room) {
      chipH = Math.max(34, Math.floor((room + GAP) / rows) - GAP);
      ph = ABOVE + crewH(chipH) + BELOW;
      py = Math.max(this.topBottom + 10, this.h / 2 - ph / 2 - 20);
    }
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
    lines.forEach(([a, b], i) => {
      const y = py + 156 + i * 30;
      this.text(a, cx - pw / 2 + 22, y, 16, C.ink, 'left', 0);
      this.text(b, cx + pw / 2 - 22, y, 18, C.home, 'right', 0);
    });
    const hint = sim.stars >= 3 ? 'A PERFECT GAME DAY' : sim.mood < 45 ? '2 STARS: FINISH WITH FAN MOOD 45+' : `3 STARS: MOOD 70+ AND $${(REVENUE_TARGET / 1000).toFixed(0)}K+`;
    this.text(hint, cx, py + 252, this.fit(hint, 15, pw - 24), C.away, 'center', 0);
    const cw = (pw - 44 - 8) / 2;
    this.crewChips = sim.staff.map((m, i) => {
      const r = { x: cx - pw / 2 + 22 + (i % 2) * (cw + 8), y: py + ABOVE + Math.floor(i / 2) * (chipH + GAP), w: cw, h: chipH };
      this.crewChip(m, r, sim.clutchHero === m.id);
      return r;
    });
    const crewBottom = py + ABOVE + crewH(chipH);
    this.button_('NEXT GAME DAY', cx, crewBottom + 43, pw - 60, C.good);
    this.button_('SAME GAME, NEW CREW', cx, crewBottom + 109, pw - 60, C.home, 1);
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

  private relocated(t: number) {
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
    const bw = Math.min(280, this.w - 60);
    this.button_('TRY AGAIN', cx, this.h - this.safe.bottom - 136, bw, C.good);
    this.button_('SAME GAME, NEW CREW', cx, this.h - this.safe.bottom - 70, bw, C.home, 1);
  }
}
