/**
 * „Alpine Rush“ – Klänge (Web Audio, alles erzeugt, keine Dateien):
 * Fahrtwind + Schneerauschen laufen durch und folgen Tempo/Carven, dazu kurze Effekte.
 */
export type Sfx = "beep" | "go" | "miss" | "jump" | "land" | "perfect" | "crash" | "puff" | "boost" | "fence" | "finish";

export interface Sound {
  unlock(): void;
  set(on: boolean): void;
  /** speed 0…1, carve 0…1, air */
  drive(speed: number, carve: number, air: boolean, ice: boolean): void;
  quiet(): void;
  gate(combo: number): void;
  play(k: Sfx, power?: number): void;
  destroy(): void;
}

export function createSound(): Sound {
  let ac: AudioContext | null = null;
  let master: GainNode | null = null;
  let wind: { g: GainNode; f: BiquadFilterNode } | null = null;
  let carve: { g: GainNode; f: BiquadFilterNode } | null = null;
  let noise: AudioBuffer | null = null;
  let on = true;

  function boot(): void {
    if (ac) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      ac = new AC();
    } catch {
      return;
    }
    master = ac.createGain();
    master.gain.value = on ? 0.55 : 0;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp).connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const s = ac!.createBufferSource();
      s.buffer = noise;
      s.loop = true;
      const f = ac!.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ac!.createGain();
      g.gain.value = 0;
      s.connect(f).connect(g).connect(master!);
      s.start();
      return { g, f };
    };
    wind = loop("bandpass", 400, 0.7);
    carve = loop("bandpass", 2600, 0.9);
  }

  function tone(f: number, t0: number, len: number, vol: number, type: OscillatorType = "sine", to = f): void {
    if (!ac || !master) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    const t = ac.currentTime + t0;
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  function hiss(t0: number, len: number, vol: number, freq: number, to = freq, q = 0.8, type: BiquadFilterType = "bandpass"): void {
    if (!ac || !master || !noise) return;
    const s = ac.createBufferSource();
    s.buffer = noise;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    const g = ac.createGain();
    const t = ac.currentTime + t0;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random());
    s.stop(t + len);
  }

  const onVis = () => {
    if (!ac) return;
    if (document.hidden) void ac.suspend();
    else if (on) void ac.resume();
  };
  document.addEventListener("visibilitychange", onVis);

  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  return {
    unlock() {
      if (!on) return;
      boot();
      if (ac?.state === "suspended") void ac.resume();
    },
    set(v) {
      on = v;
      if (master && ac) master.gain.setTargetAtTime(v ? 0.55 : 0, ac.currentTime, 0.03);
      if (v) this.unlock();
    },
    drive(speed, c, air, ice) {
      if (!ac || !wind || !carve || !on) return;
      const t = ac.currentTime;
      wind.g.gain.setTargetAtTime(0.02 + speed * speed * 0.5 * (air ? 1.25 : 1), t, 0.12);
      wind.f.frequency.setTargetAtTime(260 + speed * 900, t, 0.12);
      carve.g.gain.setTargetAtTime(air ? 0 : 0.03 * speed + c * 0.34, t, 0.05);
      carve.f.frequency.setTargetAtTime(ice ? 5200 : 1700 + c * 1500, t, 0.06);
    },
    quiet() {
      if (!ac || !wind || !carve) return;
      wind.g.gain.setTargetAtTime(0, ac.currentTime, 0.3);
      carve.g.gain.setTargetAtTime(0, ac.currentTime, 0.1);
    },
    gate(combo) {
      if (!ac || !on) return;
      const f = 660 * 2 ** (SCALE[Math.min(combo - 1, SCALE.length - 1)]! / 12);
      tone(f, 0, 0.5, 0.22);
      tone(f * 2, 0, 0.34, 0.1);
      tone(f * 3.01, 0, 0.16, 0.05);
    },
    play(k, power = 1) {
      if (!ac || !on) return;
      switch (k) {
        case "beep":
          tone(520, 0, 0.18, 0.25, "triangle");
          break;
        case "go":
          tone(1040, 0, 0.55, 0.3, "triangle");
          break;
        case "miss":
          tone(220, 0, 0.3, 0.2, "sawtooth", 130);
          break;
        case "jump":
          hiss(0, 0.35, 0.25, 500, 1800);
          break;
        case "land":
          tone(110, 0, 0.18, 0.35 * power, "sine", 45);
          hiss(0, 0.3, 0.4 * power, 1400, 300);
          break;
        case "perfect":
          [0, 4, 7, 12].forEach((n, i) => tone(784 * 2 ** (n / 12), i * 0.055, 0.28, 0.16, "triangle"));
          break;
        case "crash":
          tone(150, 0, 0.35, 0.5, "square", 38);
          hiss(0, 0.6, 0.6, 900, 160);
          hiss(0.25, 0.35, 0.3, 700, 200);
          break;
        case "puff":
          hiss(0, 0.45, 0.6, 700, 180, 0.6);
          tone(170, 0, 0.14, 0.3, "sine", 60);
          break;
        case "boost":
          hiss(0, 0.8, 0.35, 400, 3800, 1.4);
          tone(190, 0, 0.6, 0.16, "sawtooth", 620);
          break;
        case "fence":
          tone(210, 0, 0.12, 0.3, "square", 90);
          break;
        case "finish":
          [[0, 0], [0, 0.14], [0, 0.28], [5, 0.42], [0, 0.72], [5, 0.9]].forEach(([n, t]) => {
            const f = 523.25 * 2 ** (n! / 12);
            tone(f, t!, t! > 0.8 ? 1.1 : 0.22, 0.2, "sawtooth");
            tone(f * 1.26, t!, t! > 0.8 ? 1.1 : 0.22, 0.12, "sawtooth");
            tone(f * 1.5, t!, t! > 0.8 ? 1.1 : 0.22, 0.12, "triangle");
          });
          hiss(0.5, 2.4, 0.22, 1500, 900, 0.4);
          break;
      }
    },
    destroy() {
      document.removeEventListener("visibilitychange", onVis);
      void ac?.close().catch(() => {});
      ac = null;
    },
  };
}
