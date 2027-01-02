/**
 * Vier-Eck-Pong – Soundeffekte per Web Audio API (keine Audiodateien).
 * Abschaltbar, Einstellung im localStorage. Audio erst nach einer Nutzer-Geste → `unlock()`.
 */
import { audioWake } from "../../client/power";

const KEY = "pong-sound";

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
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
        const AC =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.7;
        this.master.connect(this.ctx.destination);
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

  private tone(delay: number, dur: number, type: OscillatorType, f0: number, f1: number, gain: number): void {
    if (!this.enabled || !this.ctx || !this.master || !audioWake(this.ctx)) return;
    const ac = this.ctx;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Schlägertreffer – je schneller der Ball, desto höher */
  hit(speedRatio: number): void {
    const f = 440 + Math.min(1, Math.max(0, speedRatio)) * 440;
    this.tone(0, 0.09, "square", f, f * 0.98, 0.07);
    this.tone(0, 0.06, "sine", f * 2, f * 2, 0.04);
  }

  wall(): void {
    this.tone(0, 0.06, "triangle", 260, 220, 0.08);
  }

  /** Ball durchgelassen (eigene Seite → tiefer und länger) */
  goal(mine: boolean): void {
    if (mine) {
      this.tone(0, 0.5, "sawtooth", 330, 90, 0.07);
    } else {
      this.tone(0, 0.12, "sine", 660, 660, 0.08);
      this.tone(0.1, 0.22, "sine", 990, 990, 0.08);
    }
  }

  /** Countdown-Piep */
  beep(high: boolean): void {
    this.tone(0, high ? 0.18 : 0.1, "sine", high ? 880 : 520, high ? 880 : 520, 0.08);
  }

  out(): void {
    this.tone(0, 0.7, "triangle", 500, 60, 0.1);
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(i * 0.11, 0.25, "triangle", f, f, 0.08));
  }
}
