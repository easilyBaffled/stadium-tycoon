// Every sound is synthesized: band stings, a crowd that follows fan mood, cartoon problem sounds.
const NOTE = (n: string) => {
  const m = /^([A-G])(b|#)?(\d)$/.exec(n)!;
  const base: Record<string, number> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  let semi = base[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) - 4) * 12;
  return 440 * Math.pow(2, semi / 12);
};

export class GameAudio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private crowdGain!: GainNode;
  private crowdBand!: BiquadFilterNode;
  private noise!: AudioBuffer;
  muted = false;
  private booT = 0;

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      b = 0.97 * b + 0.03 * (Math.random() * 2 - 1);
      d[i] = b * 6 + (Math.random() * 2 - 1) * 0.3;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.crowdBand = ctx.createBiquadFilter();
    this.crowdBand.type = 'bandpass';
    this.crowdBand.frequency.value = 700;
    this.crowdBand.Q.value = 0.5;
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    src.connect(this.crowdBand).connect(this.crowdGain).connect(this.master);
    src.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  private get t() {
    return this.ctx!.currentTime;
  }

  crowd(excitement: number, mood: number, playing: boolean, dt: number) {
    if (!this.ctx) return;
    const target = playing ? 0.05 + excitement * 0.2 : 0.03;
    this.crowdGain.gain.setTargetAtTime(target, this.t, 0.3);
    this.crowdBand.frequency.setTargetAtTime(380 + mood * 6 + excitement * 500, this.t, 0.4);
    if (playing && mood < 25) {
      this.booT -= dt;
      if (this.booT <= 0) {
        this.boo();
        this.booT = 5 + Math.random() * 3;
      }
    }
  }

  private brass(freq: number, at: number, dur: number, vol = 0.12) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(400, at);
    f.frequency.linearRampToValueAtTime(2600, at + 0.04);
    f.frequency.exponentialRampToValueAtTime(900, at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.025);
    g.gain.setTargetAtTime(vol * 0.6, at + 0.06, 0.08);
    g.gain.setTargetAtTime(0, at + dur, 0.04);
    for (const det of [-7, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(f);
      o.start(at);
      o.stop(at + dur + 0.3);
    }
    f.connect(g).connect(this.master);
  }

  private tone(type: OscillatorType, f0: number, f1: number, at: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + dur + 0.05);
    return o;
  }

  private noiseHit(at: number, dur: number, freq: number, vol: number, type: BiquadFilterType = 'lowpass', f1?: number) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(at, Math.random());
    s.stop(at + dur + 0.05);
  }

  private cheer(at: number, dur: number, vol: number) {
    this.noiseHit(at, dur, 1400, vol, 'bandpass', 900);
  }

  touchdown() {
    if (!this.ctx) return;
    const t = this.t;
    ['G4', 'C5', 'E5', 'G5'].forEach((n, i) => this.brass(NOTE(n), t + i * 0.11, 0.1));
    for (const n of ['C5', 'E5', 'G5', 'C4']) this.brass(NOTE(n), t + 0.46, 0.7, 0.08);
    this.cheer(t, 2.6, 0.5);
  }

  /** Clutch level-up: a quicker, higher run than the touchdown, a held chord, and a bigger roar. */
  clutch() {
    if (!this.ctx) return;
    const t = this.t;
    ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => this.brass(NOTE(n), t + i * 0.08, 0.09));
    for (const n of ['C5', 'G5', 'C6']) this.brass(NOTE(n), t + 0.34, 0.9, 0.09);
    this.cheer(t, 2.2, 0.55);
  }

  fieldGoal() {
    if (!this.ctx) return;
    const t = this.t;
    this.brass(NOTE('E5'), t, 0.12);
    this.brass(NOTE('G5'), t + 0.14, 0.35);
    this.cheer(t, 1.4, 0.3);
  }

  awayScores() {
    if (!this.ctx) return;
    const t = this.t;
    ['Bb3', 'A3', 'Ab3'].forEach((n, i) => this.brass(NOTE(n), t + i * 0.32, 0.26, 0.1));
    const o = this.tone('sawtooth', NOTE('G3'), NOTE('G3') * 0.94, t + 0.96, 0.9, 0.08);
    o.detune.setValueAtTime(0, t + 0.96);
    this.tone('sine', 1400, 300, t, 0.7, 0.06);
  }

  lightsOn(step: number) {
    if (!this.ctx) return;
    const t = this.t;
    this.noiseHit(t, 0.18, 350, 0.5);
    this.tone('sine', 90 - step * 10, 40, t, 0.25, 0.5);
  }

  glug() {
    if (!this.ctx) return;
    const t = this.t;
    for (let i = 0; i < 4; i++) this.tone('sine', 220 + i * 40, 120, t + i * 0.09, 0.09, 0.25);
    this.noiseHit(t + 0.2, 0.6, 2500, 0.15, 'highpass');
  }

  squawk() {
    if (!this.ctx) return;
    const t = this.t;
    this.tone('sawtooth', 1100, 700, t, 0.12, 0.07);
    this.tone('sawtooth', 1300, 800, t + 0.15, 0.16, 0.07);
  }

  thoomp() {
    if (!this.ctx) return;
    const t = this.t;
    this.tone('sine', 160, 40, t, 0.3, 0.45);
    this.noiseHit(t, 0.08, 900, 0.3);
  }

  crackle() {
    if (!this.ctx) return;
    const t = this.t;
    for (let i = 0; i < 6; i++) this.noiseHit(t + Math.random() * 0.5, 0.04, 3000, 0.2, 'highpass');
  }

  pickup() {
    if (!this.ctx) return;
    this.noiseHit(this.t, 0.22, 500, 0.25, 'bandpass', 2400);
    this.tone('square', 330, 660, this.t, 0.08, 0.05);
  }

  drop(ok: boolean) {
    if (!this.ctx) return;
    const t = this.t;
    if (ok) {
      this.tone('square', 520, 1040, t, 0.08, 0.07);
      this.tone('square', 780, 1560, t + 0.07, 0.1, 0.06);
    } else {
      this.tone('square', 300, 180, t, 0.14, 0.06);
    }
  }

  fixed() {
    if (!this.ctx) return;
    const t = this.t;
    this.tone('triangle', 1320, 1300, t, 0.25, 0.18);
    this.tone('triangle', 1980, 1960, t + 0.08, 0.35, 0.12);
    this.cheer(t, 0.9, 0.18);
  }

  alarm() {
    if (!this.ctx) return;
    const t = this.t;
    this.tone('square', 880, 860, t, 0.09, 0.05);
    this.tone('square', 660, 650, t + 0.11, 0.09, 0.05);
  }

  boo() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = this.t;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.3);
    g.gain.linearRampToValueAtTime(0, t + 1.6);
    for (let i = 0; i < 6; i++) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(120 + Math.random() * 60, t);
      o.frequency.linearRampToValueAtTime(95 + Math.random() * 40, t + 1.6);
      o.connect(f);
      o.start(t);
      o.stop(t + 1.7);
    }
    f.connect(g).connect(this.master);
  }

  // Halftime: the house band plays a short oompah march.
  march(seconds: number) {
    if (!this.ctx) return;
    const t0 = this.t + 0.05;
    const beat = 0.32;
    const mel = ['C5', 'C5', 'E5', 'G5', 'E5', 'C5', 'D5', 'G4', 'C5', 'C5', 'E5', 'G5', 'A5', 'G5', 'E5', 'C5'];
    const bass = ['C3', 'G3', 'C3', 'G3', 'G2', 'D3', 'G2', 'D3'];
    const n = Math.floor(seconds / beat);
    for (let i = 0; i < n; i++) {
      const at = t0 + i * beat;
      this.tone('triangle', NOTE(bass[i % bass.length]), NOTE(bass[i % bass.length]), at, beat * 0.8, 0.22);
      if (i % 2) this.noiseHit(at, 0.07, 2600, 0.12, 'highpass');
      this.brass(NOTE(mel[i % mel.length]), at, beat * 0.75, 0.06);
    }
  }

  finalHorn(stars: number) {
    if (!this.ctx) return;
    const t = this.t;
    this.tone('sawtooth', 220, 210, t, 1.2, 0.12);
    if (stars >= 2) ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => this.brass(NOTE(n), t + 1.0 + i * 0.13, 0.16));
  }

  vans() {
    if (!this.ctx) return;
    const t = this.t;
    for (let i = 0; i < 3; i++) {
      this.tone('square', 392, 392, t + i * 0.5, 0.16, 0.06);
      this.tone('square', 330, 330, t + i * 0.5 + 0.18, 0.2, 0.06);
    }
    this.awayScores();
  }
}
