/**
 * Schach – dezente Soundeffekte, komplett per Web Audio API erzeugt (keine Audiodateien).
 * Abschaltbar, Einstellung im localStorage. `unlock()` bei jeder Nutzer-Geste aufrufen.
 */
import { audioWake } from "../../client/power";

const KEY = "schach-sound";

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
      const len = Math.floor(ac.sampleRate * 0.5);
      this.noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuf;
  }

  /** Kurzes, gefiltertes Rauschen – klingt wie Holz auf Holz */
  private knock(delay: number, freq: number, gain: number, dur = 0.07): void {
    const ac = this.ready();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = this.noise(ac);
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = freq;
    bp.Q.value = 3.5;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(ac.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
    // tiefer „Körper“ des Klacks
    this.tone(delay, dur * 1.4, "sine", freq / 5, freq / 8, gain * 0.5);
  }

  private tone(delay: number, dur: number, type: OscillatorType, f0: number, f1: number, gain: number): void {
    const ac = this.ready();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  move(): void {
    this.knock(0, 1500, 0.5);
  }

  capture(): void {
    this.knock(0, 1100, 0.6, 0.09);
    this.knock(0.055, 2100, 0.45, 0.06);
  }

  castle(): void {
    this.knock(0, 1400, 0.45);
    this.knock(0.13, 1700, 0.45);
  }

  check(): void {
    this.tone(0.05, 0.16, "triangle", 880, 880, 0.12);
    this.tone(0.2, 0.22, "triangle", 1175, 1175, 0.1);
  }

  promote(): void {
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(0.06 + i * 0.07, 0.18, "sine", f, f, 0.09));
  }

  select(): void {
    this.tone(0, 0.05, "sine", 1800, 1600, 0.025);
  }

  illegal(): void {
    this.tone(0, 0.14, "square", 180, 140, 0.04);
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(0.1 + i * 0.12, 0.35, "triangle", f, f, 0.12));
  }

  lose(): void {
    [440, 392, 330, 262].forEach((f, i) => this.tone(0.1 + i * 0.16, 0.4, "sine", f, f * 0.98, 0.1));
  }

  draw(): void {
    this.tone(0.1, 0.35, "sine", 523, 523, 0.1);
    this.tone(0.3, 0.45, "sine", 523, 523, 0.08);
  }
}
