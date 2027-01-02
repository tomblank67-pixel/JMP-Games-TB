/**
 * Quoridor – kleine Soundeffekte, komplett per Web Audio API erzeugt
 * (keine Audiodateien). Abschaltbar, Einstellung im localStorage.
 *
 * Browser erlauben Audio erst nach einer Nutzer-Geste → `unlock()` bei jedem Tippen aufrufen.
 */
import { audioWake } from "../../client/power";

const KEY = "quoridor-sound";

export class Sfx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  enabled: boolean;

  constructor() {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      /* privater Modus o. ä. */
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

  /** Gefiltertes Rauschen mit Hüllkurve */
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
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(ac.destination);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  /** Ton mit Frequenz-Rampe */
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
    g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Weicher Schritt aufs Gras */
  step(): void {
    this.burst(0, 0.12, "lowpass", 900, 200, 0.25);
    this.tone(0, 0.08, "sine", 260, 180, 0.08);
  }

  /** Sprung über eine Figur */
  jump(): void {
    this.tone(0, 0.22, "sine", 320, 760, 0.1);
    this.burst(0.22, 0.12, "lowpass", 900, 200, 0.25);
  }

  /** Holzbalken landet: dumpfes „Tock“ */
  wall(): void {
    this.tone(0, 0.16, "triangle", 210, 120, 0.35);
    this.tone(0, 0.06, "square", 900, 500, 0.04);
    this.burst(0, 0.09, "bandpass", 1600, 700, 0.3);
  }

  /** Ungültig */
  nope(): void {
    this.tone(0, 0.12, "square", 180, 150, 0.05);
    this.tone(0.13, 0.14, "square", 150, 120, 0.05);
  }

  /** Du bist dran */
  turn(): void {
    this.tone(0, 0.12, "sine", 660, 660, 0.07);
    this.tone(0.13, 0.16, "sine", 880, 880, 0.07);
  }

  /** Ziel erreicht */
  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(i * 0.12, 0.3, "triangle", f, f, 0.12));
  }
}
