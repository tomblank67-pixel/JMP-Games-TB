/**
 * „Fuchs im Anflug“ – alle 3D-Modelle, komplett aus Code gebaut (eigene Entwürfe).
 * Farben sind Bildinhalt der Szene (Holz, Gras, Fell …) → feste Werte statt UI-Variablen.
 *
 * Maße: Flugbahn-Radius 4 (ORBIT). Stationen in eigenen Koordinaten: x = entlang der Bahn, z = nach außen.
 */
import { Build, RX, RY, RZ, S, T, chain, mix, mul, rgb, type M4, type V3 } from "./client-gl";

/** Farbe je Platz: Koralle, Himmelblau, Sonnengelb, Lavendel */
export const SEAT_HEX = ["#ff6a55", "#3fa9f5", "#ffc52e", "#a67bff"];

const WOOD = "#b9824a", WOOD_D = "#8a5a30", WOOD_L = "#dcae72", CREAM = "#fff1d6", BRASS = "#e2a63a", IRON = "#5d6474";
const FOX = "#f07b22", FOX_D = "#c4541a", DARK = "#3a2a26";

/** fester Zufall für die Deko (jedes Mal dieselbe Insel) */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Balken von a nach b (rechteckig) */
function beam(b: Build, a: V3, c: V3, w: number, h = w): void {
  const d: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const l = Math.hypot(...d);
  const yaw = Math.atan2(-d[2], d[0]);
  const pitch = Math.asin(d[1] / l);
  b.at(chain(T((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2), RY(yaw), RZ(pitch)), (q) => q.box(l, h, w, 0.02));
}

export const HEN_X = [-0.78, 0, 0.78];
export const HEN_Z = 5.3;
export const HEN_Y = 0.3;
/** Drehpunkt der Wippe */
export const PIVOT: V3 = [0, 0.36, 4.62];
export const EGG_POS: V3[] = [[-1.55, 0.21, 4.9], [-1.67, 0.21, 5.1], [-1.43, 0.21, 5.1]];
export const LAMP: V3 = [-1.55, 1.42, 6.1];
export const HUB_Y = 2.5;
export const BLOCKED = (x: number, z: number): boolean => {
  const r = Math.hypot(x, z);
  if (r < 1.5 || (r > 3.25 && r < 4.75) || r > 7.5) return true;
  // Stationen auf den vier Achsen
  const ax = Math.min(Math.abs(x), Math.abs(z)), az = Math.max(Math.abs(x), Math.abs(z));
  return az > 4.3 && ax < 2.5;
};

export function island(): Build {
  const b = new Build();
  const R = rng(7);
  const ph = [0, 1, 2, 3, 4, 5].map(() => R() * 6.28);
  const wob = (a: number, k: number) => 1 + 0.03 * Math.sin(a * 3 + ph[0]) + 0.022 * Math.sin(a * 5 + ph[1] + k * 0.4) + 0.012 * Math.sin(a * 11 + ph[2] + k);
  // Fels mit Erdschichten
  const rock: [number, number][] = [[0.001, -7], [0.55, -6.1], [1.3, -5.2], [1.75, -4.5], [2.9, -3.7], [3.4, -3.1], [4.9, -2.3], [5.5, -1.75], [6.7, -1.15], [7.15, -0.75], [7.6, -0.3]];
  const layer = ["#6b5563", "#77606a", "#6d5760", "#8a6c66", "#7d6160", "#9a7565", "#8a6657", "#a97f62", "#99704f", "#b88a5e", "#a67748"].map(rgb);
  b.color(CREAM, { tex: 3, gloss: 0.02 }).lathe(rock, 44, true, (k) => layer[k], (k, a) => wob(a, k) * (1 + 0.09 * Math.sin(a * 9 + k * 2.1) * Math.sin(a * 4 - k)));
  // Grasnarbe mit überhängendem Rand
  const g0 = rgb("#3f8a35"), g1 = rgb("#5e9f49"), g2 = rgb("#78b153"), dirt = rgb("#d6a566"), dirtD = rgb("#b98549");
  const top: [number, number][] = [[7.35, -0.62], [7.9, -0.5], [8.12, -0.25], [8.02, -0.06], [7.7, 0]];
  for (let r = 7.4; r > 0.2; r -= 0.2) top.push([r, 0]);
  top.push([0.001, 0]);
  b.color("#7cc653", { tex: 1, gloss: 0.02 }).lathe(
    top,
    110,
    false,
    (k, a) => {
      const r = top[k][0];
      if (k < 2) return g0;
      if (k < 4) return mix(g0, g1, 0.6);
      const e = 0.07 * Math.sin(a * 13 + 1) + 0.06 * Math.sin(a * 7);
      const d = Math.abs(r - 4 + e);
      const c = mix(g2, g1, Math.min(1, r / 6.5));
      if (d < 0.34) return mix(dirt, dirtD, 0.5 + 0.5 * Math.sin(a * 31 + r * 9));
      return d < 0.52 ? mix(dirtD, c, 0.55) : c;
    },
    (k, a) => (k < 5 ? wob(a, 10) * (k < 2 ? 1 + 0.03 * Math.sin(a * 37) : 1) : top[k][0] > 6.5 ? 1 + (wob(a, 10) - 1) * (top[k][0] - 6.5) : 1),
  );
  // Wurzeln, die unten heraushängen
  b.color("#7a5236", { tex: 2 });
  for (let i = 0; i < 16; i++) {
    const a = R() * 6.28, r = 6.4 + R() * 0.8, l = 0.6 + R() * 1.1;
    b.at(chain(RY(a), T(0, -0.7 - l, r - 0.25), RX(0.25 - R() * 0.2)), (q) => q.cyl(0.015, 0.07, l, 6));
  }
  // Gras
  const c0 = rgb("#4a9438"), c1 = rgb("#9bd45c"), c2 = rgb("#78c04a");
  for (let i = 0; i < 2300; i++) {
    const a = R() * 6.28, r = Math.sqrt(R()) * 7.6;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (BLOCKED(x, z) && !(r > 7.2 && r < 7.6)) continue;
    const s = 0.75 + R() * 0.8;
    for (let k = 0; k < 4; k++) {
      const y = R() * 6.28, l = (0.1 + R() * 0.1) * s;
      const dx = Math.cos(y), dz = Math.sin(y);
      b.blade([x + dx * 0.04, 0, z + dz * 0.04], [x + dx * 0.11, l * 1.5, z + dz * 0.11], [dz * 0.022, 0, -dx * 0.022], c0, R() < 0.5 ? c1 : c2, 0.7);
    }
  }
  // Blumen
  const petals = ["#ffffff", "#ffd34d", "#ff8fb4", "#c79bff", "#ff7c5c", "#8fd0ff"];
  for (let i = 0; i < 120; i++) {
    const a = R() * 6.28, r = 1.6 + R() * 5.8, x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (BLOCKED(x, z)) continue;
    const hh = 0.13 + R() * 0.12, sz = 0.045 + R() * 0.025, col = petals[Math.floor(R() * petals.length)];
    b.at(chain(T(x, hh, z), RX(0.35 - R() * 0.7), RZ(0.35 - R() * 0.7)), (q) => {
      q.color("#4c9a37", { sway: 0.3 }).at(T(0, -hh, 0), (w) => w.cyl(0.01, 0.008, hh, 5));
      q.color(col, { sway: 0.5, gloss: 0.1, glow: 0.12 });
      for (let k = 0; k < 5; k++) q.at(chain(RY((k / 5) * 6.283), T(0, 0, sz)), (w) => w.ball(sz * 0.6, sz * 0.22, sz * 0.8, 6));
      q.color(col === "#ffd34d" ? "#ff9c3a" : "#ffcf3f", { sway: 0.5 }).at(T(0, 0.012, 0), (w) => w.ball(sz * 0.42, sz * 0.36, sz * 0.42, 6));
    });
  }
  // Kiesel auf dem Trampelpfad
  for (let i = 0; i < 70; i++) {
    const a = R() * 6.28, r = R() < 0.75 ? 3.55 + (R() < 0.5 ? 0 : 0.85) + R() * 0.12 : 1.6 + R() * 1.5;
    b.color(R() < 0.5 ? "#cfc6bb" : "#aaa3a6", { tex: 3 }).at(chain(T(Math.sin(a) * r, 0.01, Math.cos(a) * r), RY(R() * 6)), (q) => q.ball(0.05 + R() * 0.05, 0.035, 0.05, 7));
  }
  // Zaun am Inselrand
  const N = 44;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.2832, a2 = ((i + 1) / N) * 6.2832;
    const p = (q: number): V3 => [Math.sin(q) * 7.5 * wob(q, 10), 0, Math.cos(q) * 7.5 * wob(q, 10)];
    const A = p(a), B = p(a2);
    if (i % 11 === 5) continue; // Lücken mit Charme
    b.color(CREAM, { tex: 2 }).at(chain(T(...A), RY(a), RZ(R() * 0.12 - 0.06)), (q) => q.box(0.11, 0.96, 0.09, 0.03).at(T(0, 0.48, 0), (w) => w.ball(0.07, 0.05, 0.06, 8)));
    if ((i + 1) % 11 !== 5) for (const y of [0.2, 0.36]) beam(b, [A[0], y, A[2]], [B[0], y + R() * 0.03 - 0.015, B[2]], 0.035, 0.06);
  }
  // Ecken zwischen den Höfen: Baum, Heu, Teich, Sonnenblumen
  corner(b, 0.5, (q) => tree(q, R, 1));
  corner(b, 1.5, (q) => {
    hay(q, T(-0.55, 0, 0.1), 0.3);
    hay(q, T(0.35, 0, -0.1), -0.4);
    hay(q, T(-0.12, 0.62, 0), 0.1);
  });
  corner(b, 2.5, (q) => tree(q, R, 0.86));
  corner(b, 3.5, (q) => pond(q));
  return b;
}

function corner(b: Build, k: number, fn: (b: Build) => void): void {
  b.at(chain(RY((k * Math.PI) / 2), T(0, 0, 6.05)), fn);
}

function tree(b: Build, R: () => number, s: number): void {
  b.at(S(s), (q) => {
    q.color("#8b5e3c", { tex: 2 }).lathe([[0.24, 0], [0.15, 0.18], [0.12, 0.7], [0.15, 1]], 10);
    const g = ["#5fae46", "#79c255", "#94d566"];
    [[0, 1.35, 0, 0.62], [0.42, 1.12, 0.15, 0.4], [-0.4, 1.15, -0.1, 0.42], [0.05, 1.12, 0.42, 0.4], [-0.05, 1.7, 0.02, 0.42], [0.1, 1.2, -0.4, 0.38]].forEach(([x, y, z, r], i) =>
      q.color(g[i % 3], { tex: 1, sway: 0.35, gloss: 0.05 }).at(T(x, y, z), (w) => w.ball(r, r * 0.92, r, 14)),
    );
    for (let i = 0; i < 9; i++) {
      const a = R() * 6.28, e = R() * 1.1 - 0.2;
      q.color("#ff5a4e", { gloss: 0.7, sway: 0.35 }).at(T(Math.sin(a) * Math.cos(e) * 0.62, 1.32 + Math.sin(e) * 0.6, Math.cos(a) * Math.cos(e) * 0.62), (w) => w.ball(0.075, 0.07, 0.075, 8));
    }
  });
}

function hay(b: Build, m: M4, yaw: number): void {
  b.at(chain(m, RY(yaw), T(0, 0.33, 0), RX(Math.PI / 2), T(0, -0.32, 0)), (q) => {
    q.color("#f0c552", { tex: 2 }).lathe([[0.001, 0], [0.31, 0], [0.34, 0.04], [0.34, 0.6], [0.31, 0.64], [0.001, 0.64]], 20, true);
    q.color("#c9973a");
    for (const y of [0.17, 0.47]) q.at(T(0, y, 0), (w) => w.torus(0.342, 0.013, 20, 5));
    for (const y of [-0.004, 0.644]) for (const r of [0.1, 0.19, 0.27]) q.at(T(0, y, 0), (w) => w.torus(r, 0.008, 18, 4));
  });
}

function pond(b: Build): void {
  b.color("#5cc4e8", { gloss: 1, glow: 0.12 }).at(T(0, 0.03, 0), (q) => q.at(S(0.95, 0.03, 0.62), (w) => w.ball(1, 1, 1, 26)));
  const R = rng(3);
  for (let i = 0; i < 17; i++) {
    const a = (i / 17) * 6.283;
    b.color(["#c9c3bd", "#b0a9ac", "#ddd6cc"][i % 3], { tex: 3 }).at(chain(T(Math.sin(a) * 0.98, 0.03, Math.cos(a) * 0.66), RY(R() * 6)), (q) => q.ball(0.13 + R() * 0.05, 0.09 + R() * 0.03, 0.12, 9));
  }
  b.color("#4fae4a", { gloss: 0.3 });
  for (const [x, z] of [[-0.4, 0.15], [0.15, -0.25], [0.5, 0.2]]) b.at(T(x, 0.065, z), (q) => q.cyl(0.13, 0.13, 0.012, 14, 0.004));
  b.color("#ff9cc2", { glow: 0.2 }).at(T(0.15, 0.1, -0.25), (q) => q.ball(0.055, 0.045, 0.055, 8));
  // Schilf
  for (let i = 0; i < 5; i++)
    b.at(T(-0.85 + i * 0.09, 0, -0.42 + (i % 2) * 0.1), (q) => {
      q.color("#5da544", { sway: 0.4 }).cyl(0.014, 0.01, 0.5 + (i % 3) * 0.1, 5);
      q.color("#7a4b2c", { sway: 0.4 }).at(T(0, 0.45 + (i % 3) * 0.1, 0), (w) => w.ball(0.03, 0.09, 0.03, 7));
    });
}

/** Windmühle: fester Turm (der drehende Kopf ist `head`) */
export function tower(): Build {
  const b = new Build();
  b.color("#b9b2ae", { tex: 3 }).lathe([[1.2, 0], [1.22, 0.1], [1.08, 0.32], [1.02, 0.36]], 26);
  const R = rng(11);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * 6.283;
    b.color(["#cfc8c0", "#a8a1a3", "#bdb5ae"][i % 3], { tex: 3 }).at(chain(RY(a), T(0, 0.12 + (i % 2) * 0.1, 1.12 - (i % 2) * 0.03)), (q) => q.ball(0.18, 0.1 + R() * 0.03, 0.1, 9));
  }
  b.color("#fff3dc", { tex: 3, gloss: 0.05 }).lathe([[1, 0.34], [0.93, 0.9], [0.83, 1.5], [0.74, 2.02]], 28);
  // Fachwerk
  b.color(WOOD_D, { tex: 2 });
  for (let i = 0; i < 8; i++) b.at(RY((i / 8) * 6.283 + 0.39), (q) => beam(q, [0, 0.34, 1.0], [0, 2.02, 0.745], 0.09, 0.05));
  for (const [y, r] of [[0.4, 1.01], [1.2, 0.895], [2.0, 0.76]]) b.at(T(0, y, 0), (q) => q.torus(r, 0.045, 28, 6));
  // Türen und Fenster in alle vier Richtungen
  for (let k = 0; k < 4; k++)
    b.at(RY((k * Math.PI) / 2), (q) => {
      q.at(chain(T(0, 0.72, 0.965), RX(-0.12)), (w) => {
        w.color(WOOD_D, { tex: 2 }).box(0.44, 0.68, 0.08, 0.03);
        w.color("#3f8f8a", { tex: 2 }).at(T(0, -0.01, 0.03), (e) => e.box(0.34, 0.58, 0.06, 0.02));
        w.color(BRASS, { gloss: 0.9 }).at(T(0.11, 0, 0.08), (e) => e.ball(0.028));
      });
      q.at(chain(T(0, 1.58, 0.84), RX(-0.15)), (w) => {
        w.color(WOOD_D, { tex: 2 }).box(0.34, 0.34, 0.06, 0.03);
        w.color("#ffd778", { glow: 1, gloss: 0.8 }).at(T(0, 0, 0.02), (e) => e.box(0.25, 0.25, 0.05, 0.02));
        w.color(WOOD_D).box(0.03, 0.27, 0.12, 0.005).box(0.27, 0.03, 0.12, 0.005);
        w.color("#ff7c5c", { glow: 0.1 });
        for (let i = -2; i <= 2; i++) w.at(T(i * 0.07, -0.2, 0.09), (e) => e.ball(0.04, 0.035, 0.04, 7));
        w.color(WOOD, { tex: 2 }).at(T(0, -0.25, 0.08), (e) => e.box(0.36, 0.07, 0.1, 0.015));
      });
    });
  // Zahnkranz, in dem sich der Kopf dreht
  b.color(IRON, { gloss: 0.7 }).at(T(0, 2.02, 0), (q) => q.cyl(0.8, 0.8, 0.09, 30));
  return b;
}

/** Zahnrad in der xz-Ebene */
export function gear(r: number, teeth: number, h: number, color: string): Build {
  const b = new Build();
  b.color(color, { gloss: 0.85 }).at(T(0, 0, 0), (q) => q.cyl(r, r, h, 30, 0.015));
  for (let i = 0; i < teeth; i++) b.at(chain(RY((i / teeth) * 6.283), T(0, h / 2, r)), (q) => q.box(((r * 6.283) / teeth) * 0.52, h * 0.9, 0.13, 0.02));
  b.color("#8d6420", { gloss: 0.6 });
  for (let i = 0; i < 5; i++) b.at(chain(RY((i / 5) * 6.283), T(0, h, r * 0.62)), (q) => q.ball(r * 0.13, 0.012, r * 0.13, 10));
  return b;
}

/** Drehkopf: Haube. +z zeigt zum Flieger, die Mühlenflügel sitzen gegenüber. */
export function head(): Build {
  const b = new Build();
  b.color("#fff3dc", { tex: 3 }).at(T(0, 2.2, 0), (q) => q.cyl(0.66, 0.62, 0.42, 24, 0.03));
  // Schindeldach
  const roof: [number, number][] = [];
  for (let k = 0; k < 7; k++) {
    const r = 0.86 * Math.pow(1 - k / 7, 0.8);
    roof.push([r + 0.05, 2.6 + k * 0.135], [Math.max(0.02, r - 0.05), 2.6 + (k + 1) * 0.135 - 0.01]);
  }
  const rc = ["#d2583f", "#e0684a", "#c24a37"].map(rgb);
  b.color("#d2583f", { tex: 2, gloss: 0.1 }).lathe([[0.001, 2.58], [0.88, 2.58], ...roof, [0.001, 3.56]], 26, true, (k, a) => rc[(Math.floor((a / 6.283) * 26) + k) % 3]);
  b.color(BRASS, { gloss: 0.95 }).at(T(0, 3.6, 0), (q) => q.ball(0.09).at(T(0, 0.08, 0), (w) => w.cyl(0.02, 0.012, 0.26, 6)));
  // Wetterhahn … ist eine Möhre
  b.color("#ff8a2b").at(chain(T(0, 3.9, -0.04), RX(Math.PI / 2)), (q) => q.cyl(0.075, 0.005, 0.36, 10));
  b.color("#5fae46").at(T(0, 3.9, -0.1), (q) => q.ball(0.04, 0.05, 0.1, 8));
  // Auslass für den Ausleger und Achse der Flügel
  b.color(WOOD_D, { tex: 2 }).at(T(0, 2.42, 0.6), (q) => q.box(0.4, 0.34, 0.2, 0.04));
  b.color(BRASS, { gloss: 0.9 }).at(chain(T(0, HUB_Y, 0.66), RX(Math.PI / 2)), (q) => q.cyl(0.13, 0.13, 0.14, 16));
  b.color(IRON, { gloss: 0.7 }).at(chain(T(0, 2.75, -0.5), RX(-Math.PI / 2)), (q) => q.cyl(0.09, 0.07, 0.5, 12));
  return b;
}

/** Vier Mühlenflügel, drehen sich um z */
export function sails(): Build {
  const b = new Build();
  b.color(BRASS, { gloss: 0.9 }).ball(0.13, 0.13, 0.1);
  for (let k = 0; k < 4; k++)
    b.at(RZ((k * Math.PI) / 2), (q) => {
      q.color(WOOD_D, { tex: 2 }).at(T(0, 0.72, 0), (w) => w.box(0.07, 1.4, 0.05, 0.015));
      q.color(k % 2 ? "#ffe2b0" : "#f7836b", { tex: 3 }).at(chain(T(0.17, 0.85, 0), RY(0.25)), (w) => w.box(0.3, 1.02, 0.018, 0.006));
      q.color(WOOD, { tex: 2 });
      for (let i = 0; i < 5; i++) q.at(chain(T(0.16, 0.4 + i * 0.225, 0.01), RY(0.25)), (w) => w.box(0.34, 0.028, 0.04, 0.006));
    });
  return b;
}

/** Stab Länge 1 entlang y mit Ringen – der Ausleger */
export function boom(): Build {
  const b = new Build();
  b.color(WOOD, { tex: 2 }).cyl(1, 0.72, 1, 12, 0.001);
  b.color(BRASS, { gloss: 0.9 });
  for (const y of [0.02, 0.3, 0.6, 0.94]) b.at(T(0, y, 0), (q) => q.cyl(1.22 - y * 0.25, 1.22 - y * 0.25, 0.022, 14, 0.001));
  return b;
}
export function rope(): Build {
  return new Build().color("#7b6552").cyl(1, 1, 1, 6, 0.001);
}

/** Der Fass-Flieger samt Fuchs (Nase = +x) */
export function plane(): Build {
  const b = new Build();
  const berry = "#c23a6b", mint = "#fff0cf";
  // Fass
  b.at(RZ(-Math.PI / 2), (q) => {
    const staves = ["#c98d4f", "#b67a40", "#d69c5e", "#bd8347"].map(rgb);
    const prof: [number, number][] = [[0.001, -0.78], [0.13, -0.78], [0.2, -0.7], [0.31, -0.35], [0.37, 0], [0.37, 0.25], [0.32, 0.52], [0.26, 0.6]];
    q.color(WOOD, { tex: 2, gloss: 0.25 }).lathe(prof, 24, false, (_k, a) => staves[Math.floor((a / 6.284) * 24) % 4]);
    q.color(BRASS, { gloss: 0.95 });
    for (const [y, r] of [[-0.4, 0.302], [-0.02, 0.372], [0.33, 0.366], [0.57, 0.295]]) q.at(T(0, y, 0), (w) => w.torus(r, 0.022, 24, 6));
    q.color(IRON, { gloss: 0.8 }).at(T(0, 0.58, 0), (w) => w.cyl(0.26, 0.2, 0.09, 20));
    // Sternmotor
    for (let i = 0; i < 6; i++) q.color("#7d8494", { gloss: 0.8 }).at(chain(RY((i / 6) * 6.283), T(0, 0.55, 0.24)), (w) => w.ball(0.06, 0.055, 0.075, 8));
  });
  // Doppelte Flügel aus Flickenstoff
  for (const [y, l, x] of [[-0.12, 2.0, 0.12], [0.62, 2.3, 0.3]] as const) {
    b.at(T(x, y, 0), (q) => {
      q.color(berry, { tex: 3, gloss: 0.2 }).at(S(0.29, 0.055, l / 2), (w) => w.ball(1, 1, 1, 22));
      q.color(berry, { tex: 3, gloss: 0.2 }).box(0.52, 0.07, l * 0.78, 0.035);
      q.color(mint, { tex: 3, gloss: 0.2 });
      for (const z of [-0.62, 0.62]) q.at(T(0, 0, z * (l / 2.1)), (w) => w.box(0.545, 0.082, 0.2, 0.03));
    });
  }
  // Flicken obendrauf
  b.color("#ffc845", { tex: 3 }).at(chain(T(0.22, 0.663, 0.36), RY(0.3)), (q) => q.box(0.2, 0.02, 0.18, 0.005));
  b.color("#4fb8b0", { tex: 3 }).at(chain(T(0.38, 0.663, -0.3), RY(-0.2)), (q) => q.box(0.17, 0.02, 0.2, 0.005));
  // Streben
  b.color(WOOD_L, { tex: 2 });
  for (const z of [-0.72, 0.72]) for (const x of [0, 0.22]) beam(b, [x, -0.1, z], [x + 0.17, 0.6, z * 1.06], 0.035);
  for (const z of [-0.2, 0.2]) beam(b, [0.3, 0.28, z], [0.38, 0.6, z * 1.2], 0.03);
  // Leitwerk
  b.color(berry, { tex: 3, gloss: 0.2 }).at(T(-0.7, 0.06, 0), (q) => q.box(0.3, 0.05, 0.82, 0.025));
  b.color(berry, { tex: 3, gloss: 0.2 }).at(T(-0.72, 0.1, 0), (q) => q.prism([[-0.16, -0.05], [0.18, -0.05], [0.02, 0.33], [-0.14, 0.36], [-0.2, 0.2]], 0.05));
  b.color(mint, { tex: 3 }).at(T(-0.74, 0.2, 0), (q) => q.box(0.26, 0.07, 0.056, 0.01));
  // Fahrwerk
  b.color(IRON, { gloss: 0.6 });
  for (const z of [-0.26, 0.26]) {
    beam(b, [0.2, -0.25, z * 0.7], [0.26, -0.45, z], 0.035);
    b.color(DARK).at(chain(T(0.26, -0.47, z), RX(Math.PI / 2)), (q) => q.torus(0.085, 0.045, 16, 8));
    b.color(BRASS, { gloss: 0.9 }).at(T(0.26, -0.47, z), (q) => q.ball(0.06, 0.06, 0.035, 8));
  }
  // Cockpit-Rand
  b.color(DARK).at(T(-0.16, 0.33, 0), (q) => q.at(S(1, 0.6, 0.85), (w) => w.torus(0.22, 0.05, 20, 8)));
  // ---- Fuchs ----
  b.color("#4a7f8c", { tex: 3 }).at(T(-0.16, 0.36, 0), (q) => q.ball(0.18, 0.2, 0.19, 14)); // Jacke
  b.at(T(-0.14, 0.74, 0), (q) => {
    q.color(FOX, { gloss: 0.12 }).ball(0.27, 0.245, 0.29, 20);
    q.color(CREAM, { gloss: 0.1 });
    for (const z of [-0.13, 0.13]) q.at(T(0.11, -0.075, z), (w) => w.ball(0.15, 0.12, 0.13, 12));
    // Schnauze
    q.color(FOX).at(chain(T(0.2, -0.02, 0), RZ(-Math.PI / 2 - 0.12)), (w) => w.lathe([[0.15, 0], [0.12, 0.1], [0.07, 0.21], [0.035, 0.27], [0.001, 0.29]], 14));
    q.color(CREAM).at(chain(T(0.19, -0.07, 0), RZ(-Math.PI / 2 - 0.08)), (w) => w.lathe([[0.14, 0], [0.11, 0.1], [0.06, 0.2], [0.001, 0.25]], 14));
    q.color("#231a1c", { gloss: 1 }).at(T(0.48, -0.035, 0), (w) => w.ball(0.05, 0.042, 0.05, 10));
    // Freches Grinsen und ein Zahn
    q.color("#7a2230").at(chain(T(0.29, -0.13, 0), RZ(0.2)), (w) => w.ball(0.1, 0.028, 0.095, 10));
    q.color("#ffffff", { gloss: 0.7 }).at(T(0.36, -0.125, 0.05), (w) => w.ball(0.018, 0.03, 0.016, 6));
    // Augen
    for (const z of [-0.105, 0.105]) {
      q.color("#ffffff", { gloss: 0.9 }).at(T(0.205, 0.075, z), (w) => w.ball(0.055, 0.078, 0.062, 12));
      q.color("#2a1c1a", { gloss: 1 }).at(T(0.247, 0.07, z * 0.93), (w) => w.ball(0.025, 0.045, 0.036, 10));
      q.color("#ffffff", { glow: 1 }).at(T(0.27, 0.092, z * 0.93 + 0.012), (w) => w.ball(0.009, 0.013, 0.011, 6));
      q.color(FOX_D).at(chain(T(0.225, 0.165, z), RX(z > 0 ? -0.35 : 0.35)), (w) => w.box(0.05, 0.022, 0.12, 0.01));
      // Ohren (seitlich neben dem Hut)
      q.at(chain(T(-0.04, 0.17, z * 2.05), RX(z > 0 ? 0.5 : -0.5)), (w) => {
        w.color(FOX).at(S(0.55, 1, 1), (e) => e.lathe([[0.11, 0], [0.085, 0.12], [0.045, 0.23], [0.001, 0.3]], 10));
        w.color(DARK).at(chain(T(0, 0.17, 0), S(0.6, 1, 1)), (e) => e.lathe([[0.071, 0], [0.047, 0.06], [0.001, 0.135]], 10));
      });
    }
    // Spitzer Räuberhut mit Feder
    q.at(chain(T(-0.05, 0.2, 0), RZ(0.12)), (w) => {
      w.color("#2f7f86", { tex: 3 }).at(S(1.18, 1, 0.92), (e) => e.lathe([[0.001, -0.005], [0.27, -0.01], [0.29, 0.02], [0.18, 0.045], [0.165, 0.12], [0.11, 0.24], [0.04, 0.33], [0.001, 0.35]], 20));
      w.color("#ffc845").at(chain(T(0, 0.065, 0), S(1.18, 1, 0.92)), (e) => e.torus(0.178, 0.022, 20, 6));
      w.color("#ff6a55").at(chain(T(-0.1, 0.08, 0.17), RZ(0.7), RX(0.25)), (e) => e.at(T(0, 0.2, 0), (f) => f.ball(0.05, 0.22, 0.014, 10)));
    });
  });
  return b;
}
/** Buschiger Schwanz, schaut hinten aus dem Fass (Drehpunkt im Ursprung) */
export function foxTail(): Build {
  const b = new Build();
  b.at(chain(RZ(1.0), S(1, 1, 0.9)), (q) => {
    q.color(FOX, { gloss: 0.08 }).lathe([[0.05, 0], [0.12, 0.12], [0.165, 0.28], [0.15, 0.42]], 14);
    q.color(CREAM, { gloss: 0.08 }).lathe([[0.15, 0.42], [0.11, 0.54], [0.045, 0.65], [0.001, 0.68]], 14);
  });
  return b;
}
export function propeller(): Build {
  const b = new Build();
  b.color(WOOD_L, { gloss: 0.5, tex: 2 });
  for (const s of [0, Math.PI]) b.at(chain(RX(s), T(0, 0.25, 0), RY(0.5)), (q) => q.ball(0.02, 0.27, 0.065, 12));
  b.color(BRASS, { gloss: 1 }).at(RZ(-Math.PI / 2), (q) => q.lathe([[0.085, -0.03], [0.08, 0.03], [0.045, 0.1], [0.001, 0.13]], 14));
  return b;
}
export function scarfBit(): Build {
  return new Build().color("#ffc845", { tex: 3 }).box(0.17, 0.035, 0.16, 0.015);
}

// ------------------------------------------------------------------ Hof eines Spielers

export function station(hex: string): Build {
  const b = new Build();
  const col = rgb(hex), deep = mix(col, rgb(DARK), 0.35);
  // Steg, auf dem die Hühner stehen
  for (let i = 0; i < 7; i++)
    b.color(i % 2 ? "#dfb47c" : "#d1a368", { tex: 2 }).at(chain(T(-1.02 + i * 0.34, 0.24, HEN_Z), RY((i % 3) * 0.02 - 0.02)), (q) => q.box(0.31, 0.09, 0.72, 0.025));
  b.color(WOOD_D, { tex: 2 });
  for (const x of [-1, 0, 1]) for (const z of [-0.27, 0.27]) b.at(T(x, 0.1, HEN_Z + z), (q) => q.box(0.12, 0.24, 0.12, 0.02));
  b.color(col, { tex: 2 }).at(T(0, 0.24, HEN_Z + 0.38), (q) => q.box(2.44, 0.13, 0.06, 0.02));
  // Strohnester
  for (const x of HEN_X) {
    b.color("#efc65a", { tex: 2 }).at(T(x, HEN_Y + 0.01, HEN_Z), (q) => q.torus(0.24, 0.05, 18, 7));
    b.color("#d8a83f").at(T(x, HEN_Y + 0.045, HEN_Z), (q) => q.torus(0.225, 0.022, 16, 5));
  }
  // Lager der Wippe
  for (const x of [-0.24, 0.24])
    b.color(WOOD_D, { tex: 2 }).at(T(x, 0, PIVOT[2]), (q) => q.prism([[-0.04, 0], [0.04, 0], [0.04, 0.46], [-0.04, 0.46]], 0.24));
  b.color(BRASS, { gloss: 0.9 }).at(chain(T(-0.31, PIVOT[1], PIVOT[2]), RZ(-Math.PI / 2)), (q) => q.cyl(0.045, 0.045, 0.62, 12));
  // Nest für die Goldeier
  b.color("#d8a83f", { tex: 2 }).at(T(-1.55, 0.09, 5.03), (q) => q.at(S(1, 0.55, 1), (w) => w.torus(0.3, 0.14, 20, 8)));
  b.color("#8a5f2a", { tex: 2 }).at(T(-1.55, 0.02, 5.03), (q) => q.cyl(0.28, 0.28, 0.07, 16));
  b.color("#efc65a", { tex: 2 }).at(T(-1.55, 0.17, 5.03), (q) => q.torus(0.31, 0.05, 20, 6));
  // Hühnerhaus (seitlich, damit es nichts verdeckt)
  b.at(chain(T(1.72, 0, 6.0), RY(-0.42 + Math.PI)), (q) => {
    q.color(WOOD_D, { tex: 2 });
    for (const x of [-0.45, 0.45]) for (const z of [-0.33, 0.33]) q.at(T(x, 0.12, z), (w) => w.box(0.1, 0.26, 0.1, 0.02));
    for (let i = 0; i < 5; i++) q.color(i % 2 ? mix(col, rgb(CREAM), 0.12) : col, { tex: 2 }).at(T(0, 0.31 + i * 0.145, 0), (w) => w.box(1.1, 0.15, 0.84, 0.025));
    q.color(CREAM, { tex: 2 });
    for (const x of [-0.55, 0.55]) for (const z of [-0.42, 0.42]) q.at(T(x, 0.6, z), (w) => w.box(0.09, 0.78, 0.09, 0.02));
    // Giebel
    q.color(col, { tex: 2 }).at(RY(Math.PI / 2), (w) => w.prism([[-0.42, 0.96], [0.42, 0.96], [0, 1.36]], 1.08));
    // Dach aus Schindeln
    for (const s of [-1, 1])
      for (let r = 0; r < 4; r++)
        for (let i = 0; i < 6; i++)
          q.color(mix(deep, rgb(DARK), ((i * 7 + r * 5) % 4) * 0.09), { tex: 2 }).at(chain(T(-0.6 + i * 0.24, 1.04 + r * 0.105, s * (0.47 - r * 0.125)), RX(s * 0.72)), (w) => w.box(0.235, 0.045, 0.2, 0.015));
    q.color(CREAM, { tex: 2 }).at(T(0, 1.44, 0), (w) => w.box(1.5, 0.07, 0.12, 0.03));
    // Tür und Leiter
    q.at(T(-0.12, 0.6, 0.42), (w) => {
      w.color("#3b2723").box(0.36, 0.46, 0.03, 0.01).at(chain(T(0, 0.22, 0), RX(Math.PI / 2), T(0, -0.015, 0)), (e) => e.cyl(0.18, 0.18, 0.03, 18, 0.004));
      w.color(CREAM, { tex: 2 }).at(chain(T(0, 0.2, 0.02), RX(-Math.PI / 2)), (e) => e.torus(0.2, 0.025, 20, 6));
      for (const x of [-0.2, 0.2]) w.at(T(x, -0.02, 0.02), (e) => e.box(0.05, 0.46, 0.05, 0.01));
    });
    beam(q, [-0.12, 0.32, 0.46], [-0.12, 0.02, 0.95], 0.28, 0.035);
    // Rundes Fenster
    q.color(CREAM, { tex: 2 }).at(chain(T(0.33, 0.68, 0.42), RX(Math.PI / 2)), (w) => w.torus(0.11, 0.028, 18, 6));
    q.color("#ffd778", { glow: 1 }).at(chain(T(0.33, 0.68, 0.41), RX(Math.PI / 2)), (w) => w.cyl(0.1, 0.1, 0.03, 16, 0.004));
  });
  // Laterne
  b.at(T(LAMP[0], 0, LAMP[2]), (q) => {
    q.color(WOOD_D, { tex: 2 }).cyl(0.06, 0.045, 1.25, 8);
    q.color(IRON, { gloss: 0.7 }).at(T(0, 1.25, 0), (w) => w.cyl(0.13, 0.13, 0.04, 12));
    q.color("#ffdf8e", { glow: 1.6, gloss: 0.8 }).at(T(0, 1.42, 0), (w) => w.ball(0.1, 0.13, 0.1, 12));
    q.color(col, { gloss: 0.4 }).at(T(0, 1.53, 0), (w) => w.cyl(0.17, 0.02, 0.16, 14));
  });
  // Milchkanne
  b.color("#c9d2dc", { gloss: 0.9 }).at(T(-1.95, 0, 5.75), (q) => q.lathe([[0.15, 0], [0.17, 0.04], [0.17, 0.3], [0.09, 0.4], [0.09, 0.47], [0.12, 0.5], [0.001, 0.52]], 16));
  return b;
}

/** Ohne Spieler: Kürbisbeet statt Hof */
export function patch(): Build {
  const b = new Build();
  const R = rng(21);
  for (let r = 0; r < 3; r++) b.color("#9b6a42", { tex: 3 }).at(T(0, 0.02, 5.0 + r * 0.62), (q) => q.at(S(1.7, 0.1, 0.24), (w) => w.ball(1, 1, 1, 20)));
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 4; i++) {
      const x = -1.25 + i * 0.82 + R() * 0.2, z = 5 + r * 0.62, s = 0.15 + R() * 0.1;
      if (r === 1) {
        // Kohlköpfe
        b.color(i % 2 ? "#8fd16a" : "#a6dd7c", { gloss: 0.2 }).at(T(x, 0.16, z), (q) => {
          q.ball(0.15, 0.14, 0.15, 12);
          for (let k = 0; k < 6; k++) q.at(chain(RY(k * 1.05), T(0, -0.03, 0.14), RX(-0.5)), (w) => w.ball(0.12, 0.11, 0.035, 9));
        });
        continue;
      }
      b.at(T(x, 0.08 + s * 0.7, z), (q) => {
        q.color(R() < 0.5 ? "#ff8a2b" : "#f5a13a", { gloss: 0.4 });
        for (let k = 0; k < 7; k++) q.at(chain(RY(k * 0.8976), T(0, 0, s * 0.5)), (w) => w.ball(s * 0.48, s * 0.8, s * 0.6, 10));
        q.color("#5da544").at(T(0, s * 0.68, 0), (w) => w.cyl(0.035, 0.02, 0.11, 6));
      });
    }
  return b;
}

/** Wippe mit Bratpfanne. Drehpunkt im Ursprung, die Pfanne liegt bei −z (Richtung Flugbahn). */
export function lever(hex: string): Build {
  const b = new Build();
  b.color(WOOD_L, { tex: 2 }).at(T(0, 0.03, -0.12), (q) => q.box(0.26, 0.07, 1.0, 0.025));
  b.color(hex, { tex: 2 }).at(T(0, 0.032, 0.02), (q) => q.box(0.275, 0.075, 0.12, 0.02));
  b.at(T(0, 0.09, -0.66), (q) => {
    q.color("#4a4f5c", { gloss: 0.8 }).lathe([[0.001, 0], [0.3, 0], [0.37, 0.04], [0.42, 0.13], [0.395, 0.135], [0.34, 0.05], [0.28, 0.03], [0.001, 0.03]], 30);
    q.color(hex, { gloss: 0.5 }).at(T(0, 0.13, 0), (w) => w.torus(0.41, 0.028, 30, 8));
    // Spiegelei
    q.color("#ffffff", { gloss: 0.6 }).at(T(0.03, 0.035, 0.02), (w) => w.lathe([[0.2, 0], [0.17, 0.02], [0.001, 0.025]], 18, false, undefined, (_k, a) => 1 + 0.14 * Math.sin(a * 3) + 0.08 * Math.sin(a * 5 + 1)));
    q.color("#ffb52e", { gloss: 0.9 }).at(T(0.02, 0.055, 0.02), (w) => w.ball(0.075, 0.045, 0.075, 12));
  });
  // Gegengewicht
  b.color("#a8a1a3", { tex: 3 }).at(T(0, 0.12, 0.27), (q) => q.ball(0.15, 0.12, 0.12, 10));
  return b;
}

/** Huhn: steht im Ursprung, schaut nach +x */
export function hen(hex: string, k: number): Build {
  const b = new Build();
  const coat = ["#fffaf0", "#fbe3bf", "#f6eee6"][k % 3];
  b.color(coat, { gloss: 0.15 }).lathe([[0.001, 0.02], [0.13, 0.03], [0.225, 0.11], [0.25, 0.22], [0.22, 0.34], [0.165, 0.44], [0.145, 0.53], [0.12, 0.61], [0.06, 0.665], [0.001, 0.675]], 20);
  b.color(coat).at(chain(T(-0.2, 0.3, 0), RZ(0.7)), (q) => {
    for (const z of [-0.5, 0, 0.5]) q.at(RX(z), (w) => w.at(T(0, 0.1, 0), (e) => e.ball(0.07, 0.17, 0.035, 9)));
  });
  // Halstuch in Hof-Farbe
  b.color(hex, { tex: 3 }).at(T(0, 0.43, 0), (q) => q.at(S(1, 0.8, 1), (w) => w.torus(0.165, 0.042, 20, 7)));
  b.color(hex, { tex: 3 }).at(chain(T(0.17, 0.37, 0), RZ(0.3)), (q) => q.prism([[-0.012, 0.05], [0.012, 0.05], [0.012, -0.08], [-0.012, -0.08]], 0.12));
  // Kamm, Schnabel, Lappen
  b.color("#f0413c", { gloss: 0.4 });
  for (const [x, y, r] of [[0.07, 0.68, 0.042], [0.01, 0.71, 0.052], [-0.055, 0.68, 0.044]]) b.at(T(x, y, 0), (q) => q.ball(r, r * 1.15, 0.024, 9));
  b.at(T(0.145, 0.475, 0), (q) => q.ball(0.025, 0.045, 0.025, 8));
  b.color("#ffa32b", { gloss: 0.5 }).at(chain(T(0.12, 0.555, 0), RZ(-Math.PI / 2 - 0.1)), (q) => q.lathe([[0.05, 0], [0.035, 0.05], [0.001, 0.11]], 8));
  for (const z of [-1, 1]) {
    b.color("#ffffff", { gloss: 0.8 }).at(T(0.092, 0.6, z * 0.072), (q) => q.ball(0.034, 0.042, 0.03, 10));
    b.color("#231a1c", { gloss: 1 }).at(T(0.112, 0.598, z * 0.085), (q) => q.ball(0.019, 0.026, 0.017, 8));
    b.color("#ffb3a1").at(T(0.09, 0.535, z * 0.1), (q) => q.ball(0.03, 0.022, 0.02, 8));
    b.color("#ffa32b").at(T(0.04, 0.0, z * 0.08), (q) => q.ball(0.075, 0.022, 0.045, 8));
  }
  return b;
}
/** Flügel, Drehpunkt an der Schulter, zeigt nach unten/hinten; `z` = Seite */
export function henWing(k: number): Build {
  const b = new Build();
  const coat = ["#fff3dd", "#f3cf9c", "#ece0d4"][k % 3];
  b.color(coat, { gloss: 0.15 }).at(chain(T(-0.04, -0.09, 0), RZ(0.5)), (q) => q.ball(0.15, 0.1, 0.035, 12));
  b.at(chain(T(-0.13, -0.15, 0), RZ(0.6)), (q) => q.ball(0.09, 0.05, 0.03, 9));
  return b;
}
export function egg(): Build {
  return new Build().color("#ffc21f", { gloss: 1, glow: 0.18 }).lathe([[0.001, -0.11], [0.06, -0.095], [0.095, -0.03], [0.088, 0.04], [0.05, 0.115], [0.001, 0.135]], 16);
}
/** Geflickter Regenschirm, an dem gestohlene Hühner davonschweben */
export function brolly(hex: string): Build {
  const b = new Build();
  const c = rgb(hex), w = rgb("#fff6e3");
  b.color(hex, { gloss: 0.3 }).lathe([[0.62, 0], [0.56, 0.14], [0.42, 0.27], [0.22, 0.35], [0.001, 0.38]], 24, false, (_k, a) => (Math.floor((a / 6.284) * 8) % 2 ? w : c), (k, a) => (k === 0 ? 1 + 0.06 * Math.abs(Math.sin(a * 4)) : 1));
  b.color(WOOD_D).at(T(0, -0.62, 0), (q) => q.cyl(0.018, 0.018, 1.06, 6));
  return b;
}
export function cloud(seed: number): Build {
  const b = new Build();
  const R = rng(seed);
  b.color("#ffffff", { gloss: 0, glow: 0.35 });
  // Flacher Boden, oben viele kleine Quellungen
  for (let i = 0; i < 18; i++) {
    const a = R() * 6.283, d = Math.sqrt(R());
    const x = Math.sin(a) * d * 2.3, z = Math.cos(a) * d * 1.25;
    const r = 0.38 + 0.62 * (1 - d) + R() * 0.22;
    b.at(T(x, r * 0.35, z), (q) => q.ball(r, r * 0.8, r, 18));
  }
  return b;
}

export const stationMatrix = (seat: number): M4 => RY((seat * Math.PI) / 2);
export const inStation = (seat: number, m: M4): M4 => mul(stationMatrix(seat), m);
