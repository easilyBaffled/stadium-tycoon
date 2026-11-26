// The whole on-screen UI is drawn in a canvas in the cel style: chunky flat panels,
// ink borders, diagonal cuts, hard offset shadows. No HTML UI.
import { C, hex, TEAM } from '../config.ts';
import { drawIcon, type IconName } from './icons.ts';
import { LINE_WORK_S, type Sim, type ProblemKind, REVENUE_TARGET } from '../sim/sim.ts';
import { KIND_OF } from '../sim/kinds.ts';
import { primarySpecialty } from '../sim/staff.ts';
import { SPEC_COLOR, type Spec } from '../render/staffViz.ts';

const FONT = '"Lilita One", system-ui, sans-serif';
const INK = hex(C.ink);

export const PROBLEM_ICON: Record<ProblemKind, IconName> = {
  geyser: 'water-splash', foam: 'beer-stein', fire: 'flame', gulls: 'seagull', cannon: 'cannon', line: 'stopwatch',
};
export const SPEC_ICON: Record<Spec, IconName> = {
  plumbing: 'monkey-wrench', grills: 'chef-toque', taps: 'beer-stein', netting: 'whistle',
  cannon: 'cannon', service: 'running-shoe', generic: 'monkey-wrench',
};
// Light token colors take an ink icon; darker ones a cream icon with an ink outline.
const INK_ICON: ReadonlySet<Spec> = new Set<Spec>(['grills', 'taps', 'service', 'generic']);

export type Screen = 'loading' | 'title' | 'play' | 'final' | 'relocated';

export interface Tag {
  id: number;
  kind: ProblemKind;
  x: number;
  y: number;
  assigned: boolean;
  progress: number;
  age: number;
}

export interface DragState {
  staffId: number;
  x: number;
  y: number;
  target: number | null;
}

interface Toast {
  text: string;
  sub?: string;
  color: number;
  t: number;
  dur: number;
  big: boolean;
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
  tokens: Rect[] = [];
  button: Rect | null = null;
  muteRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  topBottom = 0; // y where the HUD's top block ends
  benchTop = 0;
  private toasts: Toast[] = [];
  private pops: Pop[] = [];
  private shownRevenue = 0;
  private press: { kind: 'token' | 'button'; id: number; t: number } | null = null;
  sweep = -1;
  city = '';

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
    const benchH = 112;
    this.benchTop = this.h - this.safe.bottom - benchH - 8;
    const bw = Math.min(this.w - 16, 420);
    const bx = (this.w - bw) / 2;
    const tw = Math.min(70, (bw - 40) / 4);
    const gap = (bw - 4 * tw) / 5;
    this.tokens = [0, 1, 2, 3].map((i) => ({ x: bx + gap + i * (tw + gap), y: this.benchTop + 22, w: tw, h: tw - 10 }));
    this.topBottom = this.safe.top + 8 + 62 + 10 + 34;
  }

  toast(text: string, color: number, big = false, sub?: string, dur = 1.8) {
    if (!big) this.toasts = this.toasts.filter((t) => t.big || this.toasts.indexOf(t) > this.toasts.length - 2);
    this.toasts.push({ text, sub, color, t: 0, dur, big });
  }

  clearToasts() {
    this.toasts = [];
  }

  pop(text: string, x: number, y: number, color: number = C.gold) {
    this.pops.push({ text, x, y, t: 0, color });
  }

  pressToken(id: number) {
    this.press = { kind: 'token', id, t: 0.18 };
  }

  pressButton() {
    this.press = { kind: 'button', id: 0, t: 0.18 };
  }

  hitToken(x: number, y: number): number | null {
    for (let i = 0; i < this.tokens.length; i++) if (inRect(this.tokens[i], x, y, 8)) return i;
    return null;
  }

  hitButton(x: number, y: number) {
    return !!this.button && inRect(this.button, x, y, 6);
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

  // ---------- frame ----------
  draw(sim: Sim, screen: Screen, tags: Tag[], drag: DragState | null, t: number, dt: number, muted: boolean) {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.button = null;
    if (this.press) {
      this.press.t -= dt;
      if (this.press.t <= 0) this.press = null;
    }
    if (this.w > this.h * 1.05) return this.rotatePrompt();
    if (screen === 'loading' || !this.fontReady) return this.loading(t);
    this.vignette();
    if (this.sweep >= 0) this.drawSweep();
    if (screen === 'title') return this.title(t);
    this.scorebug(sim);
    this.moodRow(sim, t, dt, muted);
    if (screen === 'play') {
      this.drawTags(tags, drag, t);
      this.bench(sim, drag, t, tags);
    }
    this.drawPops(dt);
    this.drawToasts(dt);
    if (drag) this.dragGhost(sim, drag);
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

  private drawTags(tags: Tag[], drag: DragState | null, t: number) {
    const c = this.ctx;
    for (const g of tags) {
      const hot = drag && drag.target === g.id;
      const s = (drag ? 1.15 : 1) * (hot ? 1.2 : 1);
      const shake = g.age > 12 && !g.assigned ? Math.sin(t * 30 + g.id) * 2 : 0;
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
      c.fillStyle = hex(SPEC_COLOR[need]);
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = INK;
      c.stroke();
      drawIcon(c, SPEC_ICON[need], rx, y + h / 2, h * 0.5, INK_ICON.has(need) ? INK : hex(C.cream));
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
      }
      if (hot) this.text('DROP!', gx, y - 26, 20, C.gold);
    }
  }

  private bench(sim: Sim, drag: DragState | null, t: number, tags: Tag[]) {
    const bw = Math.min(this.w - 16, 420);
    const bx = (this.w - bw) / 2;
    const by = this.benchTop;
    this.panel(bx, by, bw, this.h - this.safe.bottom - 8 - by, C.cream, 12, 5, 3);
    this.panel(bx + 10, by - 12, 92, 24, C.home, 6, 3, 2.5);
    this.text('STAFF', bx + 56, by, 16, C.cream, 'center', 2);
    const wanted = new Set(tags.filter((g) => !g.assigned).map((g) => KIND_OF[g.kind]));
    const c = this.ctx;
    sim.staff.forEach((s, i) => {
      const r = this.tokens[i];
      if (!r) return; // 4 token slots until Task 10's 6-token bench
      const spec = primarySpecialty(s);
      const pressed = this.press && this.press.kind === 'token' && this.press.id === i ? this.press.t / 0.18 : 0;
      const dragging = drag && drag.staffId === i;
      const avail = sim.canAssign(i);
      const sq = 1 - pressed * 0.12;
      const w = r.w * (1 + pressed * 0.12), h = r.h * sq;
      const x = r.x + (r.w - w) / 2, y = r.y + (r.h - h);
      if (avail && s.specialties.some((k) => wanted.has(k)) && !dragging) {
        const p = 0.5 + 0.5 * Math.sin(t * 8);
        this.panel(x - 5 - p * 2, y - 5 - p * 2, w + 10 + p * 4, h + 10 + p * 4, C.gold, 12, 0, 3);
      }
      this.panel(x, y, w, h, dragging ? C.concrete : SPEC_COLOR[spec], 10, 4, 3);
      if (!dragging) drawIcon(c, SPEC_ICON[spec], x + w / 2, y + h / 2, h * 0.66, INK_ICON.has(spec) ? INK : hex(C.cream), INK_ICON.has(spec) ? undefined : INK, 2);
      let label = s.name;
      let lc: number = C.ink;
      if (s.state === 'run') { label = 'RUNNING'; lc = C.home; }
      else if (s.state === 'work') { label = s.problemId == null ? 'ON REGISTER' : 'FIXING'; lc = C.home; }
      else if (s.state === 'move') { label = 'MOVING'; lc = C.home; }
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
      this.text(label, r.x + r.w / 2, r.y + r.h + 14, this.fit(label, 14, r.w + 18), lc, 'center', 0);
    });
  }

  private dragGhost(sim: Sim, d: DragState) {
    const spec = primarySpecialty(sim.staff[d.staffId]);
    const size = 64;
    const x = d.x - size / 2, y = d.y - 70 - size / 2;
    // go see-through over a target so the trouble tag stays readable
    this.ctx.globalAlpha = d.target != null ? 0.55 : 1;
    this.panel(x, y, size, size - 6, SPEC_COLOR[spec], 10, 6, 3);
    drawIcon(this.ctx, SPEC_ICON[spec], d.x, y + (size - 6) / 2, 42, INK_ICON.has(spec) ? INK : hex(C.cream));
    this.ctx.globalAlpha = 1;
    if (d.target == null) this.text('DRAG ONTO TROUBLE', this.w / 2, this.benchTop - 26, 18, C.cream);
  }

  private drawPops(dt: number) {
    for (const p of this.pops) {
      p.t += dt;
      const k = p.t / 1.1;
      const s = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.5);
      this.ctx.globalAlpha = Math.max(0, 1 - Math.max(0, k - 0.6) / 0.4);
      this.text(p.text, p.x, p.y - k * 50, 24 * s, p.color);
      this.ctx.globalAlpha = 1;
    }
    this.pops = this.pops.filter((p) => p.t < 1.1);
  }

  private drawToasts(dt: number) {
    const smalls = this.toasts.filter((t) => !t.big);
    smalls.forEach((t, i) => {
      t.t += dt;
      const k = Math.min(1, t.t / 0.18);
      const s = k < 1 ? 0.5 + k * 0.65 : 1.15 - Math.min(0.15, (t.t - 0.18) * 1.5);
      const y = this.topBottom + 6 + i * 40;
      const w = Math.min(this.w - 40, 320) * s;
      const out = t.t > t.dur - 0.25 ? (t.dur - t.t) / 0.25 : 1;
      this.ctx.globalAlpha = Math.max(0, out);
      this.panel(this.w / 2 - w / 2, y, w, 32 * s, t.color, 8, 4, 3);
      this.text(t.text, this.w / 2, y + 16 * s + 1, this.fit(t.text, 17 * s, w - 20), C.cream, 'center', 2.5);
      this.ctx.globalAlpha = 1;
    });
    const big = this.toasts.find((t) => t.big);
    if (big) {
      big.t += dt;
      const k = big.t;
      // squash in, hold, stretch out
      let sx = 1, sy = 1;
      if (k < 0.12) { sx = 0.3 + (k / 0.12) * 1.0; sy = 1.6 - (k / 0.12) * 0.8; }
      else if (k < 0.3) { const q = (k - 0.12) / 0.18; sx = 1.3 - q * 0.3; sy = 0.8 + q * 0.2; }
      const out = big.t > big.dur - 0.2 ? Math.max(0, (big.dur - big.t) / 0.2) : 1;
      const c = this.ctx;
      c.save();
      c.translate(this.w / 2, this.h * 0.43);
      c.scale(sx, sy * out + (1 - out) * 0.1);
      c.rotate(-0.06);
      const size = this.fit(big.text, 52, this.w - 40);
      this.text(big.text, 4, 5, size, C.ink, 'center', 0);
      this.text(big.text, 0, 0, size, big.color, 'center', 4);
      if (big.sub) this.text(big.sub, 0, size * 0.85, 20, C.cream, 'center', 3);
      c.restore();
    }
    this.toasts = this.toasts.filter((t) => t.t < t.dur);
  }

  private button_(label: string, cx: number, cy: number, w: number, fill: number) {
    const p = this.press && this.press.kind === 'button' ? this.press.t / 0.18 : 0;
    const h = 58 * (1 - p * 0.15);
    const ww = w * (1 + p * 0.08);
    this.button = { x: cx - w / 2, y: cy - 29, w, h: 58 };
    this.panel(cx - ww / 2, cy - h / 2 + p * 6, ww, h, fill, 12, 6 - p * 4, 3);
    this.text(label, cx, cy + 2 + p * 6, this.fit(label, 26, ww - 24), C.cream, 'center', 3);
  }

  private title(t: number) {
    const c = this.ctx;
    const cx = this.w / 2;
    const top = this.safe.top + Math.max(40, this.h * 0.08);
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
    this.panel(cx - 150, py, 300, 34, C.home, 8, 4, 3);
    this.text(`GAME DAY: ${TEAM.home.name} vs ${TEAM.away.name}`, cx, py + 18, this.fit(`GAME DAY: ${TEAM.home.name} vs ${TEAM.away.name}`, 18, 280), C.cream, 'center', 2);

    const rows: [IconName, string, string][] = [
      ['water-splash', 'TROUBLE ERUPTS ALL GAME', 'GEYSERS, GRILL FIRES, SEAGULLS...'],
      ['monkey-wrench', 'DRAG STAFF ONTO IT', 'THE MATCHING SPECIALIST IS FASTEST'],
      ['trophy', 'KEEP FAN MOOD UP', 'HIT ZERO AND THE TEAM MOVES AWAY'],
    ];
    const listY = this.h * 0.5;
    const lw = Math.min(this.w - 32, 340);
    this.panel(cx - lw / 2, listY - 10, lw, rows.length * 58 + 12, C.cream, 12, 5, 3);
    rows.forEach(([icon, a, b], i) => {
      const y = listY + 4 + i * 58;
      c.beginPath();
      c.arc(cx - lw / 2 + 32, y + 22, 20, 0, Math.PI * 2);
      c.fillStyle = hex(i === 0 ? C.trouble : i === 1 ? C.water : C.gold);
      c.fill();
      c.lineWidth = 3;
      c.strokeStyle = INK;
      c.stroke();
      drawIcon(c, icon, cx - lw / 2 + 32, y + 22, 26, hex(C.cream), INK, 1.5);
      this.text(a, cx - lw / 2 + 62, y + 12, this.fit(a, 18, lw - 76), C.ink, 'left', 0);
      this.text(b, cx - lw / 2 + 62, y + 34, this.fit(b, 14, lw - 76), C.home, 'left', 0);
    });
    const by = Math.min(this.h - this.safe.bottom - 60, listY + rows.length * 58 + 70);
    this.button_('OPEN THE GATES', cx, by + Math.sin(t * 5) * 2, Math.min(300, this.w - 40), C.good);
    this.text('ICONS: GAME-ICONS.NET (CC BY 3.0)', cx, this.h - this.safe.bottom - 32, 14, C.cream, 'center', 2);
    this.text('PROPS: KENNEY (CC0)', cx, this.h - this.safe.bottom - 14, 14, C.cream, 'center', 2);
  }

  private finalScreen(sim: Sim, t: number) {
    const c = this.ctx;
    c.fillStyle = 'rgba(27,26,46,0.45)';
    c.fillRect(0, 0, this.w, this.h);
    const cx = this.w / 2;
    const pw = Math.min(this.w - 32, 340);
    const ph = 340;
    const py = Math.max(this.topBottom + 10, this.h / 2 - ph / 2 - 20);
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
    this.button_('NEXT GAME DAY', cx, py + ph - 40, pw - 60, C.good);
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
    this.button_('TRY AGAIN', cx, this.h - this.safe.bottom - 70, Math.min(280, this.w - 60), C.good);
  }
}
