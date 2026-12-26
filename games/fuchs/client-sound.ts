/**
 * „Fuchs im Anflug“ – Klänge per Web Audio (keine Dateien, alles eigene Töne): Motor, Pfanne, Federn, Fanfare.
 * Abschaltbar, gemerkt im localStorage. Audio erst nach einer Nutzer-Geste → `unlock()`.
 */
const KEY = "jmp.fuchs.sound";

export class Sfx {
  private ac: AudioContext | null = null;
  private out: GainNode | null = null;
  private motor: { o1: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode } | null = null;
  private noise: AudioBuffer | null = null;
  on = true;

  constructor() {
    try {
      this.on = localStorage.getItem(KEY) !== "off";
    } catch {
      /* egal */
    }
  }

  toggle(): boolean {
    this.on = !this.on;
    try {
      localStorage.setItem(KEY, this.on ? "on" : "off");
    } catch {
      /* egal */
    }
    if (this.on) this.unlock();
    else this.engine(0, 0, false);
    return this.on;
  }

  unlock(): void {
    if (!this.on) return;
    try {
      if (!this.ac) {
        const ac = (this.ac = new AudioContext());
        this.out = ac.createGain();
        this.out.gain.value = 0.6;
        this.out.connect(ac.destination);
        this.noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const o1 = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
        o1.type = "sawtooth";
        o2.type = "square";
        f.type = "lowpass";
        f.frequency.value = 320;
        g.gain.value = 0;
        o1.connect(f);
        o2.connect(f);
        f.connect(g).connect(this.out);
        o1.start();
        o2.start();
        this.motor = { o1, o2, f, g };
      }
      if (this.ac.state === "suspended") void this.ac.resume();
    } catch {
      this.ac = null;
    }
  }

  /** Motorbrummen: tiefer Flug = lauter, schneller = höher */
  engine(h: number, speed: number, active: boolean): void {
    const m = this.motor, ac = this.ac;
    if (!m || !ac) return;
    const t = ac.currentTime;
    const f = 48 + speed * 5.5;
    m.o1.frequency.setTargetAtTime(f, t, 0.08);
    m.o2.frequency.setTargetAtTime(f * 0.503, t, 0.08);
    m.f.frequency.setTargetAtTime(240 + speed * 45, t, 0.08);
    m.g.gain.setTargetAtTime(active && this.on ? 0.075 / (1 + Math.max(0, h - 1) * 0.35) : 0, t, 0.1);
  }

  private tone(d: number, dur: number, type: OscillatorType, f0: number, f1: number, vol: number, vib = 0): void {
    const ac = this.ac;
    if (!this.on || !ac || !this.out || ac.state !== "running") return;
    const t = ac.currentTime + d;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (vib) {
      const l = ac.createOscillator(), lg = ac.createGain();
      l.frequency.value = 17;
      lg.gain.value = vib;
      l.connect(lg).connect(o.frequency);
      l.start(t);
      l.stop(t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.03);
  }
  private hiss(d: number, dur: number, freq: number, vol: number): void {
    const ac = this.ac;
    if (!this.on || !ac || !this.out || !this.noise || ac.state !== "running") return;
    const t = ac.currentTime + d;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = this.noise;
    f.type = "bandpass";
    f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.4, dur + 0.05);
  }

  /** Pfanne trifft: metallisches „Dong“ + federndes „Boing“ */
  flip(q: number, mine: boolean): void {
    const v = mine ? 1 : 0.5;
    for (const [k, a] of [[1, 0.16], [2.76, 0.08], [5.4, 0.04]]) this.tone(0, 0.5, "sine", 392 * k, 386 * k, a * v);
    this.tone(0.02, 0.45, "triangle", 150, 520 + q * 160, 0.16 * v, 45);
    this.hiss(0, 0.07, 2600, 0.25 * v);
    if (q === 2) [1175, 1480, 1760, 2349].forEach((f, i) => this.tone(0.08 + i * 0.055, 0.22, "sine", f, f, 0.07 * v));
  }
  whiff(): void {
    this.hiss(0, 0.16, 900, 0.22);
    this.tone(0, 0.13, "triangle", 210, 130, 0.08);
  }
  /** Huhn weg: „Plopp“ + empörtes Gackern */
  hit(mine: boolean): void {
    const v = mine ? 1 : 0.6;
    this.tone(0, 0.11, "sine", 240, 900, 0.28 * v);
    this.hiss(0.02, 0.3, 1500, 0.15 * v);
    [0.13, 0.24, 0.35].forEach((d, i) => this.tone(d, i === 2 ? 0.26 : 0.08, "sawtooth", i === 2 ? 620 : 520, i === 2 ? 940 : 430, 0.055 * v, 30));
    if (mine) this.tone(0.1, 0.5, "triangle", 200, 70, 0.14);
  }
  egg(): void {
    [784, 988, 1319, 1568].forEach((f, i) => this.tone(i * 0.07, 0.3, "sine", f, f, 0.1));
  }
  beep(high: boolean): void {
    this.tone(0, high ? 0.35 : 0.13, "triangle", high ? 880 : 494, high ? 880 : 494, 0.14);
  }
  /** Eigene kleine Hof-Fanfare */
  win(): void {
    const n: [number, number][] = [[392, 0], [494, 0.12], [587, 0.24], [784, 0.36], [659, 0.56], [784, 0.7], [988, 0.84]];
    for (const [f, d] of n) {
      this.tone(d, 0.3, "triangle", f, f, 0.13);
      this.tone(d, 0.3, "square", f / 2, f / 2, 0.025);
    }
  }
  lose(): void {
    [440, 392, 330, 247].forEach((f, i) => this.tone(i * 0.17, 0.28, "triangle", f, f * 0.96, 0.11));
  }
  close(): void {
    void this.ac?.close().catch(() => undefined);
    this.ac = null;
    this.motor = null;
  }
}
