/**
 * „Alpine Rush“ – die Pisten: aus einer kurzen Beschreibung + festem Startwert entsteht
 * auf jedem Gerät exakt dieselbe Strecke (rein, kein DOM, kein Math.random).
 *
 * Koordinaten:
 *   d = Strecke talwärts (m), x = quer, y = Höhe. Im 3D-Raum liegt der Punkt bei (x, y, −d).
 *   Die Pistenmitte ist eine Funktion cx(d) – das Gelände kann sich dadurch nie überschlagen,
 *   und die Höhe an jeder Stelle ist eine einfache Formel: height(x, d).
 *   n = Abstand quer zur Fahrtrichtung (x-Abstand geteilt durch k = √(1 + cx'²)).
 * Physik (physics.ts), Landschaft (client-scene.ts) und Mitspieler benutzen dieselbe Formel.
 */
import type { PisteId } from "./rules";

export interface Gate {
  d: number;
  x: number;
  /** halbe Breite zwischen den Stangen (x-Richtung) */
  hw: number;
  color: 0 | 1;
}
export type ObstacleKind = "tree" | "rock" | "snowman" | "mast";
export interface Obstacle {
  kind: ObstacleKind;
  d: number;
  x: number;
  /** Radius für den Zusammenstoß */
  r: number;
  scale: number;
  rot: number;
}
/** Schanze aus Schnee: Rampe von d0 bis zur Kante d1 */
export interface Ramp {
  d0: number;
  d1: number;
  x: number;
  hw: number;
  h: number;
}
/** Bodenwelle über die ganze Breite, Scheitel bei d */
export interface Roller {
  d: number;
  h: number;
}
export interface Patch {
  d: number;
  x: number;
  /** halbe Breite / halbe Länge */
  hw: number;
  hl: number;
}
export interface Fence {
  d0: number;
  d1: number;
  side: -1 | 1;
}

export interface Track {
  id: PisteId;
  length: number;
  /** Tabelle reicht von D_MIN bis length + RUNOUT */
  dMax: number;
  gates: Gate[];
  obstacles: Obstacle[];
  ramps: Ramp[];
  rollers: Roller[];
  ice: Patch[];
  boosts: Patch[];
  fences: Fence[];
  /** Flutlicht-Masten (nur Nacht) */
  masts: { d: number; x: number; side: -1 | 1 }[];
  /** Seite des Sessellifts (0 = keiner) */
  liftSide: -1 | 0 | 1;
  cx(d: number): number;
  /** Steigung der Mittellinie quer (dx/dd) */
  slope(d: number): number;
  /** halbe Pistenbreite */
  half(d: number): number;
  k(d: number): number;
  /** Gelände inkl. Bodenwellen, ohne Schanzen */
  ground(x: number, d: number): number;
  /** Höhe der Schanze an dieser Stelle (0 = keine) */
  rampAt(x: number, d: number): number;
  /** Gelände inkl. Schanzen – darauf fährt man */
  height(x: number, d: number): number;
  /** Pistenkante n-Wert → x */
  toX(n: number, d: number): number;
  fenceAt(d: number, side: -1 | 1): boolean;
}

export const D_MIN = -90;
export const RUNOUT = 260;
/** Weiter als so viel neben der Kante kommt man nicht */
export const OFF_LIMIT = 16;
/** Startaufstellung */
export const START_D = 0;

interface Def {
  seed: number;
  length: number;
  half: number;
  /** Gefälle (m pro m) */
  grade: number;
  gradeVar: number;
  /** größte Querneigung der Mittellinie */
  curve: number;
  /** Länge eines Bogens */
  bend: [number, number];
  gateEvery: number;
  gateHalf: number;
  /** seitlicher Versatz der Tore (Anteil der freien Breite) */
  gateSwing: number;
  ramps: number;
  rampH: [number, number];
  rollers: number;
  rocks: number;
  snowmen: number;
  pisteTrees: number;
  ice: number;
  boosts: number;
  trees: number;
  side: [number, number];
  masts: boolean;
  lift: -1 | 0 | 1;
}

const DEFS: Record<PisteId, Def> = {
  familie: {
    seed: 4711, length: 1500, half: 17, grade: 0.19, gradeVar: 0.04, curve: 0.55, bend: [130, 190],
    gateEvery: 56, gateHalf: 5.6, gateSwing: 0.45, ramps: 3, rampH: [1.2, 1.5], rollers: 7,
    rocks: 3, snowmen: 9, pisteTrees: 0, ice: 0, boosts: 4, trees: 1500, side: [0.1, 0.34], masts: false, lift: 1,
  },
  slalom: {
    seed: 1902, length: 1500, half: 13, grade: 0.23, gradeVar: 0.09, curve: 0.78, bend: [90, 140],
    gateEvery: 40, gateHalf: 4.1, gateSwing: 0.56, ramps: 2, rampH: [1.2, 1.6], rollers: 3,
    rocks: 9, snowmen: 0, pisteTrees: 9, ice: 11, boosts: 3, trees: 2300, side: [0.16, 0.5], masts: false, lift: -1,
  },
  nacht: {
    seed: 7307, length: 1900, half: 12.5, grade: 0.28, gradeVar: 0.11, curve: 0.85, bend: [85, 135],
    gateEvery: 46, gateHalf: 4.2, gateSwing: 0.52, ramps: 4, rampH: [1.4, 1.9], rollers: 5,
    rocks: 24, snowmen: 0, pisteTrees: 9, ice: 8, boosts: 6, trees: 2300, side: [0.14, 0.5], masts: true, lift: 1,
  },
  gletscher: {
    seed: 3300, length: 2300, half: 16, grade: 0.32, gradeVar: 0.07, curve: 0.7, bend: [130, 200],
    gateEvery: 64, gateHalf: 5.2, gateSwing: 0.6, ramps: 8, rampH: [1.7, 2.3], rollers: 6,
    rocks: 26, snowmen: 0, pisteTrees: 0, ice: 16, boosts: 13, trees: 0, side: [0.12, 0.62], masts: false, lift: 0,
  },
};

// ------------------------------------------------------------------ Zufall & Rauschen

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** weiches 2D-Rauschen, −1 … 1 */
export function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const e = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy) * 2 - 1;
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** gleitender Mittelwert (macht aus Stufen weiche Übergänge) */
function blur(a: Float64Array, r: number, times: number): Float64Array {
  let src = a;
  for (let t = 0; t < times; t++) {
    const out = new Float64Array(src.length);
    let sum = 0;
    const at = (i: number) => src[clamp(i, 0, src.length - 1)]!;
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < src.length; i++) {
      out[i] = sum / (2 * r + 1);
      sum += at(i + r + 1) - at(i - r);
    }
    src = out;
  }
  return src;
}

// ------------------------------------------------------------------ Strecke bauen

export function buildTrack(id: PisteId): Track {
  const def = DEFS[id];
  const R = rng(def.seed);
  const between = (a: number, b: number) => a + (b - a) * R();
  const L = def.length;
  const dMax = L + RUNOUT;
  const N = dMax - D_MIN + 1;
  const I = (d: number) => d - D_MIN;

  // ---- Kurven: abwechselnd links/rechts, dann weichgezeichnet
  const mRaw = new Float64Array(N);
  {
    let d = 70;
    let dir = R() < 0.5 ? -1 : 1;
    while (d < L - 70) {
      const len = between(def.bend[0], def.bend[1]) * 0.5;
      const m = dir * def.curve * between(0.6, 1);
      for (let i = Math.floor(d); i < Math.min(d + len, L - 70); i++) mRaw[I(i)] = m;
      d += len + between(5, 25);
      dir = R() < 0.82 ? -dir : dir;
    }
  }
  const M = blur(mRaw, 14, 3);
  const CX = new Float64Array(N);
  for (let i = 1; i < N; i++) CX[i] = CX[i - 1]! + (M[i]! + M[i - 1]!) / 2;
  const cx0 = CX[I(0)]!;
  for (let i = 0; i < N; i++) CX[i] = CX[i]! - cx0;

  // ---- Breite
  const wRaw = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const d = i + D_MIN;
    wRaw[i] = def.half * (1 + 0.16 * noise2(d / 90, 0.5, def.seed + 5));
    if (d < 40) wRaw[i] = Math.max(def.half, 15);
    if (d > L - 40) wRaw[i] = 18;
  }
  const W = blur(wRaw, 14, 2);

  // ---- Gefälle: wechselnd, Auslauf flach und am Ende leicht ansteigend
  const gRaw = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const d = i + D_MIN;
    let g = def.grade + def.gradeVar * 1.5 * noise2(d / 110, 3.5, def.seed + 9);
    if (d < -8) g = 0.02;
    else if (d < 30) g = Math.max(g, 0.24);
    if (d > L + 25) g = 0.05;
    if (d > L + 90) g = -0.1;
    gRaw[i] = g;
  }
  const G = blur(gRaw, 10, 2);
  const Y = new Float64Array(N);
  for (let i = 1; i < N; i++) Y[i] = Y[i - 1]! - (G[i]! + G[i - 1]!) / 2;

  // ---- Steilkurven: außen höher
  const bRaw = new Float64Array(N);
  for (let i = 1; i < N - 1; i++) bRaw[i] = clamp(-((M[i + 1]! - M[i - 1]!) / 2) * 13, -0.24, 0.24);
  const B = blur(bRaw, 8, 2);

  // ---- Seitenhänge
  const sideRow = (off: number) => {
    const a = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const t = noise2((i + D_MIN) / 130, off, def.seed + 21) * 0.5 + 0.5;
      a[i] = lerp(def.side[0], def.side[1], t);
    }
    return a;
  };
  const SL = sideRow(1.5);
  const SR = sideRow(7.5);

  const look = (a: Float64Array, d: number): number => {
    const f = clamp(d - D_MIN, 0, N - 1.001);
    const i = Math.floor(f);
    return a[i]! + (a[i + 1]! - a[i]!) * (f - i);
  };
  const cx = (d: number) => look(CX, d);
  const slope = (d: number) => look(M, d);
  const half = (d: number) => look(W, d);
  const k = (d: number) => Math.sqrt(1 + slope(d) ** 2);
  const toX = (n: number, d: number) => cx(d) + n * k(d);

  const ramps: Ramp[] = [];
  const rollers: Roller[] = [];

  // Bodenwellen in eine Tabelle (Höhe je Meter) – billig beim Nachschlagen
  const ROLL = new Float64Array(N);

  // ---- Tore
  const gates: Gate[] = [];
  const special: { d: number; kind: "ramp" | "roller" }[] = [];
  {
    // Schanzen und Wellen gleichmäßig (mit etwas Zufall) verteilen
    const total = def.ramps + def.rollers;
    const span = L - 330;
    const kinds = Array.from({ length: total }, (_, i) => (i < def.ramps ? "ramp" : "roller") as "ramp" | "roller");
    for (let i = kinds.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      [kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!];
    }
    kinds.forEach((kind, i) => {
      const want = Math.round(170 + (span * (i + 0.2 + 0.6 * R())) / total);
      // in der Nähe die geradeste Stelle suchen – wer abhebt, soll nicht im Wald landen
      let best = want;
      let bestTurn = Infinity;
      for (let o = -28; o <= 28; o += 4) {
        const turn = Math.abs(M[I(want + o + 50)]! - M[I(want + o)]!) + Math.abs(o) * 0.002;
        if (turn < bestTurn) {
          bestTurn = turn;
          best = want + o;
        }
      }
      special.push({ kind, d: best });
    });
  }
  let swing = R() < 0.5 ? -1 : 1;
  for (let d = 90; d < L - 40; ) {
    // Nach Schanze und Welle fliegt man – dort kein Tor
    const blocked = special.some((s) => d > s.d - 14 && d < s.d + (s.kind === "ramp" ? 52 : 34));
    if (blocked) {
      d += 6;
      continue;
    }
    const kk = k(d);
    const free = half(d) - def.gateHalf - 1.6;
    const n = swing * free * def.gateSwing * between(0.75, 1);
    gates.push({ d, x: toX(n, d), hw: def.gateHalf * Math.min(kk, 1.15), color: gates.length % 2 ? 1 : 0 });
    swing = -swing;
    d += def.gateEvery;
  }

  /** Ideallinie: weich von Tor zu Tor */
  const line = (d: number): number => {
    let a = { d: 0, x: 0 };
    let b: { d: number; x: number } = { d: L, x: cx(L) };
    for (const g of gates) {
      if (g.d <= d) a = g;
      else {
        b = g;
        break;
      }
    }
    const t = smooth((d - a.d) / Math.max(1, b.d - a.d));
    // Kurvenverlauf + Versatz mischen, damit die Linie der Piste folgt
    return cx(d) + lerp(a.x - cx(a.d), b.x - cx(b.d), t);
  };

  for (const s of special) {
    if (s.kind === "ramp") {
      const h = between(def.rampH[0], def.rampH[1]);
      const hw = def.half > 14 ? 4.6 : 3.7;
      const lim = half(s.d) - hw - 0.8;
      const x = cx(s.d) + clamp((line(s.d) - cx(s.d)) / k(s.d), -lim, lim) * k(s.d);
      ramps.push({ d0: s.d - 6.5 - h * 1.6, d1: s.d, x, hw, h });
    } else {
      const h = between(0.9, 1.35);
      rollers.push({ d: s.d, h });
      for (let i = -16; i <= 12; i++) {
        const t = i < 0 ? 1 + i / 16 : 1 - i / 12;
        const at = I(s.d + i);
        ROLL[at] = Math.max(ROLL[at]!, h * smooth(t));
      }
    }
  }
  ramps.sort((a, b) => a.d1 - b.d1);
  rollers.sort((a, b) => a.d - b.d);

  // ---- Höhe
  const seed = def.seed;
  const ground = (x: number, d: number): number => {
    const f = clamp(d - D_MIN, 0, N - 1.001);
    const i = Math.floor(f);
    const t = f - i;
    const m = M[i]! + (M[i + 1]! - M[i]!) * t;
    const kk = Math.sqrt(1 + m * m);
    const n = (x - (CX[i]! + (CX[i + 1]! - CX[i]!) * t)) / kk;
    const w = W[i]! + (W[i + 1]! - W[i]!) * t;
    const a = Math.abs(n);
    let y = Y[i]! + (Y[i + 1]! - Y[i]!) * t;
    y += (B[i]! + (B[i + 1]! - B[i]!) * t) * clamp(n, -w - 2, w + 2);
    const e = a - w;
    // sanfte Unebenheiten auf der Piste
    if (e < 4) y += 0.14 * noise2(n / 9, d / 15, seed + 1);
    if (e < 6) y += (ROLL[i]! + (ROLL[i + 1]! - ROLL[i]!) * t) * (1 - smooth(e / 6));
    if (e > 0) {
      // Schneewall, dann Seitenhang, weit draußen Bergflanken
      y += e < 3.2 ? 1.35 * smooth(e / 3.2) : 1.35 - 0.45 * smooth((e - 3.2) / 4);
      if (e > 3) {
        const s = n < 0 ? SL : SR;
        const o = e - 3;
        y += (s[i]! + (s[i + 1]! - s[i]!) * t) * (o - 6 * (1 - Math.exp(-o / 6)));
        const amp = Math.min(1, o / 26);
        y += amp * (3.2 * noise2(x / 27, d / 27, seed + 2) + 1.1 * noise2(x / 9, d / 9, seed + 3));
        if (o > 55) {
          const q = (o - 55) / 100;
          y += q * q * (17 + 15 * noise2(x / 60, d / 75, seed + 4)) + Math.min(1, q) * 9 * noise2(x / 22, d / 22, seed + 6);
        }
      }
    }
    return y;
  };
  const rampAt = (x: number, d: number): number => {
    for (const r of ramps) {
      if (d > r.d0 && d <= r.d1 && Math.abs(x - r.x) <= r.hw) return r.h * ((d - r.d0) / (r.d1 - r.d0)) ** 1.55;
    }
    return 0;
  };
  const height = (x: number, d: number): number => ground(x, d) + rampAt(x, d);

  // ---- Hindernisse
  const obstacles: Obstacle[] = [];
  const nearGate = (d: number, dist: number) => gates.some((g) => Math.abs(g.d - d) < dist);
  const nearSpecial = (d: number, before: number, after: number) => special.some((s) => d > s.d - before && d < s.d + after);
  const onPiste = (count: number, kind: ObstacleKind, r: number, gap: number) => {
    let left = count;
    for (let tries = 0; tries < count * 60 && left > 0; tries++) {
      const d = between(130, L - 60);
      if (nearGate(d, kind === "tree" ? 9 : 7) || nearSpecial(d, 22, 46)) continue;
      const w = half(d) - 1.4;
      const n = between(-w, w);
      const x = toX(n, d);
      if (Math.abs(x - line(d)) < gap) continue;
      if (obstacles.some((o) => Math.abs(o.d - d) < 16 && Math.abs(o.x - x) < 9)) continue;
      const scale = kind === "tree" ? between(0.55, 0.85) : between(0.8, 1.25);
      obstacles.push({ kind, d, x, r: r * scale, scale, rot: R() * 6.28 });
      left--;
    }
  };
  onPiste(def.rocks, "rock", 1.15, 4.2);
  onPiste(def.snowmen, "snowman", 0.75, 2.6);
  onPiste(def.pisteTrees, "tree", 0.7, 4.4);

  // Flutlicht
  const masts: Track["masts"] = [];
  if (def.masts) {
    let side: -1 | 1 = 1;
    for (let d = 8; d < L + 60; d += 42) {
      const x = toX(side * (half(d) + 2.6), d);
      masts.push({ d, x, side });
      obstacles.push({ kind: "mast", d, x, r: 0.45, scale: 1, rot: 0 });
      side = -side as -1 | 1;
    }
  }

  // Wald
  const lift = def.lift;
  for (let i = 0; i < def.trees; i++) {
    const d = between(-70, dMax - 6);
    const s = R() < 0.5 ? -1 : 1;
    const w = half(d);
    const off = 4.6 + 105 * R() ** 1.9;
    const n = s * (w + off);
    // Lichtungen
    if (noise2(d / 38, n / 34, seed + 30) < -0.28 && off > 7) continue;
    if (lift && s === lift && Math.abs(off - 15) < 4.5) continue;
    if (d < 14 && d > -30 && off < 14) continue;
    if (d > L - 16 && d < L + 90 && off < 20) continue;
    if (masts.some((m) => Math.abs(m.d - d) < 3.5 && s === m.side && off < 7)) continue;
    const scale = between(0.85, 1.85) * (off > 40 ? 1.15 : 1);
    obstacles.push({ kind: "tree", d, x: toX(n, d), r: 0.6 * scale, scale, rot: R() * 6.28 });
  }
  // Felsen neben der Piste
  for (let i = 0, c = def.trees ? 110 : 330; i < c; i++) {
    const d = between(-60, dMax - 10);
    const s = R() < 0.5 ? -1 : 1;
    const off = 6 + 80 * R() ** 1.6;
    if (lift && s === lift && Math.abs(off - 15) < 6) continue;
    if (d > L - 16 && d < L + 90 && off < 24) continue;
    const scale = between(0.9, def.trees ? 2.4 : 3.6) * (off > 18 ? 1.5 : 1);
    obstacles.push({ kind: "rock", d, x: toX(s * (half(d) + off), d), r: scale, scale, rot: R() * 6.28 });
  }
  obstacles.sort((a, b) => a.d - b.d);

  // ---- Eisplatten & Boost-Streifen
  const ice: Patch[] = [];
  for (let t = 0; t < def.ice * 20 && ice.length < def.ice; t++) {
    const d = between(120, L - 80);
    const hl = between(6, 11);
    if (nearSpecial(d, 20, 12) || ice.some((p) => Math.abs(p.d - d) < 34)) continue;
    const hw = between(3.5, 6);
    const w = Math.max(0, half(d) - hw);
    ice.push({ d, x: clamp(line(d) + between(-4, 4), toX(-w, d), toX(w, d)), hw, hl });
  }
  const boosts: Patch[] = [];
  for (let t = 0; t < def.boosts * 30 && boosts.length < def.boosts; t++) {
    const d = between(110, L - 60);
    if (nearSpecial(d, 14, 26) || boosts.some((p) => Math.abs(p.d - d) < 70)) continue;
    if (obstacles.some((o) => o.d > d - 8 && o.d < d + 30 && Math.abs(o.x - line(d)) < 4)) continue;
    boosts.push({ d, x: line(d), hw: 1.7, hl: 4 });
  }
  // Vor jeder großen Schanze auf dem Gletscher etwas Anlauf-Schub
  if (id === "gletscher") for (const r of ramps) if (R() < 0.6) boosts.push({ d: r.d0 - 16, x: r.x, hw: 1.9, hl: 4 });

  // ---- Zäune an der Außenseite kräftiger Kurven
  const fences: Fence[] = [];
  {
    let cur: Fence | null = null;
    for (let d = 40; d < L - 30; d += 4) {
      const c = (look(M, d + 4) - look(M, d - 4)) / 8;
      const side = (c > 0 ? -1 : 1) as -1 | 1;
      if (Math.abs(c) > 0.0068) {
        if (cur && cur.side === side) cur.d1 = d + 4;
        else {
          if (cur) fences.push(cur);
          cur = { d0: d - 4, d1: d + 4, side };
        }
      } else if (cur) {
        fences.push(cur);
        cur = null;
      }
    }
    if (cur) fences.push(cur);
  }
  const longFences = fences.filter((f) => f.d1 - f.d0 >= 16);

  return {
    id, length: L, dMax, gates, obstacles, ramps, rollers, ice, boosts, fences: longFences, masts, liftSide: lift,
    cx, slope, half, k, ground, rampAt, height, toX,
    fenceAt: (d, side) => longFences.some((f) => f.side === side && d >= f.d0 && d <= f.d1),
  };
}
