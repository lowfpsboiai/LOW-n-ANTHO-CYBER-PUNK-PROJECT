/* NEON GRID — tiny WebAudio synth SFX */

type Kind =
  | "shoot"
  | "laser"
  | "rail"
  | "missile"
  | "kill"
  | "bigboom"
  | "boom"
  | "build"
  | "upgrade"
  | "sell"
  | "move"
  | "leak"
  | "wave"
  | "clear"
  | "power"
  | "emp"
  | "emp_tick"
  | "flame"
  | "alarm"
  | "win"
  | "lose"
  | "click";

const LAST: Record<string, number> = {};
const MIN_GAP: Partial<Record<Kind, number>> = {
  shoot: 0.07,
  laser: 0.09,
  rail: 0.2,
  missile: 0.15,
  kill: 0.05,
  flame: 0.18,
  emp_tick: 0.3,
  boom: 0.1,
};

/* ---- generative neon ambience ---- */

/* chord loop: Am — F — C — G */
const CHORDS: { root: number; triad: number[] }[] = [
  { root: 110.0, triad: [220.0, 261.63, 329.63] },
  { root: 87.31, triad: [174.61, 220.0, 261.63] },
  { root: 130.81, triad: [261.63, 329.63, 392.0] },
  { root: 98.0, triad: [196.0, 246.94, 293.66] },
];
const BAR = 4.0; /* seconds per chord */
const SLOT = 0.5; /* scheduler granularity (8 slots / bar) */

class SoundFX {
  ctx: AudioContext | null = null;
  muted = false;
  master = 0.8;
  sfx = 0.8;
  music = 0.5;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private busesReady = false;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicVoices: OscillatorNode[] = [];
  private barIdx = 0;
  private nextBarAt = 0;

  init() {
    if (!this.ctx) {
      try {
        const AC =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        this.ctx = new AC();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && !this.busesReady) {
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfx;
      this.musicBus.gain.value = this.music;
      this.sfxBus.connect(this.ctx.destination);
      this.musicBus.connect(this.ctx.destination);
      this.busesReady = true;
      this.startMusic();
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }

  /** master gain node that sfx + music buses feed into */
  private get out(): AudioNode {
    return this.sfxBus || this.ctx!.destination;
  }

  setMaster(v: number) {
    this.master = Math.max(0, Math.min(1, v));
    if (this.sfxBus) this.sfxBus.gain.value = this.sfx * this.master;
    if (this.musicBus) this.musicBus.gain.value = this.music * this.master;
  }

  setSfx(v: number) {
    this.sfx = Math.max(0, Math.min(1, v));
    if (this.sfxBus) this.sfxBus.gain.value = this.sfx * this.master;
  }

  setMusic(v: number) {
    this.music = Math.max(0, Math.min(1, v));
    if (this.musicBus) this.musicBus.gain.value = this.music * this.master;
  }

  /**
   * cinematic shutdown: buses sweep down, a clean descending whoosh plays,
   * ALL pending music notes are killed, then silence. No stray dings.
   */
  powerDown(sec = 1.2) {
    if (!this.ctx) return;
    this.muted = true; /* stop new sfx + music scheduling immediately */
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    const now = this.ctx.currentTime;
    const tEnd = now + sec;

    /* kill every already-scheduled music voice */
    for (const osc of this.musicVoices) {
      try {
        osc.stop(now);
      } catch {
        /* already stopped */
      }
    }
    this.musicVoices = [];

    /* sweep both buses to zero */
    for (const bus of [this.sfxBus, this.musicBus]) {
      if (!bus) continue;
      const g = bus.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.exponentialRampToValueAtTime(0.0001, tEnd);
    }

    /* descending whoosh: filtered noise gliding down 2 octaves (direct out) */
    const len = Math.floor(this.ctx.sampleRate * sec);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(2400, now);
    f.frequency.exponentialRampToValueAtTime(90, tEnd);
    f.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.1, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    src.connect(f).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(tEnd);

    /* low sub thump as the lights go out */
    const sub = this.ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(120, now);
    sub.frequency.exponentialRampToValueAtTime(30, tEnd);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.exponentialRampToValueAtTime(0.08, now + 0.1);
    sg.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    sub.connect(sg).connect(this.ctx.destination);
    sub.start(now);
    sub.stop(tEnd + 0.05);
  }

  /** bring sound back: sweep buses up over 0.4s and restart the music clock */
  powerUp() {
    this.muted = false;
    this.init();
    if (this.ctx && this.sfxBus && this.musicBus) {
      const now = this.ctx.currentTime;
      for (const [bus, v] of [
        [this.sfxBus, this.sfx],
        [this.musicBus, this.music],
      ] as [GainNode, number][]) {
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(0.0001, now);
        bus.gain.exponentialRampToValueAtTime(Math.max(0.0001, v * this.master), now + 0.4);
      }
    }
    this.startMusic();
    this.play("power");
  }

  /* ============ generative neon music ============ */

  private startMusic() {
    if (this.musicTimer || !this.ctx) return;
    this.nextBarAt = this.ctx.currentTime + 0.1;
    this.musicTimer = setInterval(() => this.scheduleMusic(), 200);
  }

  private scheduleMusic() {
    if (!this.ctx || !this.musicBus) return;
    if (this.muted || this.master <= 0 || this.music <= 0) {
      /* keep the clock rolling but stay silent */
      this.nextBarAt = Math.max(this.nextBarAt, this.ctx.currentTime + 0.1);
      return;
    }
    while (this.nextBarAt < this.ctx.currentTime + 0.5) {
      this.playBar(this.nextBarAt, this.barIdx++);
      this.nextBarAt += BAR;
    }
  }

  /** one 4-second bar: bass drone, soft pad chord, sparse arp notes */
  private playBar(at: number, idx: number) {
    if (!this.ctx || !this.musicBus) return;
    const chord = CHORDS[idx % CHORDS.length];

    /* deep bass drone */
    const bass = this.ctx.createOscillator();
    bass.type = "sine";
    bass.frequency.value = chord.root;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.0001, at);
    bg.gain.exponentialRampToValueAtTime(0.16, at + 0.6);
    bg.gain.exponentialRampToValueAtTime(0.0001, at + BAR);
    bass.connect(bg).connect(this.musicBus);
    bass.start(at);
    bass.stop(at + BAR + 0.05);
    this.musicVoices.push(bass);

    /* warm pad chord (detuned triangle) */
    for (let i = 0; i < chord.triad.length; i++) {
      const f = chord.triad[i];
      for (let d = 0; d < 2; d++) {
        const osc = this.ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.value = f;
        osc.detune.value = d === 0 ? -6 : 6;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.035, at + 1.2);
        g.gain.exponentialRampToValueAtTime(0.0001, at + BAR * 0.95);
        osc.connect(g).connect(this.musicBus);
        osc.start(at);
        osc.stop(at + BAR * 0.95 + 0.05);
        this.musicVoices.push(osc);
      }
    }

    /* sparse pentatonic arp, pseudo-random but seeded per bar */
    const scale = [0, 3, 5, 7, 10];
    const rootHz = chord.root * 4;
    for (let s = 0; s < 8; s++) {
      const r = Math.abs(Math.sin(idx * 12.9898 + s * 78.233) * 43758.5453) % 1;
      if (r > 0.42) continue; /* play ~58% of slots */
      const semis = scale[Math.floor(r * 97) % scale.length];
      const f = rootHz * Math.pow(2, semis / 12);
      const noteAt = at + s * SLOT;
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, noteAt);
      g.gain.exponentialRampToValueAtTime(0.05, noteAt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, noteAt + 0.9);
      osc.connect(g).connect(this.musicBus);
      osc.start(noteAt);
      osc.stop(noteAt + 0.95);
      this.musicVoices.push(osc);
    }

    /* prune finished voices */
    if (this.musicVoices.length > 64)
      this.musicVoices = this.musicVoices.slice(-32);
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    slideTo?: number
  ) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** soft neon chime: mellow sine with a gentle upward shimmer and airy decay */
  private chime(freq: number, dur: number, vol: number, shimmerTo?: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.out);

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (shimmerTo) osc.frequency.exponentialRampToValueAtTime(shimmerTo, t + dur);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + dur + 0.02);

    /* faint octave harmonic for glow */
    const osc2 = this.ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 2, t);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.exponentialRampToValueAtTime(vol * 0.3, t + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.7);
    osc2.connect(g2).connect(this.out);
    osc2.start(t);
    osc2.stop(t + dur * 0.7 + 0.02);
  }

  private noise(dur: number, vol: number, freq: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.out);
    src.start(t);
  }

  play(kind: Kind) {
    if (this.muted || !this.ctx || this.master <= 0) return;
    const now = performance.now();
    const gap = MIN_GAP[kind];
    if (gap) {
      if (now - (LAST[kind] || 0) < gap * 1000) return;
      LAST[kind] = now;
    }
    switch (kind) {
      case "shoot":
        this.tone(880, 0.05, "square", 0.02, 320);
        break;
      case "laser":
        this.tone(1400, 0.06, "sawtooth", 0.015, 900);
        break;
      case "rail":
        this.tone(120, 0.3, "square", 0.08, 40);
        this.noise(0.15, 0.06, 2000);
        break;
      case "missile":
        this.noise(0.25, 0.03, 900);
        this.tone(300, 0.2, "sawtooth", 0.02, 700);
        break;
      case "kill":
        this.noise(0.1, 0.05, 1600);
        break;
      case "bigboom":
        this.noise(0.7, 0.16, 400);
        this.tone(90, 0.5, "square", 0.1, 35);
        break;
      case "boom":
        this.noise(0.3, 0.1, 700);
        this.tone(140, 0.25, "square", 0.06, 50);
        break;
      case "build":
        /* soft neon chime: warm sine with gentle shimmer */
        this.chime(520, 0.18, 0.04, 784);
        break;
      case "upgrade":
        this.chime(523, 0.16, 0.045, 784);
        setTimeout(() => this.ctx && this.chime(659, 0.16, 0.045, 988), 90);
        setTimeout(() => this.ctx && this.chime(784, 0.22, 0.05, 1175), 180);
        break;
      case "sell":
        this.chime(784, 0.14, 0.035, 523);
        break;
      case "move":
        this.chime(440, 0.14, 0.035, 660);
        break;
      case "leak":
        this.tone(200, 0.35, "sawtooth", 0.1, 120);
        break;
      case "wave":
        this.tone(300, 0.12, "square", 0.05);
        setTimeout(() => this.ctx && this.tone(400, 0.12, "square", 0.05), 120);
        break;
      case "clear":
        this.tone(660, 0.1, "square", 0.06);
        setTimeout(() => this.ctx && this.tone(880, 0.15, "square", 0.06), 110);
        break;
      case "power":
        this.tone(200, 0.3, "sawtooth", 0.07, 1200);
        break;
      case "emp":
        this.tone(60, 0.6, "sine", 0.14, 2400);
        this.noise(0.5, 0.05, 3000);
        break;
      case "emp_tick":
        this.tone(1200, 0.07, "sine", 0.02, 400);
        break;
      case "flame":
        this.noise(0.16, 0.025, 500);
        break;
      case "alarm":
        this.tone(700, 0.3, "square", 0.09, 350);
        setTimeout(() => this.ctx && this.tone(700, 0.3, "square", 0.09, 350), 350);
        break;
      case "win":
        [523, 659, 784, 1046].forEach((f, i) =>
          setTimeout(() => this.ctx && this.tone(f, 0.22, "square", 0.07), i * 180)
        );
        break;
      case "lose":
        [400, 300, 200, 120].forEach((f, i) =>
          setTimeout(() => this.ctx && this.tone(f, 0.3, "sawtooth", 0.08), i * 220)
        );
        break;
      case "click":
        this.chime(880, 0.07, 0.025, 1174);
        break;
    }
  }
}

export const sfx = new SoundFX();
