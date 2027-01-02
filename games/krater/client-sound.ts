/**
 * Kraterkrawall – Soundeffekte, komplett per Web Audio API erzeugt (keine Audiodateien).
 * Abschaltbar, Einstellung im localStorage. Browser erlauben Audio erst nach einer
 * Nutzer-Geste → `unlock()` bei jedem Tippen aufrufen.
 */
import { audioWake } from "../../client/power";

const KEY = "krater-sound";

export class Sfx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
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
        this.master.gain.value = 0.8;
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
    src.loop = dur > 0.9;
    const filter = ac.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(f0, t);
    filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(this.master!);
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
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Abschuss: Knall + tiefer Wumms */
  fire(): void {
    this.burst(0, 0.25, "lowpass", 3000, 300, 0.5);
    this.tone(0, 0.22, "sine", 160, 45, 0.5);
  }

  /** Pfeifen im Flug (fallender Ton), Länge in Sekunden */
  whistle(dur: number): void {
    if (dur < 0.4) return;
    this.tone(0.1, Math.min(dur, 6), "sine", 1400, 500, 0.035);
  }

  /** Explosion – `size` ≈ Radius (20…60) */
  boom(size: number, delay = 0): void {
    const k = Math.min(1, size / 55);
    this.burst(delay, 0.5 + k * 0.7, "lowpass", 1400 + k * 1200, 60, 0.45 + k * 0.4);
    this.tone(delay, 0.4 + k * 0.5, "sine", 110, 30, 0.5 + k * 0.4);
  }

  /** Erdklumpen: dumpfes Plumpsen */
  thud(): void {
    this.burst(0, 0.35, "lowpass", 500, 80, 0.6);
    this.tone(0, 0.25, "sine", 90, 40, 0.4);
  }

  laser(): void {
    this.tone(0, 0.5, "sawtooth", 1800, 120, 0.09);
    this.tone(0, 0.5, "square", 2400, 300, 0.04);
  }

  /** Metallisches Klonk bei Treffer */
  clank(delay = 0): void {
    this.tone(delay, 0.18, "square", 680, 420, 0.05);
    this.tone(delay, 0.25, "triangle", 1250, 900, 0.05);
  }

  /** Fahrgeräusch (kurzes Brummen pro Schritt) */
  drive(): void {
    this.burst(0, 0.16, "lowpass", 260, 140, 0.18);
  }

  teleport(): void {
    for (let i = 0; i < 4; i++) this.tone(i * 0.06, 0.12, "sine", 700 + i * 300, 1400 + i * 300, 0.06);
  }

  heal(): void {
    this.tone(0, 0.18, "sine", 520, 520, 0.08);
    this.tone(0.12, 0.25, "sine", 780, 780, 0.08);
  }

  shield(): void {
    this.tone(0, 0.45, "triangle", 300, 900, 0.07);
  }

  /** Du bist dran */
  turn(): void {
    this.tone(0, 0.12, "sine", 660, 660, 0.08);
    this.tone(0.13, 0.18, "sine", 990, 990, 0.08);
  }

  /** Panzer zerstört */
  wreck(delay = 0): void {
    this.boom(60, delay);
    this.tone(delay + 0.1, 0.9, "sawtooth", 240, 50, 0.05);
  }

  /** Rakete: zischendes Rauschen */
  rocket(dur: number): void {
    this.burst(0, Math.min(Math.max(dur, 0.4), 4), "bandpass", 2400, 900, 0.12);
  }

  /** Hüpfball: Boing */
  bounce(): void {
    this.tone(0, 0.22, "sine", 180, 520, 0.14);
  }

  /** Napalm-Flamme: Knistern */
  flame(): void {
    this.burst(0, 0.3, "highpass", 2500, 1200, 0.07);
  }

  /** Atombombe: tiefes, langes Grollen */
  nuke(): void {
    this.burst(0, 2.6, "lowpass", 900, 40, 1);
    this.tone(0, 2.2, "sine", 70, 22, 0.9);
  }

  /** Kiste eingesammelt */
  pickup(): void {
    [660, 880, 1320].forEach((f, i) => this.tone(i * 0.07, 0.16, "triangle", f, f, 0.08));
  }

  /** Kiste landet */
  crate(): void {
    this.burst(0, 0.18, "lowpass", 700, 200, 0.25);
  }

  /** Jetpack-Fauchen */
  jetpack(): void {
    this.burst(0, 0.95, "bandpass", 700, 1600, 0.2);
  }
}
