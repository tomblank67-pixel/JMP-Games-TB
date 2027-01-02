/**
 * „Stadt, Land, Fluss“ – dezente Soundeffekte, komplett per Web Audio erzeugt (keine Dateien).
 * Papier-Rascheln, Rattern des Buchstaben-Rads, Stempel, Ticken im Endspurt, STOPP-Buzzer.
 * Stummschalter wird in localStorage gemerkt.
 */
import { audioWake } from "../../client/power";

const KEY = "stadtland-sound";

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  enabled = true;

  constructor() {
    try {
      this.enabled = localStorage.getItem(KEY) !== "off";
    } catch {
      /* privater Modus */
    }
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

  /** Browser erlauben Ton erst nach einer Geste → bei jedem Tippen aufrufen */
  unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.6;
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

  private ready(): AudioContext | null {
    if (!this.enabled || !this.ctx || !this.master || !audioWake(this.ctx)) return null;
    return this.ctx;
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      const len = Math.floor(ctx.sampleRate * 1.5);
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  private tone(freq: number, start: number, dur: number, vol: number, type: OscillatorType = "sine", glideTo?: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur * 0.9);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.012, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** gefiltertes Rauschen (Papier, Stempel-Klatsch) */
  private hiss(start: number, dur: number, vol: number, type: BiquadFilterType, freq: number, q = 0.9, sweepTo?: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + start;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  /** Blatt umblättern / Papier rascheln */
  rustle(): void {
    this.unlock();
    this.hiss(0, 0.16, 0.16, "bandpass", 2600, 0.7, 5200);
    this.hiss(0.12, 0.22, 0.12, "bandpass", 4200, 0.6, 1800);
    this.hiss(0.3, 0.12, 0.06, "highpass", 3000);
  }

  /** ein Klick des Buchstaben-Rads */
  clack(): void {
    this.hiss(0, 0.03, 0.12, "bandpass", 1800, 3);
    this.tone(1400, 0, 0.025, 0.03, "square");
  }

  /** Stempel knallt aufs Papier */
  stamp(): void {
    this.tone(130, 0, 0.22, 0.32, "sine", 55);
    this.hiss(0, 0.09, 0.35, "lowpass", 900);
    this.hiss(0.01, 0.06, 0.12, "bandpass", 2400, 1.2);
  }

  /** Uhr-Ticken in den letzten Sekunden */
  tick(last = false): void {
    this.tone(last ? 1320 : 1760, 0, 0.05, last ? 0.08 : 0.05, "triangle");
    this.hiss(0, 0.02, 0.05, "highpass", 5000);
  }

  /** STOPP-Buzzer */
  buzzer(): void {
    this.unlock();
    this.tone(160, 0, 0.55, 0.16, "sawtooth", 140);
    this.tone(163, 0, 0.55, 0.12, "square", 142);
  }

  /** Zeit ist um */
  time(): void {
    this.tone(660, 0, 0.18, 0.1, "triangle");
    this.tone(440, 0.18, 0.35, 0.1, "triangle");
  }

  /** kleines Plopp (Feld fertig, Stern) */
  pop(): void {
    this.tone(620, 0, 0.09, 0.05, "sine", 980);
  }

  /** Zweifel / Durchstreichen */
  scratch(): void {
    this.hiss(0, 0.18, 0.12, "bandpass", 1400, 2, 700);
  }

  /** Punkte-Fanfare (Scoreboard / Podest) */
  fanfare(): void {
    this.unlock();
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.1, 0.35, 0.06, "triangle"));
  }
}
