/**
 * Stadtbaron – dezente Soundeffekte, komplett per Web Audio API erzeugt (keine Dateien).
 * Abschaltbar (🔊/🔇), Einstellung im localStorage. Audio startet erst nach einer Geste → unlock().
 */
import { audioWake } from "../../client/power";

const KEY = "stadtbaron-sound";

export class Sfx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  enabled: boolean;

  constructor() {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      /* privater Modus */
    }
    this.enabled = stored !== "off";
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem(KEY, this.enabled ? "on" : "off");
    } catch {
      /* egal */
    }
    if (this.enabled) this.unlock();
    return this.enabled;
  }

  unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
      }
      audioWake(this.ctx, true);
    } catch {
      this.ctx = null;
    }
  }

  close(): void {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private ready(): AudioContext | null {
    if (!this.enabled || !this.ctx || !audioWake(this.ctx)) return null;
    return this.ctx;
  }

  private noise(ac: AudioContext): AudioBuffer {
    if (!this.noiseBuf) {
      const len = ac.sampleRate;
      this.noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuf;
  }

  private burst(delay: number, dur: number, type: BiquadFilterType, f0: number, f1: number, gain: number): void {
    const ac = this.ready();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = this.noise(ac);
    const filter = ac.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(f0, t);
    filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(ac.destination);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private tone(delay: number, dur: number, type: OscillatorType, f0: number, f1: number, gain: number): void {
    const ac = this.ready();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Würfel klackern im Becher */
  dice(): void {
    for (let i = 0; i < 7; i++) this.burst(i * 0.075 + Math.random() * 0.03, 0.05, "bandpass", 3200, 1800, 0.25);
    this.burst(0.62, 0.08, "bandpass", 2200, 900, 0.35);
    this.burst(0.74, 0.06, "bandpass", 2600, 1000, 0.25);
  }

  /** Ein Hüpfer der Figur */
  step(i = 0): void {
    const f = 520 + (i % 2) * 90;
    this.tone(0, 0.07, "triangle", f, f * 1.5, 0.06);
  }

  /** Kassen-Klingeln */
  cash(): void {
    this.burst(0, 0.06, "highpass", 5000, 3000, 0.18);
    this.tone(0.05, 0.5, "sine", 2093, 2093, 0.09);
    this.tone(0.12, 0.6, "sine", 2637, 2637, 0.08);
  }

  /** Gekauft: fröhlicher Dreiklang */
  buy(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(i * 0.08, 0.25, "triangle", f, f, 0.08));
  }

  /** Gefängnis-Sirene */
  siren(): void {
    for (let i = 0; i < 3; i++) {
      this.tone(i * 0.5, 0.25, "sawtooth", 620, 880, 0.035);
      this.tone(i * 0.5 + 0.25, 0.25, "sawtooth", 880, 620, 0.035);
    }
  }

  /** Karte umdrehen */
  card(): void {
    this.burst(0, 0.18, "bandpass", 1200, 4000, 0.2);
    this.tone(0.15, 0.2, "sine", 880, 1320, 0.05);
  }

  /** Hammerschläge beim Bauen */
  build(): void {
    for (let i = 0; i < 3; i++) {
      this.burst(i * 0.13, 0.07, "lowpass", 1400, 300, 0.4);
      this.tone(i * 0.13, 0.08, "square", 220, 140, 0.03);
    }
  }

  /** Abriss / Hypothek */
  thud(): void {
    this.tone(0, 0.3, "sine", 180, 60, 0.25);
  }

  /** Du bist dran */
  turn(): void {
    this.tone(0, 0.14, "sine", 784, 784, 0.07);
    this.tone(0.14, 0.2, "sine", 1175, 1175, 0.07);
  }

  /** Pleite: trauriges Posaunen-Wah */
  sad(): void {
    [392, 370, 349, 294].forEach((f, i) => this.tone(i * 0.32, i === 3 ? 0.9 : 0.3, "sawtooth", f, i === 3 ? f * 0.9 : f, 0.04));
  }

  /** Jackpot / Sieg */
  fanfare(): void {
    [523, 659, 784, 659, 784, 1047].forEach((f, i) => this.tone(i * 0.11, i === 5 ? 0.6 : 0.16, "triangle", f, f, 0.08));
  }
}
