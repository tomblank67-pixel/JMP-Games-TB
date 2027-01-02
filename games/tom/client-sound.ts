/**
 * „Schlag den Tom“ – Cartoon-/Arcade-Sounds, komplett per Web Audio API erzeugt
 * (keine Audiodateien). Abschaltbar, Einstellung im localStorage.
 * Browser erlauben Audio erst nach einer Nutzer-Geste → `unlock()` bei jedem Tippen.
 */
import { audioWake } from "../../client/power";

const KEY = "tom-sound";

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
    src.start(t);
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
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** „Bonk!“ – Hammer trifft Tom */
  bonk(): void {
    this.burst(0, 0.08, "bandpass", 1800, 900, 0.5);
    this.tone(0, 0.18, "square", 520, 140, 0.12);
    this.tone(0.06, 0.22, "triangle", 880, 300, 0.08); // „Autsch“-Quietschen
  }

  /** Goldener Tom: Glitzer-Arpeggio */
  gold(): void {
    this.bonk();
    [880, 1109, 1319, 1760].forEach((f, i) => this.tone(0.05 + i * 0.06, 0.18, "sine", f, f, 0.09));
  }

  /** Bomben-Tom: Rumms */
  boom(): void {
    this.burst(0, 0.6, "lowpass", 1400, 60, 0.7);
    this.tone(0, 0.5, "sawtooth", 160, 40, 0.15);
  }

  /** Daneben: leiser Plopp */
  miss(): void {
    this.tone(0, 0.09, "sine", 300, 180, 0.08);
  }

  /** Countdown-Piep (letzter = „Los!“) */
  beep(go = false): void {
    this.tone(0, go ? 0.35 : 0.12, "square", go ? 1046 : 523, go ? 1046 : 523, 0.07);
  }

  /** Rundenende: Fanfare */
  fanfare(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(i * 0.12, i === 3 ? 0.5 : 0.14, "square", f, f, 0.07));
  }
}
