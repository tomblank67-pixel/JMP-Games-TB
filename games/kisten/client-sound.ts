/**
 * „Kistenrausch“ – Klänge (Web Audio, keine Dateien) und Vibration.
 * Beides einzeln abschaltbar (localStorage). Audio startet erst nach einer Nutzer-Geste → unlock().
 */
import { audioWake } from "../../client/power";

const KEY_SOUND = "kisten-sound";
const KEY_BUZZ = "kisten-buzz";

function load(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}
function store(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    /* egal */
  }
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastTick = 0;
  enabled = load(KEY_SOUND);
  buzz = load(KEY_BUZZ);

  toggleSound(): boolean {
    this.enabled = !this.enabled;
    store(KEY_SOUND, this.enabled);
    if (this.enabled) this.unlock();
    return this.enabled;
  }

  toggleBuzz(): boolean {
    this.buzz = !this.buzz;
    store(KEY_BUZZ, this.buzz);
    if (this.buzz) this.vibrate(30);
    return this.buzz;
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
        this.master.gain.value = 0.6;
        this.master.connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 0.5);
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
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

  vibrate(pattern: number | number[]): void {
    if (!this.buzz) return;
    // Ohne vorheriges Antippen blockt der Browser (und meckert in der Konsole)
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* nicht unterstützt (z. B. iOS) */
    }
  }

  private ready(): AudioContext | null {
    return this.enabled && this.ctx && this.master && audioWake(this.ctx) ? this.ctx : null;
  }

  private tone(delay: number, dur: number, type: OscillatorType, f0: number, f1: number, gain: number, attack = 0.006): void {
    const ac = this.ready();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private hiss(delay: number, dur: number, from: number, to: number, gain: number, q = 1): void {
    const ac = this.ready();
    if (!ac || !this.noise) return;
    const t = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = q;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  /** Klick, wenn eine Karte die Mitte passiert. `slow` 0…1 → je langsamer, desto satter. */
  tick(slow: number): void {
    const now = performance.now();
    if (now - this.lastTick < 28) return;
    this.lastTick = now;
    const f = 2300 - slow * 700 + Math.random() * 120;
    this.tone(0, 0.028, "triangle", f, f * 0.55, 0.13 + slow * 0.08, 0.002);
    this.tone(0, 0.018, "square", 160, 90, 0.035 + slow * 0.05, 0.001);
    if (slow > 0.55) this.vibrate(6);
  }

  /** Kiste geht auf */
  open(): void {
    this.tone(0, 0.09, "square", 180, 70, 0.12, 0.002);
    this.hiss(0, 0.35, 600, 4000, 0.12, 0.8);
    this.tone(0.05, 0.25, "sine", 300, 900, 0.06);
    this.vibrate(20);
  }

  /** Walze steht */
  land(): void {
    this.tone(0, 0.16, "sine", 160, 60, 0.28, 0.003);
    this.hiss(0, 0.12, 2000, 600, 0.08, 1.5);
  }

  /** Aufdecken – je seltener, desto prächtiger */
  reveal(rarity: number): void {
    const N = (semi: number) => 440 * Math.pow(2, semi / 12);
    const chord = (delay: number, notes: number[], dur: number, gain: number, type: OscillatorType = "triangle") => {
      for (const n of notes) this.tone(delay, dur, type, N(n), N(n), gain);
    };
    switch (rarity) {
      case 0:
        chord(0, [3], 0.35, 0.09);
        this.vibrate(15);
        break;
      case 1:
        chord(0, [3], 0.2, 0.09);
        chord(0.09, [7], 0.4, 0.09);
        this.vibrate([20, 40, 20]);
        break;
      case 2:
        [3, 7, 10, 15].forEach((n, i) => chord(i * 0.07, [n], 0.45, 0.08));
        chord(0.3, [3, 10, 15], 0.8, 0.05, "sine");
        this.vibrate([25, 40, 25, 40, 60]);
        break;
      case 3:
        this.hiss(0, 0.6, 300, 6000, 0.12, 0.6);
        [0, 4, 7, 12, 16, 19].forEach((n, i) => chord(i * 0.06, [n], 0.5, 0.08));
        chord(0.36, [0, 7, 12, 16, 24], 1.6, 0.05, "sine");
        for (let i = 0; i < 8; i++) this.tone(0.5 + i * 0.07, 0.15, "sine", N(28 + (i % 4) * 3), N(28 + (i % 4) * 3), 0.025);
        this.vibrate([40, 50, 40, 50, 120]);
        break;
      case 5:
        // ◆ Trumpf (nach dem Herzschlag): Gong + Lichtblitz → doppelte Fanfare → Glockenregen
        this.tone(0, 3.2, "sine", 55, 50, 0.32, 0.004);
        this.tone(0, 2.4, "triangle", 110, 104, 0.12, 0.004);
        this.hiss(0, 1.4, 150, 9000, 0.2, 0.9);
        [0, 4, 7, 12, 7, 12, 16, 19].forEach((n, i) => chord(0.15 + i * 0.11, [n, n + 12], 0.55, 0.07, "sawtooth"));
        chord(1.1, [0, 4, 7, 12, 16, 19, 24], 3.2, 0.05, "sine");
        for (let i = 0; i < 28; i++) this.tone(1.2 + i * 0.07, 0.22, "sine", N(28 + ((i * 7) % 15)), N(28 + ((i * 7) % 15)), 0.025);
        this.vibrate([400, 100, 80, 60, 80, 60, 400]);
        break;
      default:
        // ★ Mythisch: Trommelwirbel → Fanfare → Funkeln
        for (let i = 0; i < 10; i++) this.tone(i * 0.045, 0.05, "square", 110 + i * 8, 80, 0.06 + i * 0.008, 0.002);
        this.hiss(0, 0.5, 200, 8000, 0.16, 0.5);
        [0, 4, 7, 12].forEach((n, i) => chord(0.48 + i * 0.09, [n, n + 12], 0.5, 0.07, "sawtooth"));
        chord(0.86, [0, 4, 7, 12, 16, 24], 2.2, 0.05, "sine");
        for (let i = 0; i < 14; i++) this.tone(1 + i * 0.06, 0.18, "sine", N(30 + ((i * 5) % 12)), N(30 + ((i * 5) % 12)), 0.025);
        this.vibrate([60, 40, 60, 40, 60, 40, 250]);
    }
  }

  /** ◆ Trumpf: ein Herzschlag (zwei dumpfe Schläge) */
  heartbeat(): void {
    this.tone(0, 0.18, "sine", 70, 40, 0.45, 0.004);
    this.tone(0.2, 0.22, "sine", 62, 36, 0.35, 0.004);
    this.vibrate([50, 120, 40]);
  }

  /** 📖 Neu fürs Album: kleiner Stempel + aufsteigendes Glitzern */
  fresh(): void {
    this.tone(0, 0.08, "square", 220, 90, 0.08, 0.002);
    this.hiss(0, 0.08, 1800, 500, 0.06, 1.2);
    [24, 28, 31, 36].forEach((n, i) => {
      const f = 440 * Math.pow(2, n / 12);
      this.tone(0.07 + i * 0.05, 0.18, "sine", f, f, 0.035);
    });
    this.vibrate([12, 30, 12]);
  }

  /** 📖 Kiste komplett / Belohnung: dicker Stempel + Münzregen */
  stamp(): void {
    this.tone(0, 0.22, "sine", 140, 45, 0.4, 0.003);
    this.hiss(0, 0.18, 2500, 400, 0.14, 1.1);
    for (let i = 0; i < 12; i++) {
      const f = 1800 + ((i * 7) % 5) * 260;
      this.tone(0.18 + i * 0.055, 0.12, "triangle", f, f * 1.02, 0.03);
    }
    this.vibrate([60, 60, 20, 20, 20, 20, 20]);
  }

  /** Gold-Karte („★“) in der Walze erscheint – kurzes Funkeln */
  sparkle(): void {
    this.tone(0, 0.2, "sine", 2600, 3400, 0.03);
  }
}
