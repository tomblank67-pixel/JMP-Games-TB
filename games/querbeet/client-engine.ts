// @ts-nocheck
/**
 * „Querbeet“ – Fahr-Engine im Browser: endlose Straße (aus einem Startwert → für alle gleich),
 * Fahrphysik mit Drift, Verkehr, Hindernisse, Landschaft, Tag/Nacht, Effekte, Ton, Geister.
 *
 * Entstanden aus dem Fahrgefühl-Prototyp. Bewusst als ein großer, schneller Canvas-Block ohne
 * Typprüfung (// @ts-nocheck): sehr viel Zeichen-Code mit dynamischen Objekten, der im
 * Prototyp ausgiebig getestet wurde. Die Schnittstelle nach außen (createEngine) ist in
 * client-engine-types.ts getypt; alles Spielrelevante (Punkte, Sieg) prüft der Server.
 *
 * Farben im Canvas = Bildinhalt (Landschaft, Fahrzeuge) → feste Werte, wie bei Malfarben/Skins.
 * Die Strecke hängt NUR vom Startwert ab: Straße und Deko werden Stück für Stück im festen
 * Wechsel erzeugt (extendRoad), unabhängig davon, wie schnell jemand fährt.
 */
import { BASE_PAINT } from "./rules";
import { audioWake, frameLoop } from "../../client/power";

export function createEngine(root, hooks) {
root.innerHTML = TEMPLATE;
const QS = {};
const $ = id => QS[id] || (QS[id] = root.querySelector('[data-q="' + id + '"]'));
const cv = $("cv"); let ctx = cv.getContext("2d");
const PI = Math.PI, TAU = PI * 2, DEG = PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const RM = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

/* ================= Fahrzeuge und Einstellungen ================= */
const CARS = {
  kombi:  { name: "Kombi",  tag: "gutmütig",     col: "#2f7de1", roof: "#1f5bb0", len: 4.4, wid: 2.0, grip: 9,  turn: 2.0, driftDelay: 0.26, driftR: 17, driftRn: 36, slip: 38, slipRate: 5,   recover: 7,   hang: 0.25 },
  kart:   { name: "Kart",   tag: "direkt",       col: "#e8443a", roof: "#222",    len: 2.7, wid: 1.6, grip: 12, turn: 2.5, driftDelay: 0.3,  driftR: 14, driftRn: 30, slip: 32, slipRate: 6,   recover: 9,   hang: 0.18 },
  muscle: { name: "Muscle", tag: "driftfreudig", col: "#ff9f1c", roof: "#b86200", len: 4.6, wid: 2.1, grip: 8,  turn: 1.8, driftDelay: 0.2,  driftR: 18, driftRn: 40, slip: 46, slipRate: 4.5, recover: 5.5, hang: 0.35 },
  bus:    { name: "Bulli",  tag: "gemütlich",    col: "#f4f1e8", roof: "#36b37e", len: 5.0, wid: 2.2, grip: 8.5, turn: 1.7, driftDelay: 0.28, driftR: 20, driftRn: 40, slip: 34, slipRate: 4,  recover: 6,   hang: 0.25 },
};
const GLOBAL = { startSpeed: 16, speedGain: 0.15, maxSpeed: 42, engine: 1.4, steerRate: 7, speedSteer: 40, driftKeep: 0.9, driftLoss: 0.02, kRate: 6, turbo: 1, edgeTol: 2.2, scrape: 35, roadStart: 13, roadMin: 10, narrow: 0.8, curveMin: 20, obstacles: 1 };
const S = { cars: CARS, g: GLOBAL, car: "kombi", practice: false, sound: true, fx: !RM, paint: {}, neon: {} };

/* ================= Gebiete ================= */
// barrier: Art der Begrenzung außen am Randstreifen; river: was unter Brücken fließt; surf: Belag-Flecken auf der Straße
const BIOMES = [
  { id: "wiese",  name: "Landstraße", ground: "#7cc455", verge: "#a3d77a", road: "#4c515c", line: true,  center: true,  grip: 1,   barrier: "fence", river: "water", surf: "puddle", mark: "patch",
    deco: { tree: 3, bush: 2, flowers: 2.5, rock: .6, hay: 1, house: .5, field: 1.3, cow: 1, sheep: .8, windmill: .22, balloon: .08, barn: .25 }, hard: ["hay", "rock"], work: true },
  { id: "wald",   name: "Wald",       ground: "#3f7a3b", verge: "#8a6a45", road: "#5a554d", line: false, center: false, grip: 1,   barrier: "logs",  river: "water", surf: "mud",
    deco: { fir: 6, tree: 1.5, bush: 2, log: 1, mushroom: 1, rock: 1, fern: 2, camp: .3, cabin: .25, deer: .45 }, hard: ["log", "rock"] },
  { id: "wueste", name: "Wüste",      ground: "#e6c27c", verge: "#d6ab62", road: "#8e7c67", line: false, center: true,  grip: 1,   barrier: "dune",  river: null,    surf: "sand",   mark: "crack",
    deco: { cactus: 3, rock: 2, tumble: 1, dune: 1.6, skull: .6, pumpjack: .35, devil: .3, mesa: .45 }, hard: ["rock", "barrel"] },
  { id: "kueste", name: "Küste",      ground: "#eedc9f", verge: "#f6e9bd", road: "#565c67", line: true,  center: true,  grip: 1,   barrier: "rail",  river: null,    surf: "sand",   water: true,
    deco: { palm: 3, umbrella: 1.6, towel: 1, bush: .6, rock: .6, crab: .7, people: 1.1, lighthouse: .1, stall: .3 }, hard: ["barrel", "barrier"], work: true },
  { id: "schnee", name: "Schnee",     ground: "#e9f0f5", verge: "#ffffff", road: "#6b7481", line: false, center: true,  grip: .9,  barrier: "snow",  river: "ice",   surf: "ice",
    deco: { snowfir: 5, rock: 1, snowman: .7, igloo: .4, pond: .6, cabin: .45, skier: .55 }, hard: ["snowman", "rock"] },
  { id: "dorf",   name: "Dorf",       ground: "#8cc66a", verge: "#c8ccd2", road: "#464a51", line: true,  center: true,  grip: 1,   barrier: "rail",  river: "water", surf: "oil",    mark: "manhole",
    deco: { house: 3.5, lamp: 2, tree: 1.5, bush: 1, parked: 1, fountain: .3, flowers: 1, people: 1.6, stall: .6, church: .14 }, hard: ["barrel", "barrier", "car"], work: true },
  { id: "herbst", name: "Herbstwald", ground: "#a9a35a", verge: "#c48a4c", road: "#55504a", line: true,  center: true,  grip: 1,   barrier: "fence", river: "water", surf: "leaves",
    deco: { atree: 5, leafpile: 2.5, pumpkin: 1.2, bush: 1, hay: .6, barn: .28, scarecrow: .45, deer: .3, balloon: .07 }, hard: ["log", "hay"], work: true },
  { id: "vulkan", name: "Vulkan",     ground: "#3b3434", verge: "#5a4a44", road: "#2f2f33", line: false, center: true,  grip: 1,   barrier: "rockwall", river: "lava", surf: "ash",  mark: "crack",
    deco: { lavapool: 2, drock: 3, vent: 1, deadtree: 1.5, volcano: .1 }, hard: ["rock", "barrel"] },
];
const BI = Object.fromEntries(BIOMES.map((b, i) => [b.id, i]));
const SURF = {
  puddle: { name: "Pfütze",  grip: .75, drag: 1,   col: "rgba(96,150,210,.6)" },
  mud:    { name: "Matsch",  grip: .7,  drag: .94, col: "rgba(104,76,46,.75)" },
  sand:   { name: "Sand",    grip: .85, drag: .92, col: "rgba(228,194,124,.8)" },
  ice:    { name: "Glatteis", grip: .38, drag: 1,  col: "rgba(205,236,255,.85)" },
  oil:    { name: "Öl",      grip: .5,  drag: 1,   col: "rgba(25,25,35,.6)" },
  leaves: { name: "Laub",    grip: .7,  drag: 1,   col: "rgba(214,120,40,.55)" },
  ash:    { name: "Asche",   grip: .8,  drag: .95, col: "rgba(70,64,64,.75)" },
};
// Flache Deko (unter allem), niedrige Deko (unter dem Auto), Rest ist hoch (über dem Auto)
const FLAT = new Set(["field", "dune", "pond", "lavapool", "leafpile", "mesa", "balloon", "weg"]);
const LOW = new Set(["flowers", "mushroom", "tumble", "chev", "pumpkin", "skull", "crab", "towel", "fern", "people", "skier", "deer", "devil", "post", "spole", "buhne", "hafer", "sfence", "korb"]);
const SIZE = { house: 6, field: 10, tree: 2.5, atree: 2.6, fir: 2.4, snowfir: 2.4, palm: 2.8, umbrella: 1.6, towel: 1.4, cow: 1.4, sheep: 1, dune: 6, pond: 5, lavapool: 4, igloo: 2.4, parked: 2.4, fountain: 2.2, leafpile: 1.8, deadtree: 2, vent: 1.2, hay: 1.2, log: 1.8,
  T: 1, home: 12, hochsitz: 2, holz: 3, windmill: 6.2, balloon: 0, barn: 7, camp: 4, cabin: 3.4, deer: 1.2, pumpjack: 2.8, devil: 5, mesa: 10, people: 4, lighthouse: 3.4, stall: 1.8, church: 8, scarecrow: 1.3, skier: 9.5, volcano: 13, crowd: 2 };

/* ================= Zufall mit Startwert (später: Server würfelt, alle fahren dieselbe Strecke) ================= */
let seed = 1;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = w => { let s = 0; for (const k in w) s += w[k]; let r = rnd() * s; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return Object.keys(w)[0]; };

/* ================= Endlose Straße ================= */
const SP = 1.5;                 // Abstand der Mittellinien-Punkte in m
const MAXDEV = 88 * DEG;        // Straße zeigt nie mehr als 88° von „vorwärts“ weg → kann sich nie kreuzen
const WATER_IN = 5, WATER_OUT = 90;
let R; // gesamter Streckenzustand
function newRoad(sd) {
  seed = sd;
  R = { sd: sd | 0, parc: [], seg: {}, segNext: { [-1]: 0, [1]: 0 }, village: "", px: [], py: [], pw: [], pa: [], pb: [], pt: [], pz: [], ps: [], pbr: [], pic: [], pih: [], pff: [], ptn: [], deco: [], obs: [], surf: [], rivers: [], zones: [],
        pads: [], ramps: [], stars: [], bumps: [], labels: [], traffic: [], lastPole: null, zEnd: new Set(), labelAt: 0, lastTraffic: -1e5, trafficEnd: 0,
        gx: 0, gy: 0, gh: -PI / 2, decoAt: 0, lastObs: 0, lastSurf: 0, lastRiver: 0, lastPad: 0, lastStar: 0, starEnd: 0, rowId: 0,
        bCur: 0, bSide: 1, bLeft: Math.round(300 / SP), wph: rnd() * TAU, zone: 0, tight: 0,
        forks: [], tunnels: [], boxes: [], fork: null, tun: null, lastFork: 0, lastTun: 0, lastBox: 0 };
  addPt(); for (let i = 0; i < 24; i++) step(0);
  extendRoad(700);
}
// Straße + Deko immer im festen Wechsel erzeugen → gleiche Strecke für alle, egal wie schnell
function extendRoad(n) { while (R.px.length < n) { genPiece(); decorate(); } }
function roadWidth(i) {
  const g = S.g, d = i * SP; let w = Math.max(g.roadMin, g.roadStart - d / 1000 * g.narrow) + 1.2 * Math.sin(d / 110 + R.wph);
  // breite „Plätze“ zum Austoben
  for (let k = Math.max(0, R.bumps.length - 2); k < R.bumps.length; k++) { const b = R.bumps[k], u = (i - b.s) / b.n; if (u > 0 && u < 1) w += b.amt * Math.sin(PI * u) ** 2; }
  return w;
}
function addPt() {
  if (R.bLeft <= 0) { let b; do b = (rnd() * BIOMES.length) | 0; while (b === R.bCur); R.bCur = b; R.bSide = rnd() < .5 ? -1 : 1; R.bLeft = Math.round((420 + rnd() * 330) / SP); }
  R.bLeft--;
  const fp = R.fork ? forkProf(R.fork, R.px.length) : null;
  R.px.push(R.gx); R.py.push(R.gy); R.pw.push(roadWidth(R.px.length) + (fp ? fp.E : 0)); R.pa.push(R.gh); R.pb.push(R.bCur); R.ps.push(R.bSide);
  R.pt.push(R.tight); R.pz.push(R.zone); R.pbr.push(0);
  R.pic.push(fp ? fp.c : 0); R.pih.push(fp ? fp.h : 0); R.pff.push(fp ? 1 : 0); R.ptn.push(R.tun ? 1 : 0);
}
function step(dh) { R.gh += dh; R.gx += Math.cos(R.gh) * SP; R.gy += Math.sin(R.gh) * SP; addPt(); }
function room(dir) { return MAXDEV - (R.gh + PI / 2) * dir; }
// Bogen; rad2 ≠ rad = Kurve zieht sich zu (oder öffnet sich)
function arc(dir, rad, ang, zone, rad2) {
  if (ang < 0.05) return;
  const r2 = rad2 || rad, i0 = R.px.length;
  R.tight = Math.min(rad, r2) < 30 ? dir : 0; R.zone = zone ? dir : 0;
  // gleich lange Schritte, Radius wandert von rad nach r2; genau „ang“ insgesamt (nie über room() hinaus)
  let turned = 0;
  while (turned < ang - 1e-9) { const r = rad + (r2 - rad) * Math.min(1, turned / ang), dh = Math.min(SP / r, ang - turned); step(dir * dh); turned += dh; }
  R.tight = 0; R.zone = 0;
  if (zone) { R.zones.push({ i: i0, n: R.px.length - i0, dir }); R.zEnd.add(R.px.length); }
}
function straight(m) { const n = Math.round(m / SP); for (let i = 0; i < n; i++) step(0); }
// Serpentinen: mehrere Haarnadelkurven hintereinander
function serpentine() {
  let dir = R.gh + PI / 2 >= 0 ? 1 : -1;
  if (room(dir) > 0.1) arc(dir, 32, room(dir), false);
  R.labels.push({ i: R.px.length, text: "Serpentinen!" });
  const n = 3 + ((rnd() * 2) | 0);
  for (let k = 0; k < n; k++) {
    straight(10 + rnd() * 14);
    dir = -dir;
    arc(dir, Math.max(S.g.curveMin * 0.9, 18 + rnd() * 6), room(dir), rnd() < 0.7);
  }
  straight(8);
}
/* ---------- Gabelung: Straße teilt sich um eine Verkehrsinsel, eine Spur eng (mit Sternen), eine breit ---------- */
const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const ISLE_A = .24, ISLE_B = .8, ISLE_NOSE = .1;   // Insel von u = A bis B, Nase/Heck elliptisch
function forkProf(f, i) {
  const u = (i - f.s) / f.n; if (u <= 0 || u >= 1) return null;
  const E = f.E * smooth(Math.min(u / .2, (1 - u) / .2));
  let h = 0;
  if (u > ISLE_A && u < ISLE_B) { const v = Math.min((u - ISLE_A) / ISLE_NOSE, (ISLE_B - u) / ISLE_NOSE, 1); h = f.H * Math.sqrt(1 - (1 - v) * (1 - v)); }
  return { E, h, c: f.sd * f.co * smooth(Math.min((u - .1) / .2, (.9 - u) / .2)) };
}
function forkPiece() {
  const n = Math.round((84 + rnd() * 30) / SP), s = R.px.length, w0 = R.pw[R.pw.length - 1];
  const H = 2.4 + rnd() * .8, Ln = 6.6, Lw = 8.8;
  const f = { s, n, sd: rnd() < .5 ? -1 : 1, H, co: (Lw - Ln) / 2, E: Math.max(5, Ln + Lw + 2 * H - w0), bi: R.bCur };
  R.forks.push(f); R.fork = f; R.lastFork = s;
  R.labels.push({ i: s - 30, text: "Gabelung!" }); R.labels.sort((p, q) => p.i - q.i);
  // sanfte S-Kurve: erst zur Mitte hin, dann zurück
  const dir = R.gh + PI / 2 >= 0 ? -1 : 1, rad = 75 + rnd() * 40;
  for (let k = 0; k <= n; k++) {
    let dh = dir * Math.sin(TAU * k / n) * SP / rad;
    const sg = Math.sign(dh); if (sg && room(sg) < Math.abs(dh) + .05) dh = 0;
    step(dh);
  }
  R.fork = null;
  straight(6);
}
const forkIn = (a, b) => { for (let k = R.forks.length - 1; k >= 0; k--) { const f = R.forks[k]; if (f.s + f.n < a) return false; if (f.s <= b) return true; } return false; };
/* ---------- Tunnel durch einen Berg: dunkel, Lampen an der Wand, Lüfter an der Decke ---------- */
const TUNB = { wald: 1, schnee: 1, vulkan: 1, herbst: .8, wiese: .4 };
function tunnelPiece() {
  const n = Math.round((90 + rnd() * 70) / SP), tn = { s: R.px.length, e: 0, bi: R.bCur };
  if (R.bLeft < n + 60) R.bLeft = n + 60;               // kein Gebietswechsel im Berg
  R.tunnels.push(tn); R.tun = tn; R.lastTun = tn.s;
  R.labels.push({ i: tn.s - 35, text: "Tunnel – Licht an!" }); R.labels.sort((p, q) => p.i - q.i);
  const dir = R.gh + PI / 2 >= 0 ? -1 : 1, rad = 110 + rnd() * 90, bend = rnd() < .7;
  for (let k = 0; k < n; k++) { let dh = bend ? dir * SP / rad : 0; if (dh && room(dir) < Math.abs(dh) + .1) dh = 0; step(dh); }
  tn.e = R.px.length - 1; R.tun = null;
  straight(6);
}
const tunIn = (a, b) => { for (let k = R.tunnels.length - 1; k >= 0; k--) { const t = R.tunnels[k]; if (t.e && t.e < a) return false; if (t.s <= b) return true; } return false; };
const tunAt = i => { for (let k = R.tunnels.length - 1; k >= 0; k--) { const t = R.tunnels[k]; if (t.s <= i && (!t.e || i <= t.e)) return t; if (t.e && t.e < i) return null; } return null; };
// Außenkante des Bergs (für Zeichnen UND Bäume obendrauf – gleiche Formel)
function mtOuter(tn, i) {
  const env = Math.sqrt(Math.min(1, (i - tn.s) / 10, (tn.e - i) / 10, 1)), q = i / 9, k = Math.floor(q), f = q - k;
  const nz = hh(k, tn.s) * (1 - smooth(f)) + hh(k + 1, tn.s) * smooth(f);
  return edgeOf(i) + 14 + Math.max(0, env) * (14 + nz * 16);
}
const forkOf = i => { for (let k = R.forks.length - 1; k >= 0; k--) { const f = R.forks[k]; if (f.s <= i && i <= f.s + f.n) return f; if (f.s + f.n < i) return null; } return null; };
// Gabelung beim Dekorieren: Inselkante (Hindernis), Schild an der Nase, Bepflanzung, Sterne auf der engen Spur
function forkAt(i) {
  const f = forkOf(i); if (!f) return;
  const h0 = R.pih[i], h1 = R.pih[i + 1];
  if (h0 > 0 || h1 > 0) for (const sd of [-1, 1]) {
    const [x1, y1] = side(i, R.pic[i] + sd * h0), [x2, y2] = side(i + 1, R.pic[i + 1] + sd * h1);
    addObs(i, "isle", x1, y1, x2, y2, .2, false);
  }
  if (h0 === 0 && h1 > 0) { const j = i + 4, [x, y] = side(j, R.pic[j]); addDeco({ i: j, x, y, t: "isign", a: R.pa[j], s: 1, c: 0 }); }
  if (i === f.s && i > R.starEnd) {
    const row = ++R.rowId;
    for (let k = 0; k < 6; k++) {
      const j = f.s + Math.round((.37 + k * .075) * f.n), c = R.pic[j], o = (c + f.sd * R.pih[j] + f.sd * R.pw[j] / 2) / 2, [x, y] = side(j, o);
      R.stars.push({ i: j, x, y, row, got: false });
    }
    R.starEnd = f.s + f.n; R.lastStar = i;
  }
  const h = h0, id = BIOMES[f.bi].id;
  if (h > 1.6 && (i - f.s) % 4 === 0) {
    const hq = hr(i, 210), lat = R.pic[i] + (hq - .5) * Math.max(0, h - 1.7), [x, y] = side(i, lat), alt = ((i - f.s) >> 2) % 2;
    const T = (r, p, k) => addDeco({ i, x, y, t: "T", s: r, r, p, k, a: hq * TAU, f: 0, ns: 0 });
    switch (id) {
      case "wald": T(Math.min(h - .4, 1.7 + hq * .7), 9 + (alt ? 1 : 0), 1); break;
      case "schnee": T(Math.min(h - .4, 1.6 + hq * .7), 11, 2); break;
      case "wiese": case "herbst": if (alt) T(Math.min(h - .4, 1.8 + hq * .8), leafPal(id, hq), 0); else T(.9 + hq * .3, leafPal(id, hq), 3); break;
      case "dorf": if (alt) T(.9 + hq * .3, 3, 3); else addDeco({ i, x, y, t: "flowers", s: .6, c: (hq * 4) | 0, a: 0 }); break;
      case "wueste": addDeco({ i, x, y, t: alt ? "cactus" : "rock", s: .7, c: 0, a: hq * TAU }); break;
      case "kueste": if (alt) addDeco({ i, x, y, t: "palm", s: .6, c: 0, a: hq * TAU }); else addDeco({ i, x, y, t: "hafer", s: .9, c: 0, a: hq * TAU }); break;
      case "vulkan": addDeco({ i, x, y, t: "drock", s: .55, c: 0, a: hq * TAU }); break;
    }
  }
}
// Bäume oben auf dem Tunnelberg
function mountainAt(i, tn) {
  const id = BIOMES[tn.bi].id;
  if (i - tn.s < 4 || tn.e - i < 4 || i % 2) return;
  for (const sd of [-1, 1]) {
    const h = hr(i, 220 + sd), e = edgeOf(i), out = mtOuter(tn, i), hp = hr(i, 222 + sd), off = capOff(i, sd, e + 4.2 + hp * hp * Math.max(0, out - e - 7));
    const [x, y] = side(i, sd * off);
    if (id === "vulkan") { if (h < .07) addDeco({ i, x, y, t: "vent", s: 1, c: (h * 99) | 0, a: 0 }); else if (h < .3) addDeco({ i, x, y, t: "drock", s: .5 + hp * .6, c: 0, a: h * TAU }); continue; }
    if (h > .5 && h < .6) { addDeco({ i, x, y, t: "rock", s: .6 + hp * .7, c: 0, a: h * TAU }); continue; }
    if (h > .5) continue;
    const r = 2.1 + hr(i, 224 + sd) * 1.3, hq = hr(i, 226 + sd);
    if (id === "schnee") addDeco({ i, x, y, t: "T", s: r, r, p: hq < .8 ? 11 : 9, k: hq < .8 ? 2 : 1, a: h * TAU, f: 0, ns: 1 });
    else { const fir = id === "wald" ? hq < .75 : hq < .25; addDeco({ i, x, y, t: "T", s: r, r, p: fir ? 9 + ((hq * 20) | 0) % 2 : leafPal(id, hq), k: fir ? 1 : 0, a: h * TAU, f: 0, ns: 1 }); }
  }
}
/* ---------- Glücks-Kisten ---------- */
const LUCK = { magnet: 1.2, shield: 1, turbo: 1.2, x2: 1, hop: .7, bonus: .8, mini: .7, soap: .6, fog: .5 };
const LUCKY = {
  magnet: { ic: "🧲", name: "Magnet!", sub: "Sterne fliegen zu dir", t: 9 },
  shield: { ic: "🛡️", name: "Schutzschild!", sub: "Ein Aufprall ist frei", t: 15 },
  turbo:  { ic: "🚀", name: "Turbo!", sub: "Festhalten!", t: 0 },
  x2:     { ic: "✖️2", name: "Doppelte Punkte!", sub: "10 Sekunden lang", t: 10 },
  hop:    { ic: "🦘", name: "Hüpfer!", sub: "Ab in die Luft", t: 0 },
  bonus:  { ic: "💰", name: "Bonus!", sub: "", t: 0 },
  mini:   { ic: "🐭", name: "Mini-Auto!", sub: "Passt durch jede Lücke", t: 8 },
  soap:   { ic: "🫧", name: "Schmierseife!", sub: "Rutschig …", t: 4.5, bad: true },
  fog:    { ic: "🌫️", name: "Nebel!", sub: "Wo ist die Straße?", t: 6, bad: true },
};
function luckyAt(i, w) {
  R.lastBox = i;
  const pair = hr(i, 203) < .35 && w > 10.5;
  for (let q = 0; q < (pair ? 2 : 1); q++) {
    const lat = pair ? (q ? 1 : -1) * w * .23 : (hr(i, 204) - .5) * 2 * Math.max(0, w / 2 - 2.4), [x, y] = side(i, lat);
    R.boxes.push({ i, x, y, k: pickH(LUCK, hr(i, 205 + q)), got: false, t0: hr(i, 207 + q) * 9 });
  }
}
function genPiece() {
  const dist = R.px.length * SP;
  const rMin = Math.max(S.g.curveMin, 40 - dist / 70);
  const len = R.px.length, tb = TUNB[BIOMES[R.bCur].id] || 0;
  if (dist > 500 && tb && len - R.lastTun > 1300 / SP && len - R.lastFork > 160 && R.bLeft > 40 && rnd() < .08 * tb) { tunnelPiece(); return; }
  if (dist > 650 && len - R.lastFork > 1000 / SP && len - R.lastTun > 160 && rnd() < .07) { forkPiece(); return; }
  // ab und zu ein breiter Platz
  if (dist > 400 && rnd() < 0.05) R.bumps.push({ s: R.px.length + 5, n: Math.round((40 + rnd() * 30) / SP), amt: 5 + rnd() * 4 });
  const r = rnd();
  if (dist > 450 && r < 0.09) { serpentine(); return; }
  if (r < 0.12) { straight(6 + rnd() * 10); return; }
  const dev = R.gh + PI / 2;
  // Meist zurück zur Mitte schwingen → lange S-Kurven zum Durchdriften
  let dir = Math.abs(dev) > 0.2 ? (rnd() < 0.8 ? -Math.sign(dev) : Math.sign(dev)) : (rnd() < .5 ? 1 : -1);
  if (room(dir) < 0.45) dir = -dir;
  if (r < 0.24) { // Schikane
    const rr = rMin + rnd() * 12, a1 = Math.min(room(dir), 0.4 + rnd() * 0.45);
    arc(dir, rr, a1, false); arc(-dir, rr, Math.min(room(-dir), a1 * (1.5 + rnd() * 0.5)), false);
    return;
  }
  const rad = rMin + rnd() * (rMin * 0.9 + 12), ang = Math.min(room(dir), 0.8 + rnd() * 1.7);
  if (r < 0.4) arc(dir, rad * 1.7, ang, dist > 200 && ang > 1.0 && rnd() < 0.5, Math.max(S.g.curveMin, rad * 0.7)); // zieht sich zu
  else arc(dir, rad, ang, dist > 200 && ang > 1.0 && rnd() < 0.4);
}
// Punkt seitlich der Mittellinie (off > 0 = rechts in Fahrtrichtung)
const side = (i, off) => [R.px[i] - Math.sin(R.pa[i]) * off, R.py[i] + Math.cos(R.pa[i]) * off];
function segDist(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy, u = L ? clamp(((x - x1) * dx + (y - y1) * dy) / L, 0, 1) : 0;
  const qx = x1 + dx * u, qy = y1 + dy * u; return [Math.hypot(x - qx, y - qy), qx, qy];
}
function waterAt(x, y, i) {
  for (let j = Math.max(0, i - 160); j < Math.min(R.px.length, i + 160); j += 2) {
    if (!BIOMES[R.pb[j]].water) continue;
    const dx = x - R.px[j], dy = y - R.py[j], c = Math.cos(R.pa[j]), s = Math.sin(R.pa[j]);
    const along = dx * c + dy * s, lat = (-dx * s + dy * c) * R.ps[j], e = R.pw[j] / 2 + S.g.edgeTol;
    if (Math.abs(along) < SP * 1.6 && lat > e + WATER_IN - 0.5 && lat < e + WATER_OUT) return true;
  }
  return false;
}
function riverAt(x, y, margin) { for (const r of R.rivers) if (segDist(x, y, r.x1, r.y1, r.x2, r.y2)[0] < r.w / 2 + margin) return true; return false; }
// frei von Straße, Wasser und Flüssen?
function placeOk(x, y, i, margin) {
  for (let j = Math.max(0, i - 150); j < Math.min(R.px.length, i + 150); j++) if (Math.hypot(R.px[j] - x, R.py[j] - y) < R.pw[j] / 2 + S.g.edgeTol + margin) return false;
  return !riverAt(x, y, margin) && !waterAt(x, y, i);
}
function curvature(i) { const a = Math.max(0, i - 8), b = Math.min(R.px.length - 1, i + 8); return Math.abs(R.pa[b] - R.pa[a]); }
// Deko, Brücken, Beläge, Hindernisse laufen 150 Punkte hinter der Straße her (dann ist ringsum alles bekannt)
function decorate() {
  while (R.decoAt < R.px.length - 160) {
    const i = R.decoAt++, B = BIOMES[R.pb[i]], w = R.pw[i], tol = S.g.edgeTol, dist = i * SP;
    landSegs(i);
    const nf = forkIn(i - 25, i + 25), tun = tunAt(i), nt = !!tun || tunIn(i - 15, i + 15);
    if (R.pff[i] || R.pff[i + 1]) forkAt(i);
    if (tun) mountainAt(i, tun);
    // Brücke über Fluss / Lava / Eis
    if (B.river && dist > 300 && i - R.lastRiver > 350 / SP && !R.pz[i] && curvature(i) < 0.45 && !forkIn(i - 40, i + 40) && !tunIn(i - 40, i + 40) && rnd() < 0.1) tryRiver(i, B);
    // Warnschilder an engen Kurven
    if (R.pt[i] && i % 5 === 0) { const [x, y] = side(i, -R.pt[i] * (w / 2 + tol + 1.6)); addDeco({ i, x, y, t: "chev", a: R.pa[i], d: R.pt[i], s: 1, c: 0 }); }
    // Straßenschäden / Gullis (nur Optik)
    if (B.mark && rnd() < 0.025) { const [x, y] = side(i, (rnd() - .5) * w * .7); addDeco({ i, x, y, t: B.mark, a: R.pa[i] + rnd() * .6, s: .8 + rnd() * .6, c: 0, road: true }); }
    // Deko
    if (i % 2 === 0 && rnd() < 0.62 && !nt) {
      const t = pick(B.deco), sz = SIZE[t] || 1, s = 0.75 + rnd() * 0.5;
      let sd = rnd() < .5 ? -1 : 1, off;
      if (B.water && sd === R.ps[i]) { // Strandseite: nur schmaler Streifen bis zum Wasser
        if (!["umbrella", "towel", "crab", "rock", "people"].includes(t)) sd = -sd;
      }
      if (B.water && sd === R.ps[i]) off = w / 2 + tol + 1 + rnd() * (WATER_IN - 1.5);
      else off = w / 2 + tol + 1.2 + sz * s + rnd() * (t === "house" || t === "field" || t === "people" || t === "stall" ? 8 : 18);
      const [x, y] = side(i, sd * off);
      if (placeOk(x, y, i, sz * s * 0.9 + 0.3)) { const d = { i, x, y, t, s, c: (rnd() * 4) | 0, a: (t === "house" || t === "field" || t === "parked" || t === "towel" || t === "barn" || t === "church" || t === "cabin" || t === "stall" || t === "people") ? R.pa[i] + (rnd() < .5 ? 0 : PI / 2) * (t === "field" ? 1 : 0) : rnd() * TAU }; if (!landBusy(i, sd, off, t)) addDeco(d); }
    }
    // Strommasten mit Leitungen
    if (["wiese", "herbst", "dorf", "wueste"].includes(B.id) && i % 20 === 0 && dist > 40) {
      const sd = R.pb[i] % 2 ? 1 : -1, [x, y] = side(i, sd * (w / 2 + tol + 2.3));
      if (!nearBridge(i, 8) && !nt && placeOk(x, y, i, .7)) { const pv = R.lastPole && i - R.lastPole.i === 20 && R.pb[R.lastPole.i] === R.pb[i] ? R.lastPole : null; const d = { i, x, y, t: "pole", s: 1, c: (rnd() * 5) | 0, a: R.pa[i], p: pv ? [pv.x, pv.y] : null }; addDeco(d); R.lastPole = d; }
      else R.lastPole = null;
    }
    // Boote auf dem Meer
    if (B.water && rnd() < 0.02) { const [x, y] = side(i, R.ps[i] * (w / 2 + tol + WATER_IN + 10 + rnd() * 40)); if (waterAt(x, y, i) && placeOk2(x, y, i, 5)) addDeco({ i, x, y, t: "boat", s: 1, c: (rnd() * 4) | 0, a: R.pa[i] + (rnd() - .5) * 1.2 }); }
    // Beläge auf der Straße (Glatteis, Öl, Sand …)
    if (dist > 150 && i - R.lastSurf > (70 + rnd() * 90) / SP && rnd() < 0.06 && !nearBridge(i, 12) && !nf && !tun) {
      R.lastSurf = i;
      const rx = 2.2 + rnd() * 2.6, ry = 1.4 + rnd() * 1.2, [x, y] = side(i, (rnd() - .5) * 2 * Math.max(0, w / 2 - ry - 0.3));
      R.surf.push({ i, x, y, a: R.pa[i], rx, ry, k: B.surf });
    }
    // Sterne: in Drift-Zonen auf der Ideallinie (außen – innen – außen)
    const zn = R.zones.find(z => z.i === i);
    if (zn && i > R.starEnd) {
      const m = Math.min(9, Math.max(4, Math.floor(zn.n / 5))), row = ++R.rowId;
      for (let k = 0; k < m; k++) { const u = (k + .5) / m, j = zn.i + Math.round(u * zn.n), [x, y] = side(j, -zn.dir * (R.pw[j] / 2 - 2.2) * Math.cos(TAU * u)); R.stars.push({ i: j, x, y, row, got: false }); }
      R.starEnd = zn.i + zn.n; R.lastStar = i;
      // Zuschauer außen an der Kurve (dort, wo das Heck hinschwenkt)
      for (const u of zn.n > 70 ? [.3, .75] : [.5]) { const j = zn.i + Math.round(u * zn.n), sd = -zn.dir, [x, y] = side(j, sd * (R.pw[j] / 2 + tol + 2.4)); if (rnd() < .65 && placeOk(x, y, j, 1.8)) addDeco({ i: j, x, y, t: "crowd", a: R.pa[j], s: 1, c: (rnd() * 8) | 0, n: 6 + ((rnd() * 6) | 0), sd, ex: 0 }); }
    } else if (dist > 150 && i > R.starEnd + 10 && i - R.lastStar > (180 + rnd() * 200) / SP && i - R.lastObs > 20 && !nearZone(i, 30) && !nearBridge(i, 30) && !forkIn(i - 10, i + 40) && rnd() < 0.05) {
      // Schlangenlinie aus Sternen
      const row = ++R.rowId, ph = rnd() * TAU;
      for (let k = 0; k < 7; k++) { const j = i + k * 4, [x, y] = side(j, (R.pw[j] / 2 - 2.2) * Math.sin(ph + k * 0.9)); R.stars.push({ i: j, x, y, row, got: false }); }
      R.starEnd = i + 24; R.lastStar = i;
    }
    // Boost-Felder: hinter Drift-Zonen und ab und zu einfach so
    const afterZone = R.zEnd.has(i - 3);
    if (dist > 150 && i - R.lastPad > 40 && !nearBridge(i, 15) && !nf && i - R.lastObs > 12 && i > R.starEnd - 30 && (afterZone ? rnd() < 0.7 : (curvature(i) < 0.5 && rnd() < 0.012))) {
      const [x, y] = side(i, afterZone ? 0 : (rnd() - .5) * 2 * (w / 2 - 2.2));
      R.pads.push({ i, x, y, a: R.pa[i], hit: false }); R.lastPad = i;
    }
    // Langsamer Verkehr (selten)
    if (dist > 550 && i - R.lastTraffic > (600 + rnd() * 700) / SP && i - R.lastObs > 14 && !nearBridge(i, 24) && !forkIn(i - 10, i + TR_FREE + 10) && rnd() < 0.05) spawnTraffic(i, B);
    // Hindernisse
    const gap = Math.max(45, 130 - dist / 40) / Math.max(0.05, S.g.obstacles) / SP;
    if (S.g.obstacles > 0 && dist > 280 && i - R.lastObs > gap && i - R.lastPad > 14 && i - R.lastBox > 12 && i > R.starEnd + 6 && i > R.trafficEnd && rnd() < 0.06 && !nearZone(i, 14) && !nearBridge(i, 20) && !forkIn(i - 30, i + 40) && !tunIn(i - 20, i + 40)) { R.lastObs = placeObstacle(i, B, w); }
    // Glücks-Kisten (Zufall nur aus dem Hash → Inhalt für alle gleich)
    if (dist > 260 && i - R.lastBox > (230 + hr(i, 200) * 260) / SP && i - R.lastObs > 12 && i - R.lastPad > 8 && i > R.starEnd + 4 && !nearBridge(i, 15) && !nf && curvature(i) < .7 && hr(i, 201) < .05) luckyAt(i, w);
    if (!nt) landAt(i, B, w, tol);
  }
}
// Boote dürfen nicht auf Straße/Fluss liegen, aber sind im Wasser
function placeOk2(x, y, i, m) { for (let j = Math.max(0, i - 150); j < Math.min(R.px.length, i + 150); j++) if (Math.hypot(R.px[j] - x, R.py[j] - y) < R.pw[j] / 2 + S.g.edgeTol + m) return false; return true; }
const nearZone = (i, n) => { for (let j = Math.max(0, i - n); j < Math.min(R.px.length, i + n); j++) if (R.pz[j]) return true; return false; };
const nearBridge = (i, n) => { for (let j = Math.max(0, i - n); j < Math.min(R.px.length, i + n); j++) if (R.pbr[j]) return true; return false; };
function tryRiver(i, B) {
  const L = 34, w = 7 + rnd() * 3, nx = -Math.sin(R.pa[i]), ny = Math.cos(R.pa[i]);
  const x1 = R.px[i] - nx * L, y1 = R.py[i] - ny * L, x2 = R.px[i] + nx * L, y2 = R.py[i] + ny * L;
  for (let j = Math.max(0, i - 150); j < Math.min(R.px.length, i + 150); j++) {
    if (Math.abs(j - i) < 12) continue;
    if (segDist(R.px[j], R.py[j], x1, y1, x2, y2)[0] < R.pw[j] / 2 + S.g.edgeTol + w / 2 + 3) return;
  }
  if (nearZone(i, 25)) return;
  for (let k = R.obs.length - 1; k >= 0 && R.obs[k].i > i - 40; k--) if (R.obs[k].i > i - 25) return;
  for (let k = R.surf.length - 1; k >= 0 && R.surf[k].i > i - 20; k--) if (R.surf[k].i > i - 14) return;
  // Deko, die im Fluss stehen würde, verschwindet
  for (let k = R.deco.length - 1; k >= 0 && R.deco[k].i > i - 80; k--) { const d = R.deco[k]; if (!d.road && segDist(d.x, d.y, x1, y1, x2, y2)[0] < w / 2 + (SIZE[d.t] || 1) * d.s + 1) R.deco.splice(k, 1); }
  for (let k = R.pads.length - 1; k >= 0 && R.pads[k].i > i - 30; k--) if (R.pads[k].i > i - 20) return;
  if (i - R.starEnd < 12 && R.starEnd > 0 && i <= R.starEnd + 12) return;
  const span = Math.ceil((w / 2 + 3) / SP), jump = B.river !== "ice" && rnd() < 0.45 && i - R.lastTraffic > TR_FREE + 30;
  for (let j = i - span; j <= i + span; j++) R.pbr[j] = 1;
  const rv = { i, x1, y1, x2, y2, w, k: B.river, span, ph: rnd() * 10, jump };
  R.rivers.push(rv);
  if (jump) { // Schanze direkt vor dem Ufer
    const ri = i - Math.ceil((w / 2 + 1.2) / SP) - 2;
    R.ramps.push({ i: ri, x: R.px[ri], y: R.py[ri], a: R.pa[ri], river: rv, done: false });
    R.labels.push({ i: ri - 40, text: B.river === "lava" ? "Lava-Sprung!" : "Fluss-Sprung!" });
    R.labels.sort((p, q) => p.i - q.i);
  }
  R.lastRiver = i;
}
function addObs(i, kind, x1, y1, x2, y2, r, soft, a) { R.obs.push({ i, kind, x1, y1, x2, y2, r, soft: !!soft, hit: null, md: 99, done: false, a: a || 0 }); }
function placeObstacle(i, B, w) {
  const r = rnd(), sd = rnd() < .5 ? -1 : 1;
  if (B.work && w >= 9.8 && rnd() < 0.3 && !nearZone(i + 13, 30) && !nearBridge(i + 13, 30) && Math.max(curvature(i + 4), curvature(i + 13), curvature(i + 22)) < .55) return construction(i, sd);
  const hardCircle = kind => { const rad = kind === "rock" ? 0.9 + rnd() * .5 : kind === "hay" ? 1.1 : kind === "snowman" ? .9 : .65; return rad; };
  if (r < 0.16 && w >= 9.5) { // Schanze: drüber springen statt ausweichen
    R.ramps.push({ i, x: R.px[i], y: R.py[i], a: R.pa[i], river: null, done: false });
    for (let k = 0; k < 8; k++) { const j = i + 5 + (k >> 1) * 1, [x, y] = side(j, (k / 7 - .5) * (w - 1.6)); addObs(j, "cone", x, y, x, y, .35, true); }
    return i + 9;
  }
  if (r < 0.4) { // hartes Hindernis an einer Seite, die andere Seite bleibt frei
    const kind = B.hard[(rnd() * B.hard.length) | 0];
    if (kind === "log" || kind === "barrier") {
      const len = Math.min(w * 0.42, w - 6.5), [x1, y1] = side(i, sd * (w / 2 + 0.8)), [x2, y2] = side(i, sd * (w / 2 - len));
      addObs(i, kind, x1, y1, x2, y2, kind === "log" ? .5 : .35);
    } else if (kind === "car") {
      const [x, y] = side(i, sd * (w / 2 - 1.1)), c = Math.cos(R.pa[i]), s = Math.sin(R.pa[i]);
      addObs(i, "car", x - c * 1.3, y - s * 1.3, x + c * 1.3, y + s * 1.3, 1.0, false, R.pa[i]);
    } else { const rad = hardCircle(kind), [x, y] = side(i, sd * (w / 2 - rad * 0.8)); addObs(i, kind, x, y, x, y, rad); }
  } else if (r < 0.62) { // Hütchen-Reihe über eine Hälfte
    const n = 3 + ((rnd() * 2) | 0);
    for (let k = 0; k < n; k++) { const [x, y] = side(i + k, sd * (w / 2 - 0.5 - k * (w / 2 - 0.8) / n)); addObs(i + k, "cone", x, y, x, y, .35, true); }
    return i + n;
  } else if (r < 0.78) { // Slalom mitten auf der Straße
    for (let k = 0; k < 5; k++) { const [x, y] = side(i + k * 7, (k % 2 ? 1 : -1) * 0.9); addObs(i + k * 7, "cone", x, y, x, y, .35, true); }
    return i + 28;
  } else if (r < 0.9 && w >= 11) { // Tor: links und rechts etwas, Mitte frei
    const kind = B.hard.includes("rock") ? "rock" : "barrel";
    for (const s of [-1, 1]) { const rad = hardCircle(kind), [x, y] = side(i, s * (w / 2 - rad * 0.6)); addObs(i, kind, x, y, x, y, rad); }
  } else if (w >= 12.5) { // Hindernis in der Mitte – links oder rechts vorbei
    const kind = B.hard.includes("rock") ? "rock" : B.hard.includes("hay") ? "hay" : "barrel";
    addObs(i, kind, R.px[i], R.py[i], R.px[i], R.py[i], Math.min(1.1, hardCircle(kind)));
  } else { const kind = B.hard.includes("rock") ? "rock" : "barrel", rad = hardCircle(kind), [x, y] = side(i, sd * (w / 2 - rad * 0.8)); addObs(i, kind, x, y, x, y, rad); }
  return i;
}
/* ================= Landschaft: Felder, Alleen, Waldränder, Dorfzeilen, Strand =================
 * Nur Optik. Alles kommt aus einem Hash von (Startwert, Punkt) statt aus rnd() → die Fahrstrecke
 * (Kurven, Hindernisse, Sterne) bleibt exakt gleich, und alle sehen dieselbe Landschaft.
 * Jede Straßenseite wird in Stücke (40–110 Punkte) geteilt; jedes Stück hat eine Art (Feld, Allee, Wald …). */
const hr = (i, k) => hh(i * 131 + k * 7919 + 17, R.sd);
const pickH = (w, h) => { let s = 0; for (const k in w) s += w[k]; let r = h * s; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return Object.keys(w)[0]; };
const LAND = {
  wiese:  { wheat: 3, rapeseed: 2, corn: 1.8, plowed: 1.4, meadow: 2.2, sunflower: .8, allee: 2.6, wild: 1.2 },
  herbst: { stubble: 3, plowed: 2.4, pumpkin: 1.2, corn: 1.2, allee: 2.6, wild: 1 },
  wald:   { forest: 6, clearing: 1 },
  schnee: { snowforest: 4, wild: 1.5 },
  dorf:   { houses: 7, wild: .5 },
  kueste: { dunes: 1 },
  wueste: { scrub: 1 },
};
const FIELDS = { wheat: 1, rapeseed: 1, corn: 1, plowed: 1, meadow: 1, sunflower: 1, stubble: 1, pumpkin: 1 };
const VILLAGES = ["Querbeethausen", "Bad Driftingen", "Oberrutschen", "Unterkurven", "Schleuderbach", "Reifenrode", "Kleinschlittern", "Hinterkurvingen", "Quietschenbrunn", "Bremsenhain", "Gummersheide", "Lenkradingen"];
const edgeOf = i => R.pw[i] / 2 + S.g.edgeTol;
// Abstand zur Mittellinie auf der Innenseite enger Kurven begrenzen (sonst klappt das Band um)
function capOff(i, s, o) {
  const a = Math.max(0, i - 3), b = Math.min(R.px.length - 1, i + 3); if (b <= a) return o;
  const k = (R.pa[b] - R.pa[a]) / ((b - a) * SP);
  return s * k > 0 ? Math.min(o, .85 / Math.abs(k)) : o;
}
// Passt ein Feld dieser Tiefe hin, ohne eine andere Stelle der Straße zu überdecken?
function fieldFits(g, d) {
  for (let j = g.a; j <= g.b; j += 4) {
    const [x, y] = side(j, g.s * capOff(j, g.s, edgeOf(j) + g.g + d));
    for (let m = Math.max(0, j - 160); m < R.px.length; m += 2) if (Math.abs(m - j) > 22 && Math.hypot(R.px[m] - x, R.py[m] - y) < edgeOf(m) + 2) return false;
  }
  return true;
}
function landSegs(i) {
  for (const s of [-1, 1]) {
    if (i < R.segNext[s]) continue;
    const bi = R.pb[i], B = BIOMES[bi], beach = B.water && s === R.ps[i], W = LAND[B.id];
    const k = beach ? "beach" : W ? pickH(W, hr(i, s + 3)) : "none", n = Math.round(40 + hr(i, s + 5) * 70);
    let b = i; while (b < i + n && b < R.px.length - 2 && R.pb[b + 1] === bi && R.ps[b + 1] === R.ps[i]) b++;
    const g = { a: i, b, s, k, bi, g: .8, d: 0, tr: null, gapAt: -1 };
    if (FIELDS[k]) {
      let d = 22 + hr(i, s + 11) * 30;
      while (d > 9 && !fieldFits(g, d)) d *= .6;
      if (d > 9) { g.d = d; if (k !== "meadow" && hr(i, s + 13) < .45 && !tunIn(i - 10, b + 10)) g.tr = { lat: .2 + hr(i, s + 15) * .6, ph: hr(i, s + 17), col: hr(i, s + 19) < .5 ? "#3f9b3a" : "#d9480f" }; }
      else g.k = "wild";
    }
    const gap = 3 + Math.round(hr(i, s + 9) * 4);
    g.gapAt = b + (gap >> 1);
    R.parc.push(g); R.seg[s] = g; R.segNext[s] = b + gap;
  }
}
// Liegt alte Zufalls-Deko an einer Stelle, die jetzt Feld, Garten o. Ä. ist? (Deko wird dann weggelassen)
function landBusy(i, sd, off, t) {
  const id = BIOMES[R.pb[i]].id;
  if (t === "field" && (id === "wiese" || id === "herbst")) return true;
  if (t === "lamp" && id === "dorf") return true;
  const g = R.seg[sd]; if (!g || i < g.a || i > g.b) return false;
  const e = edgeOf(i);
  if (FIELDS[g.k] && g.d) return off > e + g.g - 1.5 && off < e + g.g + g.d + 2;
  if (g.k === "houses") return off < e + 24 && (t === "house" || t === "parked" || t === "stall" || t === "tree" || t === "bush" || t === "flowers" || t === "fountain");
  return false;
}
// Baum (wird gebündelt gezeichnet): k 0 = Laubbaum, 1 = Nadelbaum, 2 = verschneit, 3 = Busch
function landTree(i, s, off, r, p, k, f, ns) {
  const [x, y] = side(i, s * capOff(i, s, off));
  if (placeOk(x, y, i, r * .55)) addDeco({ i, x, y, t: "T", s: r, r, p, k, a: hr(i, off * 10 | 0) * TAU, f: f ? 1 : 0, ns: ns ? 1 : 0 });
}
const leafPal = (id, h) => id === "herbst" ? 4 + ((h * 3) | 0) : (h * 4) | 0;
function landAt(i, B, w, tol) {
  const e = w / 2 + tol, id = B.id, nb = nearBridge(i, 5);
  // Leitpfosten alle 25 m, im Schnee orange Schneestangen
  if ((id === "wiese" || id === "herbst" || id === "wald") && i % 17 === 0 && !nb) for (const s of [-1, 1]) { const [x, y] = side(i, s * (w / 2 + 1.05)); addDeco({ i, x, y, t: "post", a: R.pa[i], s: 1, c: s }); }
  if (id === "schnee" && i % 11 === 0 && !nb) for (const s of [-1, 1]) { const [x, y] = side(i, s * (w / 2 + 1.2)); addDeco({ i, x, y, t: "spole", a: R.pa[i], s: 1, c: 0 }); }
  // Teernähte und Flickstellen im Asphalt
  if ((id === "wiese" || id === "herbst" || id === "dorf" || id === "wald") && hr(i, 1) < .025) { const [x, y] = side(i, (hr(i, 2) - .5) * w * .6); addDeco({ i, x, y, t: "tar", a: R.pa[i], s: 2 + hr(i, 3) * 5, c: (hr(i, 4) * 9) | 0, road: true }); }
  // Dorf: Ortsschild rein/raus, Laternen am Gehweg, Bushaltestelle
  if (id === "dorf") {
    if (i > 0 && R.pb[i - 1] !== R.pb[i]) { R.village = VILLAGES[(hr(i, 5) * VILLAGES.length) | 0]; const j = Math.min(R.px.length - 1, i + 4), [x, y] = side(j, edgeOf(j) + 1.6); addDeco({ i: j, x, y, t: "sign", a: R.pa[j], s: 1, c: 0, n: R.village }); }
    if (R.pb[i + 1] !== R.pb[i] && i > 6) { const j = i - 4, [x, y] = side(j, edgeOf(j) + 1.6); addDeco({ i: j, x, y, t: "sign", a: R.pa[j], s: 1, c: 1, n: R.village || VILLAGES[0] }); }
    if (i % 14 === 0 && !nb) { const s = (i / 14) % 2 ? 1 : -1, [x, y] = side(i, s * (w / 2 + tol - .35)); addDeco({ i, x, y, t: "slamp", a: R.pa[i], s: 1, c: s }); }
    if (i % 60 === 30 && hr(i, 6) < .6 && !nb) { const s = hr(i, 7) < .5 ? 1 : -1, [x, y] = side(i, s * (w / 2 + .15)); addDeco({ i, x, y, t: "bus", a: R.pa[i], s: 1, c: s }); }
  }
  for (const s of [-1, 1]) {
    const g = R.seg[s]; if (!g) continue;
    if (i === g.gapAt && (id === "wiese" || id === "herbst") && (FIELDS[g.k] || g.k === "allee")) {
      const h = hr(i, s + 31);
      if (FIELDS[g.k] && h < .5) { const [x, y] = side(i, s * (e + .5)); addDeco({ i, x, y, t: "weg", a: R.pa[i], s: 1, c: s, len: Math.max(4, capOff(i, s, e + g.d + 5) - e) }); }
      else for (let q = 0; q < 7; q++) landTree(i, s, e + 2.2 + q * 2.4 + hr(i, q + 40), 1.1 + hr(i, q + 50) * .7, leafPal(id, hr(i, q + 60)), 3);
    }
    if (i < g.a || i > g.b) continue;
    const u = i - g.a, h1 = hr(i, s * 3 + 21), h2 = hr(i, s * 3 + 22), h3 = hr(i, s * 3 + 23);
    switch (g.k) {
      case "allee": if (u % 7 === 3) landTree(i, s, e + 3.1 + h1 * .5, 2.6 + h2 * .9, leafPal(id, h3), 0, id === "wiese" && h3 < .15); break;
      case "forest": case "snowforest": case "clearing":
        if (i % 3 === (s > 0 ? 0 : 1)) for (let q = 0; q < 3; q++) {
          const hq = hr(i, s * 10 + q), fir = g.k === "snowforest" ? (hq < .8 ? 2 : 1) : hq < .68 ? 1 : 0;
          if ((g.k === "clearing" && (q < 1 || hq < .5)) || hr(i, s * 10 + q + 9) < .18) continue;
          landTree(i, s, e + 2.9 + q * 5 + hq * 2.2, (fir ? 2.8 : 3.1) + hr(i, s * 10 + q + 5) * 1.3, fir === 2 ? 11 : fir ? 9 + ((hq * 20) | 0) % 2 : (hq * 4) | 0, fir, false, q > 0);
        }
        if (g.k === "clearing" && u === 6) { const [x, y] = side(i, s * (e + 3)); addDeco({ i, x, y, t: "holz", a: R.pa[i], s: 1, c: s }); }
        break;
      case "houses":
        if (u % 11 === 4) {
          const [x, y] = side(i, s * e), ca = Math.cos(R.pa[i]), sa = Math.sin(R.pa[i]);
          const lotOk = curvature(i) < .6 && [[-7.5, 1.5], [7.5, 1.5], [-7.5, 21], [7.5, 21], [0, 21], [0, 10]].every(([u2, v2]) => placeOk(x + ca * u2 - sa * s * v2, y + sa * u2 + ca * s * v2, i, .3));
          if (lotOk) {
            addDeco({ i, x, y, t: "home", a: R.pa[i], s: 1, c: s, v: (h1 * 1e7) | 0 });
            landTree(i, s, e + 19 + h2 * 3, 2.3 + h3, (h3 * 4) | 0, h3 < .25 ? 1 : 0, h3 > .7);
          }
        }
        break;
      case "scrub":
        if (i % 3 === 0 && h1 < .45) landTree(i, s, e + 1.6 + h2 * 16, .8 + h3 * .7, 7, 3);
        if (u % 26 === 13) for (let q = 0; q < 4; q++) { const [x, y] = side(i + q * 2, s * capOff(i, s, e + 4 + hr(i, q + 70) * 6)); if (placeOk(x, y, i, 1.4)) addDeco({ i: i + q * 2, x, y, t: "rock", a: hr(i, q + 80) * TAU, s: .7 + hr(i, q + 90) * .9, c: 0 }); }
        break;
      case "dunes":
        if (i % 3 === 0) { const [x, y] = side(i, s * capOff(i, s, e + 1.4 + h1 * 12)); if (placeOk(x, y, i, .8)) addDeco({ i, x, y, t: "hafer", a: h2 * TAU, s: .8 + h3 * .6, c: 0 }); }
        if (u % 24 === 12 && h2 < .7) { const [x, y] = side(i, s * (e + 3 + h3 * 4)); addDeco({ i, x, y, t: "sfence", a: R.pa[i], s: 1, c: s }); }
        break;
      case "beach":
        if (u % 5 === 2 && h1 < .55) { const [x, y] = side(i, s * (e + 1.5 + h2 * 1.4)); if (placeOk(x, y, i, .5)) addDeco({ i, x, y, t: "korb", a: R.pa[i] + (h3 - .5) * .5, s: 1, c: s, v: (h3 * 8) | 0 }); }
        if (u % 30 === 14 && !nb) { const [x, y] = side(i, s * (e + 2.4)); addDeco({ i, x, y, t: "buhne", a: R.pa[i], s: 1, c: s }); }
        break;
    }
    if (FIELDS[g.k] && g.d) {
      const inF = o => s * capOff(i, s, e + g.g + 2 + o * (g.d - 4));
      if (g.k === "meadow" && u % 6 === 0 && h1 < .5) { const [x, y] = side(i, inF(h2)); addDeco({ i, x, y, t: h3 < .6 ? "cow" : "sheep", a: h3 * 20, s: .9 + h1 * .4, c: 0 }); }
      if (g.k === "stubble" && u % 5 === 0 && h1 < .4) { const [x, y] = side(i, inF(h2)); addDeco({ i, x, y, t: "hay", a: 0, s: .9 + h3 * .3, c: 0 }); }
      if (u === 9 && h3 < .22 && g.k !== "meadow") { const [x, y] = side(i, s * (e + g.g - .2)); addDeco({ i, x, y, t: "hochsitz", a: R.pa[i], s: 1, c: s }); }
    }
  }
}

/* ================= Langsamer Verkehr ================= */
// v = Wunschtempo (m/s), L/W = Maße, cw = Breite für Zusammenstoß (z. B. Schneeschild), tr = Anhänger
const TRAF = {
  tractor:  { name: "Traktor",      v: 7.5, L: 3.8, W: 2.0, cw: 2.6, trL: 4.2, trW: 2.3, cols: ["#3f9b3a", "#d9412b", "#2f6fbf"] },
  sedan:    { name: "Auto",         v: 13,  L: 4.3, W: 1.9, cols: ["#c92a2a", "#e9ecef", "#343a40", "#1971c2", "#e67700", "#5c940d"] },
  pickup:   { name: "Pick-up",      v: 12.5, L: 5.0, W: 2.0, cols: ["#8d5524", "#c92a2a", "#495057", "#d8cfb8"] },
  van:      { name: "Lieferwagen",  v: 12,  L: 5.0, W: 2.05, cols: ["#f1f3f5", "#ffd43b", "#74c0fc"] },
  camper:   { name: "Wohnmobil",    v: 11,  L: 6.2, W: 2.3, cols: ["#1c7ed6", "#2b8a3e", "#e8590c"] },
  truck:    { name: "Lkw",          v: 11,  L: 8.5, W: 2.5, cols: ["#e03131", "#1971c2", "#2f9e44", "#f08c00"] },
  logtruck: { name: "Holzlaster",   v: 10,  L: 8.5, W: 2.4, cols: ["#c92a2a", "#2b8a3e", "#364fc7"] },
  plow:     { name: "Schneepflug",  v: 9,   L: 6.5, W: 2.5, cw: 3.3, cols: ["#f08c00"] },
  dumper:   { name: "Muldenkipper", v: 9,   L: 6.8, W: 3.0, cols: ["#fab005"] },
};
const TRAFFIC = { wiese: ["tractor", "tractor", "sedan", "truck", "van"], wald: ["logtruck", "logtruck", "pickup", "sedan"], wueste: ["pickup", "truck", "camper", "sedan"],
  kueste: ["camper", "camper", "van", "sedan"], schnee: ["plow", "plow", "sedan", "pickup"], dorf: ["van", "sedan", "sedan", "tractor"],
  herbst: ["tractor", "tractor", "sedan", "logtruck"], vulkan: ["dumper", "dumper", "pickup"] };
const TR_FREE = 150;   // so viele Punkte hinter einem Fahrzeug: keine Hindernisse, keine Sprung-Flüsse
function spawnTraffic(i, B) {
  const list = TRAFFIC[B.id], kind = list[(rnd() * list.length) | 0], K = TRAF[kind];
  const o = { i, s: i, lat: 0, latV: 0, v: K.v, kind, col: K.cols[(rnd() * K.cols.length) | 0], seed: (rnd() * 1000) | 0,
              active: false, passed: false, gone: false, md: 99, blink: 0, x: 0, y: 0, a: 0, tx: 0, ty: 0, ta: 0, fade: 1 };
  o.lat = laneOf(o, i); trafficPose(o);
  R.traffic.push(o); R.lastTraffic = i; R.trafficEnd = i + TR_FREE;
}
// rechte Spur (Rechtsverkehr), nie über den Rand hinaus
function laneOf(o, j) { const K = TRAF[o.kind], w = R.pw[j]; return Math.max(0, Math.min(w * .24, w / 2 - (K.cw || K.W) / 2 - .35)); }
function posAt(s, lat) {
  const j = clamp(s | 0, 0, R.px.length - 2), u = clamp(s - j, 0, 1), a = R.pa[j] + angDiff(R.pa[j], R.pa[j + 1]) * u;
  return [R.px[j] + (R.px[j + 1] - R.px[j]) * u - Math.sin(a) * lat, R.py[j] + (R.py[j + 1] - R.py[j]) * u + Math.cos(a) * lat, a];
}
const trailerGap = K => (K.L / 2 + .8 + K.trL / 2) / SP;
function trafficPose(o) {
  const K = TRAF[o.kind]; [o.x, o.y, o.a] = posAt(o.s, o.lat);
  o.a += Math.atan2(o.latV, Math.max(2, o.v));
  if (K.trL) [o.tx, o.ty, o.ta] = posAt(o.s - trailerGap(K), o.lat);
}
const latAt = (x, y, j) => -(x - R.px[j]) * Math.sin(R.pa[j]) + (y - R.py[j]) * Math.cos(R.pa[j]);
function trafficStep(dt) {
  const c = car, want0 = Math.min(S.g.maxSpeed, S.g.startSpeed + S.g.speedGain * t);
  for (const o of R.traffic) {
    if (o.gone) continue;
    if (!o.active) { if (c.ci > o.i - 75) { o.active = true; o.v = Math.min(TRAF[o.kind].v, want0 * .6); } else continue; }
    if (o.s < c.ci - 130) { o.gone = true; continue; }
    const K = TRAF[o.kind], half = (K.cw || K.W) / 2;
    if (o.stop) o.v = Math.max(0, o.v - 8 * dt);
    o.s = Math.min(R.px.length - 3, o.s + o.v * dt / SP);
    if (o.s > o.i + TR_FREE - 15) o.fade -= dt * .8;      // biegt ab (sehr selten: wenn man ewig hinterherfährt)
    if (o.fade <= 0) { o.gone = true; continue; }
    // Spur: rechts; Hindernissen voraus ausweichen
    const j = o.s | 0, right = laneOf(o, j);
    let want = right;
    const blocked = lat => {
      for (let k = Math.max(0, lowerBound(R.obs, j - 3)); k < R.obs.length && R.obs[k].i < j + 24; k++) {
        const q = R.obs[k]; if (q.soft || q.hit) continue;
        const l1 = latAt(q.x1, q.y1, q.i), l2 = latAt(q.x2, q.y2, q.i);
        if (Math.max(l1, l2) + q.r > lat - half - .4 && Math.min(l1, l2) - q.r < lat + half + .4) return true;
      }
      return false;
    };
    if (blocked(right)) want = !blocked(-right) ? -right : !blocked(0) ? 0 : right;
    const dl = clamp(want - o.lat, -1.6 * dt, 1.6 * dt);
    o.lat += dl; o.latV += (dl / Math.max(dt, 1e-4) - o.latV) * Math.min(1, 6 * dt);
    o.blink = Math.abs(want - o.lat) > .25 ? Math.sign(want - o.lat) : 0;
    trafficPose(o);
    // Hütchen werden einfach umgefahren
    for (let k = Math.max(0, lowerBound(R.obs, j - 4)); k < R.obs.length && R.obs[k].i < j + 6; k++) {
      const q = R.obs[k]; if (!q.soft || q.hit) continue;
      if (Math.hypot(q.x1 - o.x, q.y1 - o.y) < K.L / 2 + .3) q.hit = { vx: Math.cos(o.a) * (o.v + 4) + (Math.random() - .5) * 4, vy: Math.sin(o.a) * (o.v + 4) + (Math.random() - .5) * 4, rot: q.a, vr: (Math.random() - .5) * 14, t: 3 };
    }
    // Abgas, Schneegestöber
    if (S.fx && parts.length < 180 && Math.abs(o.s - c.ci) < 60) {
      if (o.kind === "plow" && Math.random() < .5) { const [x, y] = posAt(o.s + (K.L / 2 + .5) / SP, o.lat + 1.6); parts.push({ x, y, vx: -Math.sin(o.a) * 5 + (Math.random() - .5) * 2, vy: Math.cos(o.a) * 5 + (Math.random() - .5) * 2, life: 1, r: .4 + Math.random() * .3, k: "dust", col: "#ffffff" }); }
    }
  }
}
// Zusammenstoß + Überhol-Bonus (Auto = 3 Kreise, Fahrzeug = Kapsel)
function trafficHits(C, cr) {
  const c = car, fx = Math.cos(c.a), fy = Math.sin(c.a);
  for (const o of R.traffic) {
    if (!o.active || o.gone || Math.abs(o.s - c.ci) > 24) continue;
    const K = TRAF[o.kind], half = (K.cw || K.W) / 2;
    const bodies = [[o.x, o.y, o.a, K.L, half]]; if (K.trL) bodies.push([o.tx, o.ty, o.ta, K.trL, K.trW / 2]);
    for (const [x, y, a, L, hw] of bodies) {
      const ex = Math.cos(a) * Math.max(0, L / 2 - hw), ey = Math.sin(a) * Math.max(0, L / 2 - hw);
      for (const kk of [-0.3, 0, 0.3]) {
        const qx = c.x + fx * C.len * kk * c.size, qy = c.y + fy * C.len * kk * c.size, [d, ox, oy] = segDist(qx, qy, x - ex, y - ey, x + ex, y + ey);
        if (st === "run") o.md = Math.min(o.md, d - hw - cr);
        if (d >= hw + cr || st !== "run" || c.air) continue;
        if (S.practice || shieldHit()) {
          const nx = (qx - ox) / (d || 1), ny = (qy - oy) / (d || 1), push = hw + cr - d;
          c.x += nx * push; c.y += ny * push;
          const vn = c.vx * nx + c.vy * ny; if (vn < 0) { c.vx -= nx * vn * 1.6; c.vy -= ny * vn * 1.6; }
          c.vx *= .85; c.vy *= .85; shake = .3; o.md = 99; if (c.scrapeCool <= 0) { sfx("scrape"); c.scrapeCool = .35; } if (c.drifting || c.chainT > 0) endDrift("scrape");
        } else { o.stop = true; sfx("honk", 1); crash(K.name); return; }
        break;
      }
    }
    if (st === "run" && !o.passed && c.ci > o.s + (K.L / 2) / SP + 1) {
      o.passed = true;
      const near = o.md < 1.2, b = gain((near ? 150 : 50) + (c.drifting ? 100 : 0)); runCoins += near ? 4 : 2;
      floatText(o.x, o.y, "+" + b, near ? "#ffd43b" : "#ffffff");
      popup(c.drifting ? "Drift-Überholer!" : near ? "Knapp überholt!" : "Überholt", "+" + b);
      if (near) sfx("honk", o.kind === "tractor" ? 0 : 1); else sfx("near");
    }
  }
}
function drawTraffic(o) {
  const K = TRAF[o.kind];
  if (o.fade < 1) ctx.globalAlpha = Math.max(0, o.fade);
  if (K.trL) box(o.tx, o.ty, o.ta, () => drawTrailer(K.trL, K.trW, o));
  box(o.x, o.y, o.a, () => drawVehicle(o.kind, K.L, K.W, o.col, null, 0, !!o.stop, o));
  ctx.globalAlpha = 1;
}

/* ================= Baustelle: Schräge + Bakenreihe sperren eine Seite ================= */
function construction(i, sd) {
  const n = 26, taper = 7, mid = i + 13;
  const [sx, sy] = side(i - 16, sd * (R.pw[i - 16] / 2 + S.g.edgeTol + 1.5));
  addDeco({ i, x: sx, y: sy, t: "worksign", a: R.pa[i - 16], s: 1, c: 0, d: sd });
  R.labels.push({ i: i - 45, text: "Baustelle!" }); R.labels.sort((p, q) => p.i - q.i);
  let prev = null;
  for (let k = 0; k <= n; k++) {
    const j = i + k, wj = R.pw[j], full = Math.min(.4 * wj, wj - 6.2), cw = full * Math.min(1, k / taper, (n - k) / 3);
    const [x, y] = side(j, sd * (wj / 2 - cw)), [ex, ey] = side(j, sd * (wj / 2 + S.g.edgeTol));
    if (prev) R.obs.push({ i: j, kind: "bake", x1: prev[0], y1: prev[1], x2: x, y2: y, r: .25, soft: false, hit: null, md: 99, done: false, a: 0, ex1: prev[2], ey1: prev[3], ex2: ex, ey2: ey, k });
    if (j === mid) { const [dx, dy] = side(j, sd * (wj / 2 - cw * .5)); addObs(j, "digger", dx, dy, dx, dy, Math.min(1.2, cw * .3), false, R.pa[j] + sd * .6); }
    prev = [x, y, ex, ey];
  }
  return i + n;
}
// Deko sortiert nach i einfügen (Zuschauer liegen weiter vorn als der aktuelle Punkt)
function addDeco(d) { const D = R.deco; if (!D.length || D[D.length - 1].i <= d.i) D.push(d); else D.splice(lowerBound(D, d.i + 1), 0, d); }

// erster Eintrag mit .i >= i (Listen sind nach i sortiert, bis auf kleine Ausreißer)
function lowerBound(arr, i) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].i < i) lo = m + 1; else hi = m; } return lo; }

/* ================= Ton (Web Audio, erst nach dem ersten Tippen) ================= */
const AU = { a: null };
function audioInit() {
  if (AU.a) { if (S.sound) audioWake(AU.a, true); return; }
  try {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const a = new A(), m = a.createGain(); m.gain.value = 0.55; m.connect(a.destination);
    const noise = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = noise.getChannelData(0); for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
    const loopNoise = () => { const s = a.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };
    const o1 = a.createOscillator(), o2 = a.createOscillator(), ef = a.createBiquadFilter(), eg = a.createGain();
    o1.type = "sawtooth"; o2.type = "square"; ef.type = "lowpass"; ef.Q.value = 2; eg.gain.value = 0;
    o1.connect(ef); o2.connect(ef); ef.connect(eg); eg.connect(m); o1.start(); o2.start();
    const tf = a.createBiquadFilter(), tg = a.createGain(); tf.type = "bandpass"; tf.Q.value = 4; tf.frequency.value = 1100; tg.gain.value = 0; loopNoise().connect(tf); tf.connect(tg); tg.connect(m);
    const gf = a.createBiquadFilter(), gg = a.createGain(); gf.type = "lowpass"; gf.frequency.value = 380; gg.gain.value = 0; loopNoise().connect(gf); gf.connect(gg); gg.connect(m);
    Object.assign(AU, { a, m, o1, o2, ef, eg, tf, tg, gg, noise }); audioWake(a, true);
  } catch (e) { AU.a = null; }
}
function audioFrame() {
  if (!AU.a) return;
  if (S.sound && st === "run" && !document.hidden) audioWake(AU.a); // sonst schläft der Ausgang nach kurzer Zeit ein
  if (AU.a.state !== "running") return;
  const T = AU.a.currentTime, on = S.sound && (st === "run") && !document.hidden, c = car, spd = Math.hypot(c.vx, c.vy);
  const set = (p, v, k) => p.setTargetAtTime(v, T, k || 0.06);
  const rpm = 38 + spd * 2.4 + (c.drifting ? 14 : 0);
  set(AU.o1.frequency, rpm); set(AU.o2.frequency, rpm * 0.502);
  set(AU.ef.frequency, 260 + spd * 22 + (c.drifting ? 300 : 0));
  set(AU.eg.gain, on ? 0.05 + spd * 0.0012 : 0, 0.1);
  const sl = c.drifting ? c.sl : c.slipAbs;
  set(AU.tg.gain, on && sl > 0.12 && spd > 6 ? Math.min(0.16, (sl - 0.08) * 0.32) * (c.surf ? 0.6 : 1) : 0, 0.05);
  set(AU.tf.frequency, 900 + sl * 600 + spd * 6);
  set(AU.gg.gain, on && (c.verge || (c.surf && c.surf.drag < 1)) ? 0.22 : 0, 0.05);
}
function sfx(kind, n) {
  if (!AU.a || !S.sound || !audioWake(AU.a)) return;
  const a = AU.a, T = a.currentTime;
  const burst = (dur, type, f, vol) => { const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(); s.buffer = AU.noise; fl.type = type; fl.frequency.value = f; g.gain.setValueAtTime(vol, T); g.gain.exponentialRampToValueAtTime(0.001, T + dur); s.connect(fl); fl.connect(g); g.connect(AU.m); s.start(T); s.stop(T + dur); };
  const tone = (f1, f2, dur, type, vol, at) => { const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f1, T + at); o.frequency.exponentialRampToValueAtTime(f2, T + at + dur); g.gain.setValueAtTime(0.0001, T); g.gain.setValueAtTime(vol, T + at); g.gain.exponentialRampToValueAtTime(0.001, T + at + dur); o.connect(g); g.connect(AU.m); o.start(T + at); o.stop(T + at + dur + .02); };
  if (kind === "crash") { burst(0.7, "lowpass", 900, 0.9); tone(120, 35, 0.5, "sine", 0.7, 0); }
  if (kind === "scrape") { burst(0.25, "highpass", 2400, 0.35); }
  if (kind === "cone") { tone(700, 300, 0.08, "square", 0.12, 0); }
  if (kind === "bonus") { tone(660, 660, .08, "sine", .18, 0); tone(880, 880, .08, "sine", .18, .08); tone(1320, 1320, .14, "sine", .18, .16); }
  if (kind === "near") { tone(500, 1200, .12, "triangle", .12, 0); }
  if (kind === "boost") { burst(0.6, "bandpass", 1400, 0.4); tone(180, 520, 0.5, "sawtooth", 0.08, 0); }
  if (kind === "turbo") { burst(0.35, "bandpass", 1800, 0.25); tone(240, 480, 0.3, "triangle", 0.08, 0); }
  if (kind === "jump") { tone(200, 420, 0.25, "triangle", 0.1, 0); }
  if (kind === "land") { burst(0.25, "lowpass", 500, 0.6); tone(90, 50, 0.2, "sine", 0.4, 0); }
  if (kind === "fire") { burst(0.8, "bandpass", 700, 0.5); tone(150, 600, 0.6, "sawtooth", 0.07, 0); tone(300, 1200, 0.5, "triangle", 0.06, .1); }
  if (kind === "honk") { const f = n ? 392 : 233; tone(f, f, .22, "square", .07, 0); tone(f * 1.26, f * 1.26, .22, "square", .05, 0); if (n) { tone(f, f, .16, "square", .07, .28); tone(f * 1.26, f * 1.26, .16, "square", .05, .28); } }
  if (kind === "lucky") { [523, 659, 784, 1047, 1319].forEach((f, k) => tone(f, f, .09, "square", .07, k * .055)); burst(.3, "highpass", 3000, .15); }
  if (kind === "bad") { tone(420, 140, .45, "sawtooth", .08, 0); tone(300, 100, .45, "triangle", .1, .05); }
  if (kind === "shield") { tone(1600, 800, .25, "sine", .14, 0); tone(2400, 1200, .3, "sine", .07, .04); burst(.2, "highpass", 4000, .2); }
  if (kind === "tunnel") { burst(1.1, "lowpass", 260, .5); }
  if (kind === "star") { const f = 880 * Math.pow(2, Math.min(12, (n || 1) - 1) / 12); tone(f, f, 0.09, "sine", 0.14, 0); tone(f * 1.5, f * 1.5, 0.1, "sine", 0.08, 0.05); }
}

/* ================= Auto und Spielablauf ================= */
let car, st = "idle", t = 0, score = 0, crashT = 0, shake = 0, lastBiome = 0, crashKmh = 0, time = 0;
let skids = [], parts = [], lastWheels = null;
const keys = { l: false, r: false }, ptrs = new Map();
let runSeed = 1, runCoins = 0, overAt = 0, startAtMs = 0, training = false;
function reset() {
  newRoad(runSeed);
  runCoins = 0; dayPhase = 0; N = 0;
  const C = S.cars[S.car];
  car = { x: 0, y: -8, a: -PI / 2, vx: 0, vy: -S.g.startSpeed, steer: 0, grip: C.grip, drifting: false, dDir: 0, sl: 0, slipAbs: 0, hold: 0, holdDir: 0,
          neutralT: 0, ci: 0, dPts: 0, cT: 0, chainT: 0, zoneHit: false, verge: false, surf: null, scrapeCool: 0, vis: 0,
          kCur: 0, kMeas: 0, pv: -PI / 2, dT: 0, boostT: 0, boostAmt: 0, air: 0, airMax: 1, starStreak: 0, starT: 0,
          fx: { magnet: 0, shield: 0, x2: 0, mini: 0, soap: 0, fog: 0, grace: 0 }, size: 1, inTun: false };
  t = 0; score = 0; skids = []; parts = []; lastWheels = null; crashT = 0; lastBiome = 0; fts = []; rings = []; flash = 0;
  cam.a = -PI / 2; cam.x = 0; cam.y = -8; cam.s = 0;
}
function input() { let l = keys.l, r = keys.r; for (const v of ptrs.values()) { if (v < 0) l = true; else r = true; } return (r ? 1 : 0) - (l ? 1 : 0); }
function surfaceAt(x, y, ci) {
  for (let k = Math.max(0, lowerBound(R.surf, ci - 8)); k < R.surf.length && R.surf[k].i <= ci + 8; k++) {
    const s = R.surf[k], dx = x - s.x, dy = y - s.y, c = Math.cos(s.a), n = Math.sin(s.a);
    const lx = (dx * c + dy * n) / s.rx, ly = (-dx * n + dy * c) / s.ry;
    if (lx * lx + ly * ly < 1) return SURF[s.k];
  }
  return null;
}
const mult = () => Math.min(5, 1 + Math.floor(car.cT / 1.5));
// Punkte gutschreiben (mit „Doppelte Punkte“) → gibt den tatsächlichen Wert zurück
function gain(b) { const v = car.fx.x2 > 0 ? b * 2 : b; score += v; return v; }
// Schutzschild: fängt einen Aufprall ab, danach kurz unverwundbar
function shieldHit() {
  const f = car.fx; if (f.grace > 0) return true;
  if (f.shield <= 0 || st !== "run") return false;
  f.shield = 0; f.grace = 1.2; popup("🛡️ Gerettet!", "Schild ist weg"); sfx("shield"); shake = Math.max(shake, .35);
  ring(car.x, car.y, 7, "#74c0fc", .8); return true;
}
function takeLucky(b) {
  const c = car, L = LUCKY[b.k];
  if (L.t) c.fx[b.k] = L.t;
  let sub = L.sub;
  if (b.k === "turbo") { boost(2.6, .45); sfx("boost"); }
  if (b.k === "hop") { c.airMax = c.air = .9; if (c.drifting) endDrift("ok"); sfx("jump"); }
  if (b.k === "bonus") { const v = gain(300); sub = "+" + v; floatText(b.x, b.y, "+" + v, "#ffd43b"); }
  popup(L.ic + " " + L.name, sub); sfx(L.bad ? "bad" : "lucky");
  ring(b.x, b.y, 8, L.bad ? "#b197fc" : "#ffd43b", .7); ring(b.x, b.y, 4, "#ffffff", .4);
  const CC = ["#ffd43b", "#ff6b6b", "#4dabf7", "#69db7c", "#f783ac", "#ffa94d"];
  for (let q = 0; q < 22; q++) parts.push({ x: b.x, y: b.y, vx: c.vx * .4 + (Math.random() - .5) * 16, vy: c.vy * .4 + (Math.random() - .5) * 16, life: 1, r: .18, k: "debris", col: L.bad ? "#d0bfff" : CC[q % 6], rot: Math.random() * 6, vr: (Math.random() - .5) * 20 });
}

function physics(dt) {
  const C = S.cars[S.car], g = S.g, c = car, B = BIOMES[R.pb[c.ci]];
  const inp = st === "run" ? input() : 0;
  if (inp !== 0 && inp === c.holdDir) c.hold += dt; else { c.hold = 0; c.holdDir = inp; }
  const sr = inp === 0 ? g.steerRate * 1.3 : g.steerRate;
  c.steer += clamp(inp - c.steer, -sr * dt, sr * dt);
  c.surf = c.air ? null : surfaceAt(c.x, c.y, c.ci);
  if (st === "run") { const f = c.fx; for (const k in f) if (f[k] > 0) f[k] = Math.max(0, f[k] - dt); }
  c.size += ((c.fx.mini > 0 ? .6 : 1) - c.size) * Math.min(1, 6 * dt);
  const gripMul = B.grip * (c.surf ? c.surf.grip : 1) * (c.fx.soap > 0 ? .45 : 1);
  let spd = Math.hypot(c.vx, c.vy);
  let target = Math.min(g.maxSpeed, g.startSpeed + g.speedGain * t);
  if (st === "crash") target = 0;
  if (c.surf) target *= c.surf.drag;
  if (c.verge) target *= 0.94;
  // Schub (Boost-Feld oder Turbo nach dem Drift)
  let engine = st === "crash" ? 2.5 : g.engine;
  if (c.boostT > 0 && st === "run") { c.boostT -= dt; target *= 1 + c.boostAmt; engine = 3.5; if (c.boostT <= 0) c.boostAmt = 0; }
  const vdir = spd > 1 ? Math.atan2(c.vy, c.vx) : c.a;

  // Drift beginnen
  if (!c.drifting && !c.air && st === "run" && inp !== 0 && c.hold > C.driftDelay && spd > 9) {
    c.drifting = true; c.dDir = inp; c.neutralT = 0; c.dT = 0;
    c.sl = Math.max(0, angDiff(vdir, c.a) * inp);
    c.kCur = c.kMeas;                         // Kurve geht nahtlos weiter
    if (c.chainT > 0) c.chainT = 0; else { c.dPts = 0; c.cT = 0; }
  }

  if (c.air > 0) {
    // In der Luft: keine Haftung, nur ein bisschen Drehen
    c.air -= dt;
    c.a += c.steer * 0.7 * dt;
    c.vx *= 1 - 0.04 * dt; c.vy *= 1 - 0.04 * dt;
    if (c.air <= 0) land();
  } else if (c.drifting) {
    // Drift: Fahrtrichtung dreht auf einem Kreis, das Heck steht quer dazu.
    // Krümmung und Driftwinkel gleiten weich zu ihren Zielwerten (kein Ruckeln beim Umgreifen).
    const mode = inp === c.dDir ? 1 : inp === 0 ? 0 : -1;
    if (mode === 1) c.neutralT = 0; else c.neutralT += dt;
    const hangOver = mode === 0 && c.neutralT > C.hang;
    const kT = mode === 1 ? c.dDir / C.driftR : mode === 0 && !hangOver ? c.dDir / C.driftRn : 0;
    c.kCur += (kT - c.kCur) * (1 - Math.exp(-g.kRate * dt));
    const th = vdir + c.kCur * spd * Math.sqrt(gripMul) * dt;
    const slT = (mode === 1 ? C.slip : mode === 0 && !hangOver ? C.slip * 0.7 : 0) * DEG * (c.surf && c.surf.grip < .6 ? 1.25 : 1);
    const rate = slT > c.sl ? C.slipRate : mode === -1 ? C.recover * 1.5 : C.recover;
    c.sl += (slT - c.sl) * (1 - Math.exp(-rate * dt));
    spd += (target * (1 - g.driftLoss) - spd) * (1 - Math.exp(-engine * dt));
    spd *= 1 - (1 - g.driftKeep) * c.sl * 0.8 * dt;
    c.vx = Math.cos(th) * spd; c.vy = Math.sin(th) * spd;
    c.a = th + c.dDir * c.sl;
    c.dT += dt;
    if (st === "run" && c.sl > 0.15) { const z = R.pz[c.ci] ? 2 : 1; c.dPts += spd * c.sl * dt * 3 * z * (c.fire ? 1.5 : 1); c.cT += dt; c.zoneHit = z > 1; } else c.zoneHit = false;
    if ((mode !== 1 && (mode === -1 || hangOver) && c.sl < 0.05) || spd < 7) endDrift("ok");
  } else {
    // Normal fahren: Seitenhaftung
    let fx = Math.cos(c.a), fy = Math.sin(c.a), rx = -fy, ry = fx;
    let vf = c.vx * fx + c.vy * fy, vl = c.vx * rx + c.vy * ry;
    c.grip += (C.grip * gripMul - c.grip) * (1 - Math.exp(-C.recover * dt));
    vf += (target - vf) * (1 - Math.exp(-engine * dt));
    const sBefore = Math.hypot(vf, vl);
    vl *= Math.exp(-c.grip * dt);
    c.vx = fx * vf + rx * vl; c.vy = fy * vf + ry * vl;
    if (st === "run") { const sA = Math.hypot(c.vx, c.vy); if (sA > 0.1) { const kk = (sA + (sBefore - sA) * 0.6) / sA; c.vx *= kk; c.vy *= kk; } }
    const w = c.steer * C.turn * Math.min(1, spd / 6) / (1 + spd / g.speedSteer);
    c.a += w * dt;
    c.zoneHit = false;
  }
  // ON FIRE: ab ×5 brennt die Kette – mehr Punkte, Flammen, glühende Spuren
  const fireNow = st === "run" && (c.drifting || c.chainT > 0) && c.cT >= 6;
  if (fireNow && !c.fire) { popup("ON FIRE!", "Punkte ×1,5"); sfx("fire"); ring(c.x, c.y, 10, "#ff6b1a", .8); runCoins += 5; }
  c.fire = fireNow;
  const s2 = Math.hypot(c.vx, c.vy);
  if (target > 0 && s2 > target * 1.04 && !c.air) { const k = target * 1.04 / s2; c.vx *= k; c.vy *= k; }
  c.x += c.vx * dt; c.y += c.vy * dt;
  // gemessene Kurve der Fahrtrichtung (für nahtlosen Drift-Einstieg)
  { const nv = Math.atan2(c.vy, c.vx), sp = Math.hypot(c.vx, c.vy); const km = sp > 1 ? angDiff(c.pv, nv) / (sp * dt) : 0; c.kMeas += (clamp(km, -0.2, 0.2) - c.kMeas) * Math.min(1, 20 * dt); c.pv = nv; }
  c.slipAbs = Math.abs(angDiff(Math.atan2(c.vy, c.vx), c.a));
  if (!c.drifting && c.chainT > 0) { c.chainT -= dt; if (c.chainT <= 0) bankChain(); }
  if (c.scrapeCool > 0) c.scrapeCool -= dt;

  // Strecke nachladen
  extendRoad(c.ci + 700);
  // nächster Punkt der Mittellinie
  let bd = 1e9, bi = c.ci, bx = 0, by = 0;
  for (let i = Math.max(0, c.ci - 20); i < Math.min(R.px.length - 1, c.ci + 60); i++) {
    const [d, qx, qy] = segDist(c.x, c.y, R.px[i], R.py[i], R.px[i + 1], R.py[i + 1]);
    if (d < bd) { bd = d; bi = i; bx = qx; by = qy; }
  }
  c.ci = Math.max(c.ci, bi);
  c.verge = bd > R.pw[bi] / 2;
  const reach = (C.wid / 2 * 0.85 + Math.sin(Math.min(c.slipAbs, 1.2)) * (C.len - C.wid) / 2 * 0.6) * c.size;
  const lim = R.pw[bi] / 2 + g.edgeTol - reach;
  if (st === "run" && bd > lim && bd > 0.01 && !c.air) {
    const nx = (c.x - bx) / bd, ny = (c.y - by) / bd, sp = Math.hypot(c.vx, c.vy), vn = c.vx * nx + c.vy * ny;
    const ang = Math.asin(clamp(vn / Math.max(1, sp), -1, 1)) / DEG;
    if (S.practice || ang < g.scrape || shieldHit()) {
      c.x = bx + nx * lim; c.y = by + ny * lim;
      // an der Planke entlang ablenken: Tempo bleibt großteils, Auto richtet sich parallel aus
      let tx = -ny, ty = nx, along = c.vx * tx + c.vy * ty;
      if (along < 0) { tx = -tx; ty = -ty; along = -along; }
      const keepSp = Math.max(along, sp * (c.scrapeCool <= 0 ? 0.8 : 0.97)) * (1 - 0.5 * dt);
      c.vx = tx * keepSp - nx * 0.5; c.vy = ty * keepSp - ny * 0.5;
      c.a += angDiff(c.a, Math.atan2(ty, tx)) * Math.min(1, 12 * dt);
      if (c.scrapeCool <= 0) {
        c.scrapeCool = 0.35; shake = Math.max(shake, 0.22); sfx("scrape");
        c.vx *= 0.94; c.vy *= 0.94;
        if (c.drifting || c.chainT > 0) endDrift("scrape");
        for (let k = 0; k < 8; k++) parts.push({ x: c.x - nx * C.wid * .5, y: c.y - ny * C.wid * .5, vx: c.vx * .3 + (Math.random() - .5) * 8, vy: c.vy * .3 + (Math.random() - .5) * 8, life: .35, r: .12, k: "spark" });
      }
    } else crash("Rand " + Math.round(ang) + "°");
  }

  // Hindernisse: Auto = 3 Kreise entlang der Längsachse
  const fx = Math.cos(c.a), fy = Math.sin(c.a), cr = C.wid * 0.4 * c.size;
  for (let k = Math.max(0, lowerBound(R.obs, c.ci - 40)); k < R.obs.length && R.obs[k].i < c.ci + 40; k++) {
    const o = R.obs[k];
    if (o.hit) { if (o.hit.t <= 0) continue; const m = o.hit; m.t -= dt; o.x1 += m.vx * dt; o.y1 += m.vy * dt; o.x2 = o.x1; o.y2 = o.y1; m.vx *= 1 - 2 * dt; m.vy *= 1 - 2 * dt; m.rot += m.vr * dt; continue; }
    if (st !== "run") continue;
    if (c.air && o.soft) { o.done = true; continue; }
    if (!o.done && c.ci > o.i + 4) { o.done = true; if (!o.soft && o.kind !== "bake" && o.kind !== "isle" && o.md < 1.0) { const v = gain(100); popup("Knapp!", "+" + v); floatText(o.x1, o.y1, "+" + v, "#ffd43b"); sfx("near"); } }
    if (Math.abs(o.i - c.ci) > 14 || c.air) continue;
    for (const kk of [-0.3, 0, 0.3]) {
      const qx = c.x + fx * C.len * kk * c.size, qy = c.y + fy * C.len * kk * c.size, [d, ox, oy] = segDist(qx, qy, o.x1, o.y1, o.x2, o.y2);
      o.md = Math.min(o.md, d - o.r - cr);
      if (d >= o.r + cr) continue;
      if (o.soft) { // Hütchen fliegt weg, kostet etwas
        const sp = Math.hypot(c.vx, c.vy);
        o.hit = { vx: c.vx * 0.9 + (Math.random() - .5) * sp * .5, vy: c.vy * 0.9 + (Math.random() - .5) * sp * .5, rot: o.a, vr: (Math.random() - .5) * 20, t: 3 };
        c.vx *= 0.97; c.vy *= 0.97; score = Math.max(0, score - 10); popup("Hütchen", "−10"); floatText(o.x1, o.y1, "−10", "#ff8787"); sfx("cone");
      } else if (!S.practice && o.kind !== "bake" && o.kind !== "isle" && shieldHit()) {
        // Schild: das Hindernis fliegt weg
        const sp = Math.hypot(c.vx, c.vy);
        o.hit = { vx: c.vx * 1.1 + (Math.random() - .5) * sp * .6, vy: c.vy * 1.1 + (Math.random() - .5) * sp * .6, rot: o.a, vr: (Math.random() - .5) * 14, t: 3 };
        if (o.x2 !== o.x1 || o.y2 !== o.y1) { o.x1 = (o.x1 + o.x2) / 2; o.y1 = (o.y1 + o.y2) / 2; }
        c.vx *= .9; c.vy *= .9;
      } else if (S.practice || ((o.kind === "bake" || o.kind === "isle") && Math.asin(clamp(-((c.vx * (qx - ox) + c.vy * (qy - oy)) / (d || 1)) / Math.max(1, Math.hypot(c.vx, c.vy)), -1, 1)) / DEG < S.g.scrape) || shieldHit()) {
        // Üben – oder Bakenreihe nur flach gestreift: abprallen statt Crash
        const nx = (qx - ox) / (d || 1), ny = (qy - oy) / (d || 1), push = o.r + cr - d;
        c.x += nx * push; c.y += ny * push;
        const soft = o.kind === "bake" || o.kind === "isle", first = c.scrapeCool <= 0;
        const vn = c.vx * nx + c.vy * ny; if (vn < 0) { c.vx -= nx * vn * (soft ? 1.15 : 1.6); c.vy -= ny * vn * (soft ? 1.15 : 1.6); }
        const k = soft ? (first ? .92 : .998) : .85; c.vx *= k; c.vy *= k; o.md = 99;
        if (first) { shake = soft ? .22 : .3; sfx("scrape"); c.scrapeCool = .35; for (let q = 0; q < 6; q++) parts.push({ x: ox, y: oy, vx: c.vx * .3 + (Math.random() - .5) * 8, vy: c.vy * .3 + (Math.random() - .5) * 8, life: .35, r: .12, k: "spark" }); }
        if (c.drifting || c.chainT > 0) endDrift("scrape");
      } else crash(o.kind);
      break;
    }
  }
  trafficStep(dt); trafficHits(C, cr);
  if (st === "run") interact(dt, C);
  // Gebietswechsel anzeigen
  if (R.pb[c.ci] !== lastBiome) { lastBiome = R.pb[c.ci]; banner(BIOMES[lastBiome].name); }
  // Reifenspuren, Rauch, Staub
  const hl = C.len * 0.36, hw = C.wid * 0.42, sp = Math.hypot(c.vx, c.vy);
  const wl = [c.x - fx * hl - fy * hw, c.y - fy * hl + fx * hw], wr = [c.x - fx * hl + fy * hw, c.y - fy * hl - fx * hw];
  const sliding = !c.air && (c.drifting ? c.sl : c.slipAbs) > 0.12 && sp > 5;
  if (sliding && lastWheels && st !== "over") {
    const lv = c.fire ? 4 : Math.min(3, Math.floor((c.drifting ? c.sl : c.slipAbs) * 4));
    skids.push([lastWheels[0][0], lastWheels[0][1], wl[0], wl[1], lv], [lastWheels[1][0], lastWheels[1][1], wr[0], wr[1], lv]);
    if (skids.length > 4000) skids.splice(0, skids.length - 4000);
  }
  if (c.fire && c.drifting && parts.length < 220 && Math.random() < .7) for (const p of [wl, wr]) parts.push({ x: p[0], y: p[1], vx: -c.vx * .1 + (Math.random() - .5) * 4, vy: -c.vy * .1 + (Math.random() - .5) * 4, life: .5, r: .3 + Math.random() * .3, k: "flame" });
  const dusty = !c.air && (c.verge || (c.surf && c.surf.drag < 1));
  // Turbo-Funken während des Drifts (Farbe = Stufe) und Flammen beim Schub
  const tier = c.drifting ? turboTier(c.dT) : 0;
  if (tier && S.g.turbo > 0 && parts.length < 200 && Math.random() < 0.5) { const p = Math.random() < .5 ? wl : wr; parts.push({ x: p[0], y: p[1], vx: -c.vx * .15 + (Math.random() - .5) * 6, vy: -c.vy * .15 + (Math.random() - .5) * 6, life: .3, r: .14, k: "tspark", tier }); }
  if (c.boostT > 0 && parts.length < 200 && Math.random() < 0.6) parts.push({ x: c.x - fx * C.len * .55, y: c.y - fy * C.len * .55, vx: -c.vx * .25 + (Math.random() - .5) * 3, vy: -c.vy * .25 + (Math.random() - .5) * 3, life: .35, r: .35 + Math.random() * .3, k: "flame" });
  if ((sliding || dusty) && sp > 5 && parts.length < 160 && Math.random() < (dusty ? 0.35 : 0.22)) {
    const col = dusty ? (c.surf ? c.surf.col : BIOMES[R.pb[c.ci]].verge) : null;
    for (const p of [wl, wr]) parts.push({ x: p[0], y: p[1], vx: (Math.random() - .5) * 2 - c.vx * 0.05, vy: (Math.random() - .5) * 2 - c.vy * 0.05, life: 1, r: 0.6 + Math.random() * 0.5, k: dusty ? "dust" : "smoke", col });
  }
  lastWheels = [wl, wr];
  for (const p of parts) { const fast = p.k === "spark" || p.k === "tspark" || p.k === "flame"; if (p.k === "debris") { p.vx *= 1 - 2.2 * dt; p.vy *= 1 - 2.2 * dt; p.rot += p.vr * dt; p.vr *= 1 - 1.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * .5; continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * (fast ? 2.5 : 1.3); p.r += dt * (fast ? (p.k === "flame" ? -0.6 : 0) : 2.2); }
  if (parts.length) for (const p of parts) if (p.r < 0.02) p.life = 0;
  if (parts.length) parts = parts.filter(p => p.life > 0);
}
function endDrift(how) {
  const c = car; c.drifting = false; c.zoneHit = false; c.sl = 0;
  c.grip = S.cars[S.car].grip * 0.55;   // nach dem Drift greift das Auto weich wieder
  if (how === "ok") {
    c.chainT = 1.0;
    const tier = turboTier(c.dT);
    if (tier && S.g.turbo > 0) { boost([0, .5, .8, 1.1][tier], [0, .1, .17, .25][tier] * S.g.turbo); sfx("turbo"); ring(c.x, c.y, 4 + tier * 2, TCOL[tier], .6); }
    c.dT = 0; return;
  }
  if (how === "scrape") { c.chainT = 0; const b = Math.round(c.dPts * mult() * 0.5); if (b > 10) { popup("Gestreift", "+" + gain(b) + " (halbiert)"); } c.dPts = 0; c.cT = 0; }
}
const turboTier = d => d >= 3.0 ? 3 : d >= 1.8 ? 2 : d >= 0.9 ? 1 : 0;
const TCOL = ["", "#4dabf7", "#ff922b", "#e64980"];
function boost(time, amt) { const c = car; c.boostT = Math.max(c.boostT, time); c.boostAmt = Math.max(c.boostT > 0 ? c.boostAmt : 0, amt); }
function banner(text) { const el = $("biome"); el.textContent = text; el.classList.add("on"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("on"), 1800); }
// Boost-Felder, Schanzen, Sterne, Wasser, Hinweise
function interact(dt, C) {
  const c = car, sp = Math.hypot(c.vx, c.vy);
  for (let k = Math.max(0, lowerBound(R.pads, c.ci - 6)); k < R.pads.length && R.pads[k].i <= c.ci + 6; k++) {
    const p = R.pads[k]; if (p.hit || c.air) continue;
    const dx = c.x - p.x, dy = c.y - p.y, ca = Math.cos(p.a), sa = Math.sin(p.a);
    if (Math.abs(dx * ca + dy * sa) < 2.6 && Math.abs(-dx * sa + dy * ca) < 1.9 + C.wid * .3) { p.hit = true; boost(1.6, 0.35); popup("Boost!"); ring(p.x, p.y, 7, "#4dabf7", .6); ring(p.x, p.y, 4, "#d4f4ff", .4); for (let q = 0; q < 14; q++) parts.push({ x: p.x, y: p.y, vx: c.vx * .5 + (Math.random() - .5) * 14, vy: c.vy * .5 + (Math.random() - .5) * 14, life: .45, r: .16, k: "tspark", tier: 1 }); sfx("boost"); }
  }
  for (let k = Math.max(0, lowerBound(R.ramps, c.ci - 6)); k < R.ramps.length && R.ramps[k].i <= c.ci; k++) {
    const r = R.ramps[k]; if (r.done || c.air) continue;
    r.done = true;
    const lat = Math.abs(-(c.x - r.x) * Math.sin(r.a) + (c.y - r.y) * Math.cos(r.a));
    if (lat > R.pw[r.i] / 2 + 0.3) continue; // an der Schanze vorbei
    let need = 15;
    if (r.river) { // Flugweite aus der echten Flugrichtung: schräg über den Fluss ist es weiter
      const rv = r.river, vx = c.vx / Math.max(sp, 1), vy = c.vy / Math.max(sp, 1);
      const mx = Math.cos(R.pa[rv.i]), my = Math.sin(R.pa[rv.i]), cosA = Math.max(0.25, vx * mx + vy * my);
      const toCenter = ((R.px[rv.i] - c.x) * mx + (R.py[rv.i] - c.y) * my) / cosA;
      need = toCenter + (rv.w / 2 + 3) / cosA;
    }
    c.airMax = c.air = clamp(need / Math.max(sp, 1), 0.55, 1.6);
    sfx("jump");
  }
  // Ins Wasser / in die Lava (nur bei Flüssen ohne Brücke)
  if (!c.air) for (const rv of R.rivers) {
    if (!rv.jump || Math.abs(rv.i - c.ci) > 12) continue;
    if (segDist(c.x, c.y, rv.x1, rv.y1, rv.x2, rv.y2)[0] < rv.w / 2 - 0.4) { if (S.practice || shieldHit()) continue; crash(rv.k === "lava" ? "Lava" : "Wasser"); return; }
  }
  const mag = c.fx.magnet > 0;
  for (let k = Math.max(0, lowerBound(R.stars, c.ci - 4)); k < R.stars.length && R.stars[k].i <= c.ci + (mag ? 26 : 4); k++) {
    const s = R.stars[k]; if (s.got) continue;
    const ds = Math.hypot(c.x - s.x, c.y - s.y);
    if (mag && ds < 16) { const f = Math.min(1, dt * (4 + 40 / Math.max(2, ds))); s.x += (c.x - s.x) * f; s.y += (c.y - s.y) * f; }
    if (ds < (mag ? 2.6 : 2.1)) {
      s.got = true; const v = gain(25); runCoins++; floatText(s.x, s.y, "+" + v, "#ffe066"); c.starStreak++; c.starT = 1.5; sfx("star", c.starStreak);
      for (let q = 0; q < 6; q++) parts.push({ x: s.x, y: s.y, vx: (Math.random() - .5) * 10, vy: (Math.random() - .5) * 10, life: .4, r: .12, k: "star" });
      if (R.stars.every(o => o.row !== s.row || o.got)) { const v = gain(150); runCoins += 5; popup("Sternenreihe!", "+" + v); ring(s.x, s.y, 9, "#ffd43b", .7); sfx("bonus"); }
    }
  }
  if (c.starT > 0) { c.starT -= dt; if (c.starT <= 0) c.starStreak = 0; }
  // Glücks-Kisten
  for (let k = Math.max(0, lowerBound(R.boxes, c.ci - 4)); k < R.boxes.length && R.boxes[k].i <= c.ci + 4; k++) {
    const b = R.boxes[k]; if (b.got || c.air) continue;
    if (Math.hypot(c.x - b.x, c.y - b.y) < 1.3 + C.wid * .5 * c.size) { b.got = true; takeLucky(b); }
  }
  // Tunnel: Einfahrt
  const inT = !!R.ptn[c.ci]; if (inT && !c.inTun) sfx("tunnel"); c.inTun = inT;
  while (R.labelAt < R.labels.length && R.labels[R.labelAt].i <= c.ci) banner(R.labels[R.labelAt++].text);
}
function land() {
  const c = car; c.air = 0; shake = Math.max(shake, 0.3); sfx("land");
  for (let k = 0; k < 10; k++) parts.push({ x: c.x + (Math.random() - .5) * 3, y: c.y + (Math.random() - .5) * 3, vx: (Math.random() - .5) * 6, vy: (Math.random() - .5) * 6, life: 1, r: .6, k: "smoke" });
  for (const rv of R.rivers) if (rv.jump && Math.abs(rv.i - c.ci) < 14 && segDist(c.x, c.y, rv.x1, rv.y1, rv.x2, rv.y2)[0] < rv.w / 2 - 0.4 && !S.practice && !shieldHit()) { crash(rv.k === "lava" ? "Lava" : "Wasser"); return; }
  const b = gain(c.drifting ? 300 : 150); runCoins += 2; ring(c.x, c.y, 6, "rgba(255,255,255,.9)", .7); floatText(c.x, c.y, "+" + b, "#ffffff"); popup(c.drifting ? "Drift-Sprung!" : "Sprung!", "+" + b);
}
function bankChain() {
  const c = car;
  if (c.dPts > 15) {
    const m = mult(), b = gain(Math.round(c.dPts * m));
    const lab = b >= 3000 ? "Legendär!" : b >= 1200 ? "Mega-Drift!" : b >= 400 ? "Schöner Drift!" : "Drift";
    popup(lab, "+" + b.toLocaleString("de-DE") + (m > 1 ? "  ×" + m : "")); if (b >= 400) sfx("bonus");
  }
  c.dPts = 0; c.cT = 0; c.chainT = 0;
}
let crashWhy = "";
const WHY = { rock: "Felsen", barrel: "Fass", hay: "Heuballen", snowman: "Schneemann", log: "Baumstamm", barrier: "Absperrung", car: "Parkendes Auto",
  digger: "Bagger", bake: "Baustelle", isle: "Verkehrsinsel", cone: "Hütchen" };
function crash(why) {
  crashWhy = WHY[why] || why || "";
  st = "crash"; crashT = 1.2; shake = S.fx ? 0.8 : 0.3; flash = S.fx ? 1 : 0; crashKmh = Math.round(Math.hypot(car.vx, car.vy) * 3.6);
  car.drifting = false; car.dPts = 0; car.chainT = 0; car.cT = 0; car.boostT = 0; car.air = 0;
  car.vx *= 0.3; car.vy *= 0.3; sfx("crash");
  const CC = { col: vehCols(S.car)[0] }; for (let k = 0; k < 14; k++) parts.push({ x: car.x, y: car.y, vx: car.vx * 2 + (Math.random() - .5) * 16, vy: car.vy * 2 + (Math.random() - .5) * 16, life: 1.6, r: .12 + Math.random() * .25, k: "debris", col: k % 3 ? CC.col : "#2a2f36", rot: Math.random() * 6, vr: (Math.random() - .5) * 18 });
  for (let k = 0; k < 8; k++) parts.push({ x: car.x + (Math.random() - .5) * 2, y: car.y + (Math.random() - .5) * 2, vx: (Math.random() - .5) * 4, vy: (Math.random() - .5) * 4, life: 1, r: .8 + Math.random() * .6, k: "smoke" });
  ring(car.x, car.y, 8, "rgba(255,220,150,.9)", .8);
  for (let k = 0; k < 18; k++) parts.push({ x: car.x, y: car.y, vx: (Math.random() - .5) * 12, vy: (Math.random() - .5) * 12, life: .6, r: .15, k: "spark" });
}
function popup(txt, sub) { const p = $("pop"); p.textContent = txt; if (sub) { const s = document.createElement("small"); s.textContent = sub; p.appendChild(s); } p.classList.remove("go"); void p.offsetWidth; p.classList.add("go"); }

/* ================= Kamera + Zeichnen ================= */
const cam = { x: 0, y: 0, a: -PI / 2, s: 0 };
let W = 0, H = 0, dpr = 1, vign = null;
function resize() {
  dpr = Math.min(1.5, devicePixelRatio || 1); // alles ist in Bewegung: 1,5 sieht aus wie 2, sind aber 44 % weniger Pixel
  W = cv.clientWidth || 1; H = cv.clientHeight || 1;
  const cw = Math.round(W * dpr), ch = Math.round(H * dpr); if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  vign = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  vign.addColorStop(0, "rgba(0,0,0,0)"); vign.addColorStop(1, "rgba(0,0,0,.35)");
}
resize();
function angDiff(a, b) { let d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const GROUND = BIOMES.map(b => hex(b.ground));
const TREE = ["#3f8f3a", "#4f9e35", "#2f7a45", "#5aa83f"], AUT = ["#e8742a", "#d9482b", "#f2b233", "#c9662f"], FLOW = ["#ff6b8b", "#ffd23f", "#ffffff", "#b388ff"];
const ROOF = ["#c8553d", "#8d5b4c", "#5f6b7a", "#b5473a"], UMB = ["#ff6b6b", "#4dabf7", "#ffd43b", "#20c997"], CARC = ["#4dabf7", "#ff6b6b", "#ffd43b", "#adb5bd"];

const circ = (x, y, r, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
const ell = (x, y, rx, ry, a, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, a, 0, TAU); ctx.fill(); };
const shadow = (x, y, r) => circ(x + r * .35, y + r * .35, r, "rgba(0,0,0,.2)");
function star(x, y, r, n, inner, col, rot) { ctx.fillStyle = col; ctx.beginPath(); for (let k = 0; k < n * 2; k++) { const a = rot + k * PI / n, rr = k % 2 ? r * inner : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); }
function capsule(x1, y1, x2, y2, r, col) { ctx.strokeStyle = col; ctx.lineWidth = r * 2; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
function rrect(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
function box(x, y, a, fn) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); fn(); ctx.restore(); }

function drawDeco(d) {
  const { x, y } = d, r = d.s;
  switch (d.t) {
    case "tree": canopy(x, y, 2.4 * r, TREE[d.c], d.c); if (d.c === 2) for (let q = 0; q < 4; q++) circ(x + Math.cos(q * 1.7) * 1.2 * r, y + Math.sin(q * 1.7) * 1.2 * r, .17, "#e03131"); break;
    case "atree": canopy(x, y, 2.5 * r, AUT[d.c], d.c); circ(x + .9 * r, y + .5 * r, .9 * r, AUT[(d.c + 1) % 4]); break;
    case "bush": { const bc = BIOMES[R.pb[d.i]].id === "herbst" ? AUT[d.c] : TREE[(d.c + 1) % 4]; circ(x + .5 * r, y + .5 * r, 1.3 * r, "rgba(0,0,0,.16)"); for (let k = 0; k < 3; k++) circ(x + (k - 1) * .8 * r, y + (k % 2) * .4 * r, .9 * r, shade(bc, -.2)); for (let k = 0; k < 3; k++) circ(x + (k - 1) * .8 * r - .15, y + (k % 2) * .4 * r - .15, .7 * r, bc); circ(x - .4 * r, y - .2 * r, .35 * r, shade(bc, .22)); break; }
    case "flowers": for (let k = 0; k < 7; k++) circ(x + Math.cos(k * 1.3) * 1.3 * r, y + Math.sin(k * 2.1) * 1.3 * r, .25, FLOW[(d.c + k) % 4]); break;
    case "fern": for (let k = 0; k < 6; k++) box(x, y, d.a + k * TAU / 6, () => ell(.7 * r, 0, .8 * r, .22 * r, 0, "#5fae4c")); break;
    case "rock": { const id = BIOMES[R.pb[d.i]].id, col = id === "wueste" ? "#b9805a" : id === "schnee" ? "#8f9aa6" : "#a8a39a"; box(x, y, d.a, () => { ell(.3, .3, 1.1 * r, .8 * r, 0, "rgba(0,0,0,.18)"); ell(0, 0, 1.1 * r, .8 * r, 0, col); ell(-.3 * r, -.2 * r, .5 * r, .3 * r, 0, "rgba(255,255,255,.2)"); }); break; }
    case "drock": box(x, y, d.a, () => { ell(.4, .4, 1.4 * r, 1 * r, 0, "rgba(0,0,0,.3)"); star(0, 0, 1.4 * r, 5, .75, "#2a2626", 0); star(-.2, -.2, .7 * r, 5, .7, "#4a4242", .4); }); break;
    case "hay": shadow(x, y, 1.1 * r); circ(x, y, 1.1 * r, "#e8c15a"); ctx.strokeStyle = "#c79a3a"; ctx.lineWidth = .15; ctx.beginPath(); ctx.arc(x, y, .7 * r, 0, 5); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, .35 * r, 1, 6); ctx.stroke(); break;
    case "house": box(x, y, d.a, () => { const w = 5 * r + 2, h = 4 * r + 2; ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(-w / 2 + .7, -h / 2 + .7, w, h); ctx.fillStyle = ROOF[d.c]; ctx.fillRect(-w / 2, -h / 2, w, h / 2); ctx.fillStyle = ROOF[d.c]; ctx.fillRect(-w / 2, 0, w, h / 2); ctx.fillStyle = "rgba(0,0,0,.16)"; ctx.fillRect(-w / 2, 0, w, h / 2); ctx.fillStyle = "rgba(255,255,255,.28)"; ctx.fillRect(-w / 2, -.08, w, .16); ctx.fillStyle = "#6b4a3a"; ctx.fillRect(w / 4, -h / 2 + .4, .7, .7); if (d.c % 2) { ctx.fillStyle = "#7cc455"; ctx.fillRect(-w / 2 - 2.4, -h / 2, 2, h); circ(-w / 2 - 1.4, 0, .6, "#ff6b8b"); } }); break;
    case "field": box(x, y, d.a, () => { const w = 12 * r, h = 8 * r, cols = ["#e9cf6a", "#9fcf5a", "#c9b46a", "#7fbf4f"]; ctx.fillStyle = cols[d.c]; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeStyle = "rgba(0,0,0,.12)"; ctx.lineWidth = .25; ctx.beginPath(); for (let k = -w / 2 + .8; k < w / 2; k += 1.1) { ctx.moveTo(k, -h / 2 + .2); ctx.lineTo(k, h / 2 - .2); } ctx.stroke(); }); break;
    case "cow": case "sheep": box(x, y, d.a, () => { const wool = d.t === "sheep"; ell(.2, .2, 1.1 * r, .6 * r, 0, "rgba(0,0,0,.2)"); if (wool) { for (let k = 0; k < 4; k++) circ((k - 1.5) * .35 * r, (k % 2 - .5) * .3 * r, .45 * r, "#f4f1ea"); circ(.95 * r, 0, .3 * r, "#3a3a3a"); } else { ell(0, 0, 1.1 * r, .6 * r, 0, "#fff"); circ(-.3 * r, -.2 * r, .28 * r, "#2b2b2b"); circ(.3 * r, .25 * r, .2 * r, "#2b2b2b"); ell(1.25 * r, 0, .35 * r, .3 * r, 0, "#f0c2b0"); } }); break;
    case "lamp": circ(x, y, 1.6, "rgba(255,230,120,.2)"); circ(x, y, .3, "#5b6470"); break;
    case "fir": case "snowfir": { const sn = d.t === "snowfir"; shadow(x, y, 2.2 * r); star(x, y, 2.3 * r, 8, .7, sn ? "#3c6a55" : "#24572f", d.a); star(x, y, 1.5 * r, 7, .65, sn ? "#f4f8fb" : "#2f6d3a", d.a + .3); if (sn) star(x, y, .8 * r, 6, .6, "#ffffff", d.a); else circ(x, y, .4 * r, "#3f8045"); break; }
    case "deadtree": ctx.strokeStyle = "#1e1a1a"; ctx.lineWidth = .3; ctx.lineCap = "round"; ctx.beginPath(); for (let k = 0; k < 5; k++) { const a = d.a + k * 1.3; ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 1.8 * r, y + Math.sin(a) * 1.8 * r); } ctx.stroke(); circ(x, y, .35, "#2a2222"); break;
    case "log": box(x, y, d.a, () => { capsule(-1.6 * r, 0, 1.6 * r, 0, .45 * r, "#7a5233"); circ(1.6 * r, 0, .42 * r, "#c9a27a"); }); break;
    case "mushroom": circ(x, y, .5 * r, "#d9483b"); circ(x - .15, y - .15, .1, "#fff"); circ(x + .18, y + .05, .08, "#fff"); break;
    case "pumpkin": circ(x + .15, y + .15, .6 * r, "rgba(0,0,0,.2)"); circ(x, y, .6 * r, "#f08a24"); ctx.strokeStyle = "#c96a12"; ctx.lineWidth = .08; ctx.beginPath(); ctx.arc(x, y, .35 * r, 0, TAU); ctx.stroke(); circ(x, y, .12, "#3f7a3b"); break;
    case "leafpile": for (let k = 0; k < 9; k++) ell(x + Math.cos(k * 2.3) * 1.2 * r, y + Math.sin(k * 1.7) * 1.2 * r, .4, .25, k, AUT[(d.c + k) % 4]); break;
    case "cactus": shadow(x, y, .7 * r); circ(x, y, .6 * r, "#3f9a52"); circ(x + .8 * r, y, .35 * r, "#3f9a52"); circ(x - .7 * r, y + .2, .3 * r, "#3f9a52"); circ(x - .15, y - .15, .2 * r, "#68c07a"); break;
    case "tumble": ctx.strokeStyle = "#a07c4f"; ctx.lineWidth = .12; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x, y, (.4 + k * .25) * r, k, k + 4.5); ctx.stroke(); } break;
    case "dune": ell(x + 1.2, y + 1.2, 6 * r, 2.6 * r, d.a, "rgba(160,110,50,.12)"); ell(x, y, 6 * r, 2.6 * r, d.a, "rgba(255,240,200,.2)"); break;
    case "skull": circ(x, y, .35, "#f3ecdc"); circ(x - .1, y - .05, .07, "#555"); circ(x + .1, y - .05, .07, "#555"); break;
    case "palm": ell(x + 1.2, y + 1.2, 2.6 * r, 2.6 * r, 0, "rgba(0,0,0,.16)"); for (let k = 0; k < 7; k++) box(x, y, d.a + k * TAU / 7, () => ell(1.4 * r, 0, 1.5 * r, .45 * r, 0, k % 2 ? "#3c9a48" : "#4fb35a")); circ(x, y, .45, "#8a6a3e"); break;
    case "umbrella": shadow(x, y, 1.4 * r); for (let k = 0; k < 8; k++) { ctx.fillStyle = k % 2 ? "#ffffff" : UMB[d.c]; ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 1.4 * r, d.a + k * TAU / 8, d.a + (k + 1) * TAU / 8); ctx.closePath(); ctx.fill(); } break;
    case "towel": box(x, y, d.a, () => { ctx.fillStyle = UMB[d.c]; ctx.fillRect(-.6, -1, 1.2, 2); ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.fillRect(-.6, -.4, 1.2, .25); ctx.fillRect(-.6, .2, 1.2, .25); }); break;
    case "crab": circ(x, y, .25, "#e8553a"); circ(x - .3, y - .15, .1, "#e8553a"); circ(x + .3, y - .15, .1, "#e8553a"); break;
    case "boat": box(x, y, d.a, () => { const bob = Math.sin(time * 1.5 + d.c) * .08; ell(-2.6, 0, 2.4, .7, 0, "rgba(255,255,255,.35)"); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-1.6, -.8 + bob); ctx.lineTo(1.2, -.8 + bob); ctx.lineTo(2, bob); ctx.lineTo(1.2, .8 + bob); ctx.lineTo(-1.6, .8 + bob); ctx.closePath(); ctx.fill(); ctx.fillStyle = "#a9744a"; ctx.fillRect(-1.2, -.45 + bob, 2.1, .9); ctx.fillStyle = UMB[d.c]; ctx.fillRect(-.2, -.06 + bob, 1.6, .12); }); break;
    case "igloo": shadow(x, y, 2 * r); circ(x, y, 2 * r, "#f7fbff"); ctx.strokeStyle = "#cfdbe6"; ctx.lineWidth = .1; for (let k = 1; k < 3; k++) { ctx.beginPath(); ctx.arc(x, y, k * .65 * r, 0, TAU); ctx.stroke(); } box(x, y, d.a, () => { ctx.fillStyle = "#e6eef5"; ctx.fillRect(1.6 * r, -.5, 1, 1); }); break;
    case "pond": ell(x, y, 4.5 * r, 3 * r, d.a, "#bfe3f7"); ell(x - .6, y - .4, 3.2 * r, 1.8 * r, d.a, "rgba(255,255,255,.45)"); break;
    case "lavapool": { const gl = .5 + .5 * Math.sin(time * 2 + d.c); ell(x, y, 3.6 * r + .6, 2.6 * r + .6, d.a, "rgba(255,120,30," + (.18 + .15 * gl) + ")"); ell(x, y, 3.2 * r, 2.2 * r, d.a, "#ff5a1f"); ell(x - .4, y - .3, 2 * r, 1.2 * r, d.a, "#ffb03b"); break; }
    case "vent": circ(x, y, .9 * r, "#1e1a1a"); circ(x, y, .45 * r, "rgba(255,110,40,.8)"); puffs(x, y, 4, .5, .5, .3, "160,150,150", d.c); break;
    case "snowman": drawObs({ kind: "snowman", x1: x, y1: y, r: .8 * r }); break;
    case "parked": box(x, y, d.a, () => drawVehicle("parked", 4.2, 1.9, CARC[d.c])); break;
    case "fountain": circ(x, y, 2 * r, "#c8ccd2"); circ(x, y, 1.6 * r, "#4dabf7"); circ(x, y, .5 * r, "#e7ebf0"); circ(x, y, .25 + .1 * Math.sin(time * 6), "rgba(255,255,255,.8)"); break;
    case "chev": box(x, y, d.a, () => { ctx.fillStyle = "#fff"; ctx.fillRect(-.55, -.3, 1.1, .6); ctx.strokeStyle = "#e03131"; ctx.lineWidth = .16; ctx.beginPath(); const k = -d.d; ctx.moveTo(-.25, -.22 * k); ctx.lineTo(.2, 0); ctx.lineTo(-.25, .22 * k); ctx.stroke(); }); break;
    case "patch": box(x, y, d.a, () => { ctx.fillStyle = "rgba(0,0,0,.14)"; ctx.fillRect(-1.2 * r, -.8 * r, 2.4 * r, 1.6 * r); }); break;
    case "crack": ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = .12; ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x - .3, y + .4 * r); ctx.lineTo(x + .2, y - .3 * r); ctx.lineTo(x + r, y + .2); ctx.stroke(); break;
    default: drawDeco2(d); break;
    case "manhole": circ(x, y, .55, "#3a3d42"); ctx.strokeStyle = "rgba(255,255,255,.15)"; ctx.lineWidth = .06; ctx.beginPath(); ctx.arc(x, y, .4, 0, TAU); ctx.stroke(); break;
  }
}
/* ---------- Neue Umgebung: Leute, Windräder, Ballons, Scheunen, Vulkane … ---------- */
const SHIRT = ["#e03131", "#1971c2", "#f08c00", "#2f9e44", "#ae3ec9", "#f8f9fa", "#fab005", "#0c8599"];
const SKIN = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffdbac"], HAIR = ["#2b1d14", "#6b4423", "#d9a441", "#151515", "#9c3d22"];
const WIND = [1, .45];   // Rauch zieht in diese Richtung
const hh = (a, b) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// Mensch von oben: Schultern, Arme, Kopf (Gesicht zeigt nach +x)
function person(x, y, a, k, walk, up, flag) {
  box(x, y, a, () => {
    ctx.scale(1.35, 1.35);
    const sh = SHIRT[k % 8], sk = SKIN[k % 5];
    ell(.1, .12, .26, .38, 0, "rgba(0,0,0,.18)");
    if (up > 0) {
      capsule(0, -.26, .22 * up, -.5 - .1 * up, .075, sk); capsule(0, .26, .22 * up, .5 + .1 * up, .075, sk);
      if (flag) { const fy = .62 + .1 * up, wv = Math.sin(time * 9 + k) * .12; ctx.fillStyle = flag; ctx.beginPath(); ctx.moveTo(.2 * up, fy); ctx.lineTo(-.35 + wv, fy + .1); ctx.lineTo(-.35 - wv, fy + .45); ctx.lineTo(.2 * up, fy + .36); ctx.closePath(); ctx.fill(); }
    } else { const sw = Math.sin(walk) * .2; capsule(0, -.27, sw, -.33, .08, sh); capsule(0, .27, -sw, .33, .08, sh); }
    ell(0, 0, .19, .31, 0, sh);
    circ(.06, 0, .12, sk); circ(-.03, 0, .13, HAIR[k % 5]);
  });
}
function puffs(x, y, n, size, speed, alpha, col, seed) { // aufsteigender Rauch, rein aus der Zeit berechnet
  for (let k = 0; k < n; k++) {
    const ph = (time * speed + k / n + (seed || 0) * .37) % 1, rr = size * (.35 + ph * 1.3);
    circ(x + WIND[0] * ph * size * 5 + Math.sin(ph * 7 + k) * .3, y + WIND[1] * ph * size * 5, rr, "rgba(" + col + "," + (alpha * (1 - ph) * Math.min(1, ph * 6)) + ")");
  }
}
function roofHalves(w, h, c1, c2) { ctx.fillStyle = c1; ctx.fillRect(-w / 2, -h / 2, w, h / 2); ctx.fillStyle = c2; ctx.fillRect(-w / 2, 0, w, h / 2); ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.fillRect(-w / 2, -.07, w, .14); }
function drawDeco2(d) {
  const { x, y } = d, r = d.s, bid = BIOMES[R.pb[d.i]].id;
  switch (d.t) {
    case "pole": drawPole(d); break;
    case "post": box(x, y, d.a, () => { ell(.3, .5, .42, .18, .7, "rgba(0,0,0,.22)"); ctx.fillStyle = "#fbfbf7"; rrect(-.28, -.18, .56, .36, .09); ctx.fill(); ctx.fillStyle = "#202328"; rrect(-.28, -.18, .56, .14, .06); ctx.fill(); ctx.fillStyle = d.c > 0 ? "#ff8c1a" : "#ced4da"; ctx.fillRect(-.1, .03, .2, .12); }); break;
    case "spole": capsule(x + .1, y + .1, x + 1.5, y + 1.5, .07, "rgba(0,0,0,.13)"); circ(x, y, .18, "#ff6b1a"); circ(x, y, .09, "#1d1d1f"); break;
    case "tar": box(x, y, d.a, () => {
      const L = r;
      if (d.c % 3 === 0) { ctx.fillStyle = "rgba(0,0,0,.09)"; ctx.fillRect(-L * .3, -.9, L * .6, 1.8); ctx.strokeStyle = "rgba(0,0,0,.2)"; ctx.lineWidth = .08; ctx.strokeRect(-L * .3, -.9, L * .6, 1.8); }
      else { ctx.strokeStyle = "rgba(16,16,20,.38)"; ctx.lineWidth = .14; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(-L / 2, 0); for (let k = 1; k <= 10; k++) { const u = k / 10; ctx.lineTo(-L / 2 + u * L, Math.sin(u * 7 + d.c) * .35 + (d.c % 3 - 1) * u * .7); } ctx.stroke(); ctx.lineCap = "butt"; }
    }); break;
    case "weg": box(x, y, d.a, () => {
      ctx.scale(1, d.c); const L = d.len;
      ctx.fillStyle = "rgba(80,130,45,.35)"; ctx.fillRect(-1.8, 0, 3.6, L);
      ctx.fillStyle = "#b99d6b"; ctx.fillRect(-1.5, 0, 3, L);
      ctx.fillStyle = "rgba(110,165,70,.8)"; ctx.fillRect(-.38, 0, .76, L);
      ctx.fillStyle = "rgba(90,68,40,.22)"; ctx.fillRect(-1.25, 0, .5, L); ctx.fillRect(.75, 0, .5, L);
      if (L > 12) ell(.95, L * .55, .55, 1.3, 0, "rgba(120,160,200,.6)");
    }); break;
    case "hochsitz": box(x, y, d.a, () => {
      ctx.scale(1, d.c);
      ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fillRect(-.3, 1.9, 2.4, 2.4);
      ctx.strokeStyle = "#5c3f26"; ctx.lineWidth = .13; ctx.beginPath();
      for (const [px, py] of [[-1.4, .3], [1.4, .3], [-1.4, 3.3], [1.4, 3.3]]) { ctx.moveTo(px, py); ctx.lineTo(px * .55, 1.8 + (py - 1.8) * .55); }
      ctx.moveTo(-.4, -1.3); ctx.lineTo(-.4, .8); ctx.moveTo(.4, -1.3); ctx.lineTo(.4, .8); ctx.stroke();
      ctx.lineWidth = .07; ctx.beginPath(); for (let k = -1.1; k < .8; k += .35) { ctx.moveTo(-.4, k); ctx.lineTo(.4, k); } ctx.stroke();
      ctx.fillStyle = "#7a5533"; ctx.fillRect(-.95, .85, 1.9, 1.9);
      ctx.fillStyle = "#4a4f57"; ctx.fillRect(-1.1, .7, 2.2, 1.1); ctx.fillStyle = "#383c43"; ctx.fillRect(-1.1, 1.8, 2.2, 1.1);
    }); break;
    case "holz": box(x, y, d.a, () => {
      ctx.scale(1, d.c);
      ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(-2.5, .7, 5.6, 2.9);
      for (let k = 0; k < 5; k++) { const ly = .4 + k * .52, L = 2.6 - (k % 2) * .15; capsule(-L, ly, L, ly, .26, k % 2 ? "#7a4e2e" : "#8a5a36"); for (const ex of [-L, L]) { circ(ex, ly, .25, "#d9b98a"); circ(ex, ly, .12, "#c49a62"); } }
    }); break;
    case "home": drawHome(d); break;
    case "slamp": box(x, y, d.a, () => { ctx.scale(1, d.c); capsule(.45, .45, .45, -1.15, .05, "rgba(0,0,0,.14)"); circ(0, 0, .15, "#4a515a"); capsule(0, 0, 0, -1.45, .055, "#5c636c"); ell(0, -1.55, .22, .42, 0, "#dee2e6"); ell(0, -1.55, .11, .27, 0, "#fff3bf"); }); break;
    case "bus": box(x, y, d.a, () => {
      ctx.scale(1, d.c);
      ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fillRect(-1.2, 1.35, 3.1, 1.1);
      ctx.fillStyle = "rgba(185,215,232,.9)"; ctx.fillRect(-1.5, 1.05, 3.1, 1.05); ctx.strokeStyle = "#5c636c"; ctx.lineWidth = .1; ctx.strokeRect(-1.5, 1.05, 3.1, 1.05);
      ctx.fillStyle = "#8a6440"; ctx.fillRect(-1.2, 1.75, 2.5, .25);
      circ(-3, .45, .42, "#ffd43b"); circ(-3, .45, .3, "#2b8a3e");
      ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = .07; ctx.beginPath(); ctx.moveTo(-3.12, .3); ctx.lineTo(-3.12, .6); ctx.moveTo(-2.88, .3); ctx.lineTo(-2.88, .6); ctx.moveTo(-3.12, .45); ctx.lineTo(-2.88, .45); ctx.stroke();
    }); break;
    case "isign": box(x, y, cam.a + PI / 2, () => {   // Zeichen „links oder rechts vorbei“
      ell(.3, .2, .8, .28, 0, "rgba(0,0,0,.22)");
      capsule(0, 0, 0, -1.2, .08, "#8a929c");
      circ(0, -1.95, .82, "#ffffff"); circ(0, -1.95, .72, "#1f63c6");
      ctx.strokeStyle = "#fff"; ctx.lineWidth = .13; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath();
      for (const s of [-1, 1]) { ctx.moveTo(0, -2.45); ctx.lineTo(0, -2.1); ctx.lineTo(s * .38, -1.62); ctx.moveTo(s * .38, -1.62); ctx.lineTo(s * .38 - s * .02, -1.88); ctx.moveTo(s * .38, -1.62); ctx.lineTo(s * .13, -1.66); }
      ctx.stroke();
    }); break;
    case "sign": box(x, y, cam.a + PI / 2, () => {
      ell(.25, .15, 1.7, .3, 0, "rgba(0,0,0,.2)");
      capsule(-1.25, 0, -1.25, -1.6, .07, "#8a929c"); capsule(1.25, 0, 1.25, -1.6, .07, "#8a929c");
      ctx.fillStyle = "#1d1d1f"; rrect(-2.1, -3.45, 4.2, 2, .22); ctx.fill();
      ctx.fillStyle = "#ffd000"; rrect(-1.96, -3.31, 3.92, 1.72, .15); ctx.fill();
      ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.save(); ctx.translate(0, -2.28); ctx.scale(.05, .05); ctx.font = "800 13px system-ui, sans-serif"; const f = Math.min(1, 68 / ctx.measureText(d.n).width); ctx.scale(f, f); ctx.fillText(d.n, 0, 0); ctx.restore();
      ctx.save(); ctx.translate(0, -2.98); ctx.scale(.05, .05); ctx.font = "600 6px system-ui, sans-serif"; ctx.fillText("Landkreis Kurvenland", 0, 0); ctx.restore();
      ctx.textBaseline = "alphabetic";
      if (d.c) { ctx.strokeStyle = "#e03131"; ctx.lineWidth = .24; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(-1.75, -1.8); ctx.lineTo(1.75, -3.1); ctx.stroke(); ctx.lineCap = "butt"; }
    }); break;
    case "korb": box(x, y, d.a, () => {
      ctx.scale(1.3, 1.3 * d.c); const c1 = UMB[d.v % 4];
      ctx.fillStyle = "rgba(0,0,0,.2)"; rrect(-.5, -.3, 1.5, 1.25, .2); ctx.fill();
      ctx.fillStyle = "#d8bf86"; rrect(-.75, -.6, 1.5, 1.2, .2); ctx.fill();
      ctx.strokeStyle = "rgba(120,90,40,.35)"; ctx.lineWidth = .05; ctx.beginPath(); for (let k = -.6; k < .7; k += .15) { ctx.moveTo(k, 0); ctx.lineTo(k, .6); } ctx.stroke();
      for (let k = 0; k < 6; k++) { ctx.fillStyle = k % 2 ? "#ffffff" : c1; ctx.fillRect(-.75 + k * .25, -.62, .25, .6); }
      ctx.fillStyle = "rgba(255,255,255,.3)"; ctx.fillRect(-.75, -.62, 1.5, .12);
      ctx.fillStyle = shade(c1, .45); ctx.fillRect(-.6, .05, 1.2, .38);
      ctx.fillStyle = "#c9ae72"; ctx.fillRect(-.55, .6, 1.1, .28);
    }); break;
    case "buhne": box(x, y, d.a, () => {
      ctx.scale(1, d.c);
      for (let k = 0; k < 28; k++) { const py = k * .62; if (py > 2.4) circ(0, py, .5 + .1 * Math.sin(time * 2 + k), "rgba(255,255,255,.4)"); }
      for (let k = 0; k < 28; k++) { const py = k * .62; circ(.1, py + .1, .3, "rgba(0,0,0,.22)"); circ(0, py, .3, k % 3 ? "#5a3d27" : "#6b4a30"); circ(-.07, py - .07, .13, "#8a6a48"); }
    }); break;
    case "hafer": {
      ell(x, y, 1.7 * r, 1.05 * r, d.a, "rgba(255,250,225,.3)");
      const sw = S.fx ? Math.sin(time * 1.6 + x * .3) * .18 : 0;
      ctx.strokeStyle = "#9aa957"; ctx.lineWidth = .09; ctx.lineCap = "round"; ctx.beginPath();
      for (let k = 0; k < 9; k++) { const a = d.a + k * .7, l = (.7 + (k % 3) * .32) * r, ex = x + Math.cos(a) * l + sw, ey = y + Math.sin(a) * l + sw * .5; ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a) * l * .5, y + Math.sin(a) * l * .5, ex, ey); }
      ctx.stroke(); ctx.strokeStyle = "#c8cf8c"; ctx.lineWidth = .05; ctx.stroke(); ctx.lineCap = "butt"; break;
    }
    case "sfence": box(x, y, d.a, () => { ctx.strokeStyle = "#8a6a45"; ctx.lineWidth = .09; ctx.beginPath(); for (let k = 0; k <= 16; k++) { const px = -4 + k * .5, py = (k % 2) * .5; k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.stroke(); for (let k = 0; k <= 16; k += 2) circ(-4 + k * .5, 0, .08, "#6e5234"); }); break;
    case "people": {
      const n = 1 + d.c % 3, ph = time * .25 + d.c * 1.7, dx = Math.cos(d.a), dy = Math.sin(d.a);
      for (let k = 0; k < n; k++) {
        const u = Math.sin(ph + k * .3) * 3.5, dir = Math.cos(ph + k * .3) >= 0 ? 0 : PI, ox = -dy * k * .75, oy = dx * k * .75;
        person(x + dx * u + ox, y + dy * u + oy, d.a + dir, d.c + k * 3, time * 7 + k, 0);
      }
      break;
    }
    case "crowd": {
      const near = Math.hypot(car.x - x, car.y - y) < 34, hype = near && (car.drifting || car.boostT > 0 || car.air > 0) ? 1 : near ? .35 : .1;
      d.ex = (d.ex || 0) + (hype - (d.ex || 0)) * Math.min(1, fdt * 3);
      box(x, y, d.a, () => {
        ctx.scale(1.25, 1.25);
        const n = d.n, L = n * .55 + 1.2, s = d.sd;
        ctx.fillStyle = "rgba(255,255,255,.88)"; rrect(-L / 2, s * 2.25 - .35, L, .7, .15); ctx.fill();
        ctx.save(); ctx.translate(0, s * 2.25); ctx.scale(.03, .03); ctx.rotate(s > 0 ? PI / 2 * 0 : 0); ctx.fillStyle = "#e03131"; ctx.font = "800 18px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillText("DRIFT!", 0, 6.5); ctx.restore();
        for (let k = 0; k < n; k++) {
          const row = k % 2, px = -L / 2 + .6 + k * .55 + row * .1, py = s * (.15 + row * .85), j = Math.abs(Math.sin(time * 9 + k * 1.3)) * d.ex;
          ctx.save(); ctx.translate(px, py); ctx.scale(1 + j * .22, 1 + j * .22);
          person(0, 0, -s * PI / 2, d.c + k, 0, d.ex > .45 ? .5 + j : 0, k % 3 === 0 ? SHIRT[(d.c + k + 2) % 8] : null);
          ctx.restore();
        }
        ctx.strokeStyle = "#e03131"; ctx.lineWidth = .1; ctx.setLineDash([.5, .5]); ctx.beginPath(); ctx.moveTo(-L / 2 - .3, -s * .7); ctx.lineTo(L / 2 + .3, -s * .7); ctx.stroke(); ctx.setLineDash([]);
        for (const px of [-L / 2 - .3, L / 2 + .3]) circ(px, -s * .7, .12, "#6c757d");
      });
      break;
    }
    case "windmill": {
      const rot = time * 1.3 + d.c * 2, R2 = 5.5 * r;
      const blade = (cx, cy, col) => { for (let k = 0; k < 3; k++) box(cx, cy, rot + k * TAU / 3, () => { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(.3, -.3); ctx.lineTo(R2 * .35, -.38); ctx.lineTo(R2, -.06); ctx.lineTo(R2, .06); ctx.lineTo(.3, .25); ctx.closePath(); ctx.fill(); }); };
      blade(x + 3, y + 3, "rgba(0,0,0,.12)");
      circ(x + 1.5, y + 1.5, .5, "rgba(0,0,0,.15)");
      box(x, y, d.a, () => { ctx.fillStyle = "#e9ecef"; rrect(-1.6, -.45, 2.2, .9, .4); ctx.fill(); ctx.fillStyle = "rgba(0,0,0,.1)"; ctx.fillRect(-1.6, .1, 2.2, .35); });
      blade(x, y, "#fbfcfd");
      circ(x, y, .45, "#ced4da"); circ(x - .1, y - .1, .2, "#fff");
      break;
    }
    case "balloon": { // im Flach-Durchgang nur der Schatten; der Ballon selbst kommt ganz oben
      const p = balloonPos(d); ell(p[0] + 1, p[1] + 1, 2.6 * r, 2.4 * r, 0, "rgba(0,0,0,.12)"); break;
    }
    case "barn": box(x, y, d.a, () => {
      const w = 7 * r, h = 4.6 * r, rc = bid === "herbst" ? ["#9a3826", "#7d2c1d"] : ["#b8452e", "#9a3826"];
      ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(-w / 2 + .9, -h / 2 + .9, w, h);
      roofHalves(w, h, rc[0], rc[1]);
      ctx.strokeStyle = "rgba(0,0,0,.15)"; ctx.lineWidth = .06; ctx.beginPath(); for (let k = 1; k < 8; k++) { ctx.moveTo(-w / 2 + k * w / 8, -h / 2); ctx.lineTo(-w / 2 + k * w / 8, h / 2); } ctx.stroke();
      ctx.fillStyle = "#6c757d"; ctx.fillRect(-.6, -.25, 1.2, .5);
      const sx = w / 2 + 1.7; circ(sx + .4, .4, 1.6, "rgba(0,0,0,.2)"); circ(sx, 0, 1.6, "#c9cdd2"); circ(sx, 0, 1.15, "#dde1e5"); circ(sx - .35, -.35, .5, "rgba(255,255,255,.6)");
      ctx.strokeStyle = "rgba(0,0,0,.15)"; ctx.lineWidth = .06; ctx.beginPath(); ctx.arc(sx, 0, 1.4, 0, TAU); ctx.stroke();
      for (let k = 0; k < 3; k++) { circ(-w / 2 - 1.2, -1.2 + k * 1.2, .55, "#e8c15a"); }
    }); break;
    case "camp": {
      box(x, y, d.a, () => {
        ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fillRect(-3.4, -1.2, 2.6, 2.6);
        const tc = ["#e8590c", "#1971c2", "#2f9e44", "#ae3ec9"][d.c]; ctx.fillStyle = tc; ctx.fillRect(-3.6, -1.4, 2.6, 1.3); ctx.fillStyle = shade(tc, -.25); ctx.fillRect(-3.6, -.1, 2.6, 1.3);
        ctx.fillStyle = "rgba(255,255,255,.3)"; ctx.fillRect(-3.6, -.12, 2.6, .08);
        for (let k = 0; k < 8; k++) circ(Math.cos(k * TAU / 8) * .75, Math.sin(k * TAU / 8) * .75, .17, "#868e96");
        capsule(-.45, -.3, .45, .3, .09, "#6e4e31"); capsule(-.45, .3, .45, -.3, .09, "#5a3f27");
        const f = Math.sin(time * 13 + d.c) * .08 + Math.sin(time * 21) * .05;
        circ(0, 0, 1.3 + f * 2, "rgba(255,150,40,.18)"); circ(0, 0, .5 + f, "#ff6b1a"); circ(.05, 0, .32 + f, "#ffb03b"); circ(.08, 0, .14, "#fff3bf");
        person(-1.4, 1.1, -.8, d.c, 0, 0); person(1.3, 1.0, -2.4, d.c + 2, 0, 0);
      });
      puffs(x, y, 5, .5, .35, .3, "120,120,120", d.c);
      break;
    }
    case "cabin": box(x, y, d.a, () => {
      const w = 4.6 * r, h = 3.6 * r, sn = bid === "schnee";
      ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(-w / 2 + .7, -h / 2 + .7, w, h);
      if (sn) { roofHalves(w, h, "#f8fbfd", "#dde7ef"); ctx.fillStyle = "#6e4e31"; ctx.fillRect(-w / 2, -h / 2, w, .15); ctx.fillRect(-w / 2, h / 2 - .15, w, .15); }
      else { roofHalves(w, h, "#7a5233", "#5f3f26"); ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = .05; ctx.beginPath(); for (let k = 1; k < 7; k++) { ctx.moveTo(-w / 2 + k * w / 7, -h / 2); ctx.lineTo(-w / 2 + k * w / 7, h / 2); } ctx.stroke(); }
      ctx.fillStyle = "#868e96"; ctx.fillRect(w / 4 - .35, -h / 4 - .35, .7, .7); ctx.fillStyle = "#343a40"; ctx.fillRect(w / 4 - .2, -h / 4 - .2, .4, .4);
      ctx.fillStyle = sn ? "#8a5a35" : "#9c6a3f"; for (let k = 0; k < 4; k++) ctx.fillRect(-w / 2 - 1.1, -h / 2 + .2 + k * .55, .9, .45);
    }); { const c = Math.cos(d.a), s = Math.sin(d.a), w = 4.6 * r, h = 3.6 * r; puffs(x + c * w / 4 - s * -h / 4, y + s * w / 4 + c * -h / 4, 5, .45, .3, .35, "200,200,205", d.c); } break;
    case "deer": box(x, y, d.a, () => {
      const g = Math.max(0, Math.sin(time * .8 + d.c * 3)) * .35;
      ell(.15, .2, 1.0, .45, 0, "rgba(0,0,0,.18)"); ell(0, 0, .95, .4, 0, "#9c6a3f"); ell(-.6, 0, .25, .22, 0, "#f1e3d0");
      circ(.95 + g, 0, .26, "#8a5a35"); ell(1.2 + g, 0, .16, .12, 0, "#6b4426");
      ctx.strokeStyle = "#5a3f27"; ctx.lineWidth = .07; ctx.lineCap = "round"; ctx.beginPath();
      for (const s of [-1, 1]) { ctx.moveTo(.9 + g, s * .12); ctx.lineTo(.75 + g, s * .5); ctx.lineTo(.55 + g, s * .62); ctx.moveTo(.78 + g, s * .42); ctx.lineTo(.95 + g, s * .62); } ctx.stroke();
    }); break;
    case "pumpjack": box(x, y, d.a, () => {
      const p = Math.sin(time * 1.8 + d.c) * .45;
      ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fillRect(-2.2, -.6, 4.8, 1.6);
      ctx.fillStyle = "#495057"; ctx.fillRect(-2.4, -.8, 4.6, 1.6); ctx.fillStyle = "#343a40"; ctx.fillRect(-.3, -.35, .6, .7);
      ctx.fillStyle = "#f59f00"; ctx.fillRect(-2.2 - p * .5, -.22, 4.2 + p, .44);
      ctx.fillStyle = "#e67700"; ctx.beginPath(); ctx.ellipse(2.1 + p * .5, 0, .55, .38, 0, 0, TAU); ctx.fill();
      circ(-2.1 - p * .5, 0, .55, "#343a40"); circ(-2.1 - p * .5, 0, .25, "#f59f00");
      ctx.fillStyle = "#212529"; ctx.fillRect(2.3, -.15, .6, .3);
    }); break;
    case "devil": {
      const cx = x + Math.cos(time * .4 + d.c) * 4, cy = y + Math.sin(time * .5 + d.c) * 4;
      ctx.strokeStyle = "rgba(205,170,115,.45)"; ctx.lineCap = "round";
      for (let k = 0; k < 4; k++) { ctx.lineWidth = .3 - k * .05; ctx.beginPath(); ctx.arc(cx + k * .15, cy - k * .25, .5 + k * .55, -time * 6 + k, -time * 6 + k + 3.6); ctx.stroke(); }
      circ(cx, cy, 2.5, "rgba(220,190,140,.15)");
      break;
    }
    case "mesa": {
      const pts = k => { const a = k / 14 * TAU, rr = (7 + hh(d.c * 31 + d.i, k) * 3.2) * r; return [Math.cos(a + d.a) * rr, Math.sin(a + d.a) * rr]; };
      const poly = (sc, ox, col) => { ctx.fillStyle = col; ctx.beginPath(); for (let k = 0; k < 14; k++) { const [px, py] = pts(k); ctx.lineTo(x + ox + px * sc, y + ox + py * sc); } ctx.closePath(); ctx.fill(); };
      poly(1.04, 2.2, "rgba(120,60,20,.25)"); poly(1, 0, "#b8693a"); poly(.86, -.3, "#c97d46"); poly(.66, -.5, "#d9935a"); poly(.4, -.6, "#e3a56b");
      break;
    }
    case "lighthouse": {
      for (let k = 0; k < 7; k++) circ(x + Math.cos(k * 1.9) * 2.6, y + Math.sin(k * 1.9) * 2.6, .6 + (k % 3) * .2, k % 2 ? "#8f9aa6" : "#a5afba");
      circ(x + 1.2, y + 1.2, 1.9, "rgba(0,0,0,.25)");
      for (let k = 4; k > 0; k--) circ(x, y, k * .45, k % 2 ? "#e03131" : "#f8f9fa");
      box(x, y, time * .9 + d.c, () => { const g = ctx.createLinearGradient(0, 0, 34, 0); g.addColorStop(0, "rgba(255,248,200,.42)"); g.addColorStop(1, "rgba(255,248,200,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -.4); ctx.lineTo(34, -5); ctx.lineTo(34, 5); ctx.lineTo(0, .4); ctx.closePath(); ctx.fill(); });
      circ(x, y, .55, "#ffe066"); circ(x, y, .3, "#fff9db");
      break;
    }
    case "church": box(x, y, d.a, () => {
      const L = 11 * r, W = 5 * r;
      ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(-L / 2 + 1, -W / 2 + 1, L, W); ctx.fillRect(-1.6 + 1, -W * .9 + 1, 3.2, W * 1.8);
      roofHalves(L, W, "#6c757d", "#5c636a");
      ctx.save(); ctx.rotate(PI / 2); roofHalves(W * 1.8, 3.2, "#6c757d", "#5c636a"); ctx.restore();
      const tx = L / 2 + 1.4; ctx.fillStyle = "#adb5bd"; ctx.fillRect(tx - 1.6, -1.6, 3.2, 3.2);
      const tri = (a, b, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(tx, 0); ctx.lineTo(tx + a[0], a[1]); ctx.lineTo(tx + b[0], b[1]); ctx.closePath(); ctx.fill(); };
      tri([-1.6, -1.6], [1.6, -1.6], "#2b8a3e"); tri([1.6, -1.6], [1.6, 1.6], "#237032"); tri([1.6, 1.6], [-1.6, 1.6], "#1b5e28"); tri([-1.6, 1.6], [-1.6, -1.6], "#2f9e44");
      ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = .12; ctx.beginPath(); ctx.moveTo(tx - .35, 0); ctx.lineTo(tx + .35, 0); ctx.moveTo(tx, -.25); ctx.lineTo(tx, .25); ctx.stroke();
    }); break;
    case "stall": box(x, y, d.a, () => {
      const c1 = UMB[d.c]; ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fillRect(-1.3, -.8, 3, 2);
      for (let k = 0; k < 6; k++) { ctx.fillStyle = k % 2 ? "#fff" : c1; ctx.fillRect(-1.5 + k * .5, -1, .5, 2); }
      ctx.fillStyle = "rgba(0,0,0,.12)"; ctx.fillRect(-1.5, 0, 3, 1);
      const fr = ["#ff6b6b", "#ffd43b", "#69db7c", "#ff922b"]; for (let k = 0; k < 6; k++) circ(-1.25 + k * .5, 1.25, .18, fr[(k + d.c) % 4]);
    }); break;
    case "scarecrow": box(x, y, d.a, () => {
      ell(.3, .3, 1.1, .3, 0, "rgba(0,0,0,.15)");
      capsule(0, -1.1, 0, 1.1, .08, "#7a5233"); circ(0, -1.15, .18, "#e8c15a"); circ(0, 1.15, .18, "#e8c15a");
      ell(0, 0, .3, .5, 0, ["#1971c2", "#c92a2a", "#2f9e44", "#e67700"][d.c]); circ(0, 0, .3, "#8d5524"); circ(0, 0, .18, "#a9743f");
      circ(1.8, .9, .16, "#212529"); circ(1.95, .9, .07, "#212529");
    }); break;
    case "skier": {
      const u = ((time * .12 + d.c * .29) % 1) * 2 - 1, px = x + Math.cos(d.a) * u * 9 + Math.sin(u * 6) * Math.sin(d.a) * 1.5, py = y + Math.sin(d.a) * u * 9 - Math.sin(u * 6) * Math.cos(d.a) * 1.5;
      const ang = d.a + Math.cos(u * 6) * .5;
      ctx.strokeStyle = "rgba(150,170,190,.5)"; ctx.lineWidth = .08; ctx.beginPath();
      for (let q = -1; q <= u; q += .05) { const qx = x + Math.cos(d.a) * q * 9 + Math.sin(q * 6) * Math.sin(d.a) * 1.5, qy = y + Math.sin(d.a) * q * 9 - Math.sin(q * 6) * Math.cos(d.a) * 1.5; ctx.lineTo(qx, qy); } ctx.stroke();
      box(px, py, ang, () => { ctx.strokeStyle = "#e03131"; ctx.lineWidth = .1; ctx.beginPath(); ctx.moveTo(-.8, -.15); ctx.lineTo(.9, -.15); ctx.moveTo(-.8, .15); ctx.lineTo(.9, .15); ctx.stroke(); });
      person(px, py, ang, d.c + 1, 0, 0);
      break;
    }
    case "volcano": {
      const Rv = 12 * r;
      circ(x + 3, y + 3, Rv, "rgba(0,0,0,.25)");
      const g = ctx.createRadialGradient(x - Rv * .2, y - Rv * .2, Rv * .1, x, y, Rv); g.addColorStop(0, "#9a7f72"); g.addColorStop(.5, "#6e5a52"); g.addColorStop(1, "#4a3c38");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, Rv, 0, TAU); ctx.fill();
      ctx.lineCap = "round";
      for (let k = 0; k < 3; k++) {
        const a0 = d.a + k * 2.1, pts = [];
        for (let q = 0; q <= 10; q++) { const rr = Rv * (.22 + q * .07), a = a0 + Math.sin(q * .9 + k) * .18; pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
        ctx.lineWidth = 1.1; ctx.strokeStyle = "#c2410c"; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let q = 2; q < pts.length; q += 2) ctx.lineTo(pts[q], pts[q + 1]); ctx.stroke();
        ctx.lineWidth = .45; ctx.strokeStyle = "#ffb03b"; ctx.setLineDash([1.2, 1.6]); ctx.lineDashOffset = -time * 1.5; ctx.stroke(); ctx.setLineDash([]);
      }
      const gl = .5 + .5 * Math.sin(time * 2.2 + d.c);
      ctx.strokeStyle = "rgba(255,255,255,.1)"; ctx.lineWidth = .3; for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.arc(x, y, Rv * (.3 + k * .2), 0, TAU); ctx.stroke(); }
      circ(x, y, Rv * .3, "#2a2222"); circ(x, y, Rv * .26 + gl * .4, "rgba(255,110,30," + (.5 + .3 * gl) + ")"); circ(x, y, Rv * .17, "#ff5a1f"); circ(x - .3, y - .3, Rv * .09, "#ffd27a");
      if (S.fx) for (let k = 0; k < 9; k++) { // Lava-Brocken fliegen raus und fallen zurück
        const ph = (time * .45 + k / 9) % 1, cyc = Math.floor(time * .45 + k / 9), a = hh(k + d.c * 17, cyc) * TAU, dist = ph * Rv * (.5 + hh(k, cyc + 3) * .6), hgt = Math.sin(ph * PI);
        circ(x + Math.cos(a) * dist + 1.2 * hgt, y + Math.sin(a) * dist + 1.2 * hgt, .4, "rgba(0,0,0," + .2 * (1 - hgt) + ")");
        circ(x + Math.cos(a) * dist, y + Math.sin(a) * dist, .35 + hgt * .45, ph < .7 ? "#ffb03b" : "#c2410c");
      }
      puffs(x, y, 7, 2.2, .12, .4, "70,62,60", d.c);
      break;
    }
    case "worksign": box(x, y, d.a, () => {
      capsule(0, 0, -.3, 0, .06, "#6c757d");
      ctx.fillStyle = "#e03131"; ctx.beginPath(); ctx.moveTo(.75, 0); ctx.lineTo(-.55, -.8); ctx.lineTo(-.55, .8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(.45, 0); ctx.lineTo(-.4, -.52); ctx.lineTo(-.4, .52); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#212529"; ctx.fillRect(-.25, -.05, .45, .1); circ(-.15, -.15, .08, "#212529");
      circ(.85, 0, .16, (time * 2.5) % 1 < .5 ? "#ffb300" : "#7a5a00");
    }); break;
  }
}
function balloonPos(d) { if (d.t0 === undefined) d.t0 = time; const u = (time - d.t0) * .7; return [d.x + Math.cos(d.a) * u, d.y + Math.sin(d.a) * u]; }
// Ballons schweben über allem (leicht vergrößert, mit Parallaxe)
function drawBalloon(d) {
  const [bx, by] = balloonPos(d), px = bx - 7 + (bx - cam.x) * .22, py = by - 7 + (by - cam.y) * .22, rr = 3.4 * d.s, c1 = UMB[d.c], c2 = UMB[(d.c + 2) % 4];
  for (let k = 0; k < 10; k++) { ctx.fillStyle = k % 2 ? c1 : c2; ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, rr, k * TAU / 10 + time * .1, (k + 1) * TAU / 10 + time * .1); ctx.closePath(); ctx.fill(); }
  const g = ctx.createRadialGradient(px - rr * .35, py - rr * .35, rr * .1, px, py, rr); g.addColorStop(0, "rgba(255,255,255,.45)"); g.addColorStop(.6, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,0,.25)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, rr, 0, TAU); ctx.fill();
  circ(px, py, rr * .14, shade(c1, -.3));
}

function drawObs(o, pass) {
  const x1 = o.x1, y1 = o.y1, r = o.r, rot = o.hit ? o.hit.rot : (o.a || 0);
  if (o.kind === "bake") {
    if (pass === 0) { ctx.fillStyle = "#b99a68"; ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.lineTo(o.ex2, o.ey2); ctx.lineTo(o.ex1, o.ey1); ctx.closePath(); ctx.fill(); if (o.k % 3 === 0) { circ((o.x2 + o.ex2) / 2, (o.y2 + o.ey2) / 2, .5, "rgba(120,90,50,.35)"); } return; }
    capsule(o.x1, o.y1, o.x2, o.y2, .07, "rgba(255,255,255,.7)");
    circ(o.x2 + .12, o.y2 + .12, .3, "rgba(0,0,0,.25)"); circ(o.x2, o.y2, .3, "#e03131"); circ(o.x2, o.y2, .19, "#fff"); circ(o.x2, o.y2, .1, "#e03131");
    if (o.k % 2 === 0) { const on = (time * 3 + o.k * .08) % 1 < .45; if (on) circ(o.x2, o.y2, .55, "rgba(255,190,40,.35)"); circ(o.x2, o.y2, .13, on ? "#ffd43b" : "#8a6a00"); }
    return;
  }
  if (pass === 0) return;
  switch (o.kind) {
    case "cone": box(x1, y1, rot, () => { shadow(0, 0, r); ctx.fillStyle = "#ff7a1a"; ctx.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2); circ(0, 0, r * .8, "#ff8c2e"); circ(0, 0, r * .5, "#fff"); circ(0, 0, r * .3, "#ff7a1a"); }); break;
    case "hay": drawDeco({ t: "hay", x: x1, y: y1, s: r / 1.1, i: 0 }); break;
    case "rock": shadow(x1, y1, r); circ(x1, y1, r, "#9a958d"); circ(x1 - r * .3, y1 - r * .3, r * .45, "rgba(255,255,255,.22)"); break;
    case "barrel": shadow(x1, y1, r); circ(x1, y1, r, "#d6452f"); ctx.strokeStyle = "#8f2a1c"; ctx.lineWidth = .1; ctx.beginPath(); ctx.arc(x1, y1, r * .65, 0, TAU); ctx.stroke(); circ(x1 + r * .3, y1 - r * .3, r * .15, "#333"); break;
    case "snowman": shadow(x1, y1, r); circ(x1, y1, r, "#ffffff"); circ(x1 + r * .2, y1 - r * .2, r * .6, "#f4f7fa"); circ(x1 + r * .45, y1 - r * .45, r * .14, "#ff8a2a"); break;
    case "log": capsule(o.x1 + .3, o.y1 + .3, o.x2 + .3, o.y2 + .3, r, "rgba(0,0,0,.2)"); capsule(o.x1, o.y1, o.x2, o.y2, r, "#7a5233"); capsule(o.x1, o.y1, o.x2, o.y2, r * .35, "#8f6440"); circ(o.x2, o.y2, r * .9, "#c9a27a"); circ(o.x2, o.y2, r * .45, "#a8805a"); break;
    case "barrier": { capsule(o.x1 + .3, o.y1 + .3, o.x2 + .3, o.y2 + .3, r, "rgba(0,0,0,.2)"); const n = Math.max(2, Math.round(Math.hypot(o.x2 - o.x1, o.y2 - o.y1) / .8)); for (let k = 0; k < n; k++) capsule(o.x1 + (o.x2 - o.x1) * k / n, o.y1 + (o.y2 - o.y1) * k / n, o.x1 + (o.x2 - o.x1) * (k + 1) / n, o.y1 + (o.y2 - o.y1) * (k + 1) / n, r, k % 2 ? "#ffffff" : "#e03131"); break; }
    case "digger": box(x1, y1, rot, () => {
      ctx.fillStyle = "rgba(0,0,0,.25)"; rrect(-1.3, -1.0, 2.9, 2.3, .3); ctx.fill();
      ctx.fillStyle = "#2b2b2b"; ctx.fillRect(-1.5, -1.15, 3, .5); ctx.fillRect(-1.5, .65, 3, .5);
      ctx.fillStyle = "rgba(255,255,255,.12)"; for (let k = 0; k < 7; k++) { ctx.fillRect(-1.45 + k * .42, -1.15, .12, .5); ctx.fillRect(-1.45 + k * .42, .65, .12, .5); }
      const sw = Math.sin(time * .9) * .7;
      ctx.save(); ctx.rotate(sw);
      ctx.fillStyle = paint(1.8, "#fab005"); rrect(-1.1, -.9, 2.1, 1.8, .3); ctx.fill();
      glassRect(.1, -.85, .7, .75, .12); ctx.fillStyle = "#5c636a"; ctx.fillRect(-1.05, -.6, .4, 1.2);
      const ex = 1.0 + (Math.sin(time * 1.8) + 1) * .4;
      ctx.fillStyle = "#e67700"; ctx.fillRect(.6, .15, ex + .5, .3); ctx.fillStyle = "#495057"; rrect(.6 + ex + .4, -.1, .55, .8, .1); ctx.fill();
      ctx.restore();
    }); break;
    case "car": box((o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2, o.a, () => drawVehicle("parked", 4.2, 2, "#8e99a6")); break;
  }
}
/* ---------- Fahrzeuge (Draufsicht, vorne = +x, Maße in m) ---------- */
const SHC = new Map();
function shade(h, f) { // f > 0 heller, f < 0 dunkler (nur #rrggbb)
  const key = h + f; let v = SHC.get(key); if (v) return v;
  const [r, g, b] = hex(h), k = f < 0 ? 0 : 255, q = Math.abs(f);
  v = `rgb(${r + (k - r) * q | 0},${g + (k - g) * q | 0},${b + (k - b) * q | 0})`; SHC.set(key, v); return v;
}
// Lack mit Wölbung: Kanten dunkel, Glanzstreifen auf der Mitte
function paint(Wd, col, y0) {
  const y = y0 || 0, g = ctx.createLinearGradient(0, y - Wd / 2, 0, y + Wd / 2);
  g.addColorStop(0, shade(col, -.34)); g.addColorStop(.16, col); g.addColorStop(.36, shade(col, .24)); g.addColorStop(.6, col); g.addColorStop(1, shade(col, -.42));
  return g;
}
function tire(x, y, tw, th, rot) {
  ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot);
  ctx.fillStyle = "#15171b"; rrect(-tw / 2, -th / 2, tw, th, Math.min(th, tw) * .3); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.1)"; for (let k = 1; k < 5; k++) ctx.fillRect(-tw / 2 + k * tw / 5 - .03, -th / 2 + .04, .06, th - .08);
  ctx.restore();
}
function softShadow(L, Wd, r) {
  ctx.fillStyle = "rgba(0,0,0,.13)"; rrect(-L / 2 + .05, -Wd / 2 + .1, L + .55, Wd + .5, r + .3); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,.22)"; rrect(-L / 2 + .2, -Wd / 2 + .25, L + .12, Wd + .08, r); ctx.fill();
}
function glassRect(x, y, w, h, r) {
  const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, "#4a6480"); g.addColorStop(.45, "#1a2532"); g.addColorStop(1, "#2c3d50");
  ctx.fillStyle = g; rrect(x, y, w, h, r); ctx.fill();
}
function glint(x1, y1, x2, y2) { ctx.strokeStyle = "rgba(255,255,255,.42)"; ctx.lineWidth = .07; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
function lamps(L, Wd, brake, round, tailW, o) {
  const hl = L / 2, hw = Wd / 2;
  if (round) for (const s of [-1, 1]) { circ(hl - .3, s * (hw - .42), .21, "#d9d4c2"); circ(hl - .3, s * (hw - .42), .14, "#fffbe0"); }
  else { ctx.fillStyle = "#fff6c8"; rrect(hl - .22, -hw + .18, .17, .52, .07); ctx.fill(); rrect(hl - .22, hw - .7, .17, .52, .07); ctx.fill(); }
  const tw = tailW || .45;
  if (brake) for (const s of [-1, 1]) ell(-hl - .08, s * (hw - .2 - tw / 2), .6, .42, 0, "rgba(255,50,40,.32)");
  ctx.fillStyle = brake ? "#ff3b30" : "#9e2219"; rrect(-hl + .02, -hw + .18, .15, tw, .05); ctx.fill(); rrect(-hl + .02, hw - .18 - tw, .15, tw, .05); ctx.fill();
  // Blinker (Verkehr beim Spurwechsel)
  if (o && o.blink && (time * 2.6) % 1 < .5) { const s = o.blink; for (const x of [hl - .2, -hl + .1]) { circ(x, s * (hw - .08), .32, "rgba(255,170,0,.35)"); circ(x, s * (hw - .08), .14, "#ffb300"); } }
}
function mirrors(x, hw, col) { for (const s of [-1, 1]) ell(x, s * (hw + .05), .17, .1, s * .35, shade(col, -.25)); }
// Normales Auto: Haube, Scheibenring, Dach, Kofferraum
function carBody(L, Wd, col, o) {
  const hl = L / 2, hw = Wd / 2, rad = Math.min(.62, Wd * .3);
  ctx.fillStyle = paint(Wd, col); rrect(-hl, -hw + .05, L, Wd - .1, rad); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.32)"; ctx.lineWidth = .05; ctx.stroke();
  const xf = hl - o.hood, xb = -hl + o.trunk;
  glassRect(xb, -hw + .2, xf - xb, Wd - .4, .42);
  const rf = xf - o.ws, rb = xb + o.rw;
  ctx.fillStyle = paint(Wd - .56, o.roof || col); rrect(rb, -hw + .28, rf - rb, Wd - .56, .32); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.13)"; rrect(rb + .15, -hw + .4, Math.max(.1, rf - rb - .3), .2, .1); ctx.fill();
  glint(xf - .1, -hw * .55, rf + .1, -hw * .12); glint(xb + .08, hw * .2, rb - .06, hw * .5);
  ctx.strokeStyle = "rgba(0,0,0,.22)"; ctx.lineWidth = .04; ctx.beginPath();
  ctx.moveTo(xf + .12, -hw * .52); ctx.lineTo(hl - .25, -hw * .4); ctx.moveTo(xf + .12, hw * .52); ctx.lineTo(hl - .25, hw * .4);
  const xd = (rf + rb) / 2; for (const s of [-1, 1]) { ctx.moveTo(xd, s * (hw - .06)); ctx.lineTo(xd, s * (hw - .2)); ctx.moveTo(xf - .02, s * (hw - .06)); ctx.lineTo(xf - .02, s * (hw - .2)); }
  ctx.stroke();
  mirrors(xf - .2, hw, col);
  return { xf, xb, rf, rb };
}
function wheels4(L, Wd, st, fx, rx, tw, th, rw) {
  const hw = Wd / 2;
  tire(fx, -hw + .02, tw, th, st); tire(fx, hw - .02, tw, th, st);
  tire(rx, -hw + .02, rw || tw, th * (rw ? 1.25 : 1)); tire(rx, hw - .02, rw || tw, th * (rw ? 1.25 : 1));
}
function smokeStack(x, y, seed) { // kleine Abgaswölkchen, nur Optik
  for (let k = 0; k < 3; k++) { const ph = (time * .9 + k / 3 + seed * .13) % 1; circ(x - ph * 1.6, y + Math.sin(ph * 6 + seed) * .25, .14 + ph * .45, "rgba(70,70,75," + (.4 * (1 - ph)) + ")"); }
}
function drawVehicle(id, L, Wd, col, roof, steer, brake, o) {
  const hl = L / 2, hw = Wd / 2, st = (steer || 0) * .45;
  switch (id) {
    case "kombi": {
      softShadow(L, Wd, .6); wheels4(L, Wd, st, L * .31, -L * .31, .78, .36);
      const p = carBody(L, Wd, col, { hood: 1.15, ws: .55, trunk: .14, rw: .34, roof });
      ctx.strokeStyle = "#d3d9e0"; ctx.lineWidth = .08; ctx.beginPath(); for (const s of [-1, 1]) { ctx.moveTo(p.rb + .08, s * (hw - .42)); ctx.lineTo(p.rf - .08, s * (hw - .42)); } ctx.stroke();
      ctx.lineWidth = .05; ctx.beginPath(); for (const x of [p.rb + .5, p.rf - .5]) { ctx.moveTo(x, -hw + .42); ctx.lineTo(x, hw - .42); } ctx.stroke();
      lamps(L, Wd, brake, false, .5, o); break;
    }
    case "muscle": {
      softShadow(L, Wd, .55); wheels4(L, Wd, st, L * .3, -L * .3, .8, .38, .92);
      const p = carBody(L, Wd, col, { hood: 1.7, ws: .5, trunk: .62, rw: .72, roof });
      ctx.fillStyle = "rgba(255,255,255,.93)";
      for (const y of [-.38, .16]) { ctx.fillRect(p.xf + .04, y, hl - p.xf - .14, .22); ctx.fillRect(-hl + .1, y, p.xb + hl - .14, .22); ctx.fillRect(p.rb, y, p.rf - p.rb, .22); }
      ctx.fillStyle = shade(col, -.32); rrect(p.xf + .3, -.3, .8, .6, .14); ctx.fill(); ctx.fillStyle = "#121214"; rrect(p.xf + .9, -.22, .16, .44, .05); ctx.fill();
      for (const s of [-1, 1]) { ctx.fillStyle = "#1b1b1e"; ctx.fillRect(p.xf - .2, s * (hw - .12) - .04, .5, .08); }
      ctx.fillStyle = "#1c1c20"; rrect(-hl + .2, -hw + .02, .3, Wd - .04, .1); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fillRect(-hl + .25, -hw + .1, .08, Wd - .2);
      circ(-hl - .06, -.5, .1, "#9aa0a6"); circ(-hl - .06, .5, .1, "#9aa0a6");
      if (o && o.boost) for (const s of [-1, 1]) { const f = .6 + Math.random() * .5; ell(-hl - .25 - f * .4, s * .5, f * .5, .14, 0, "#ff8c1a"); ell(-hl - .2 - f * .2, s * .5, f * .25, .08, 0, "#fff3a0"); }
      lamps(L, Wd, brake, false, .62, o); break;
    }
    case "bus": {
      softShadow(L, Wd, .75);
      tire(hl - .9, -hw + .04, .74, .36, st); tire(hl - .9, hw - .04, .74, .36, st); tire(-hl + .95, -hw + .04, .74, .36); tire(-hl + .95, hw - .04, .74, .36);
      ctx.fillStyle = paint(Wd, roof); rrect(-hl, -hw + .05, L, Wd - .1, .8); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = .05; ctx.stroke();
      glassRect(-hl + .3, -hw + .17, L - .88, Wd - .34, .5);
      ctx.fillStyle = paint(Wd - .6, col); rrect(-hl + .42, -hw + .3, L - 1.32, Wd - .6, .42); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.35)"; rrect(-hl + .6, -hw + .42, L - 1.7, .16, .08); ctx.fill();
      ctx.fillStyle = "rgba(40,62,84,.8)"; for (let k = 0; k < 7; k++) for (const s of [-1, 1]) { rrect(-hl + .62 + k * .47, s > 0 ? hw - .5 : -hw + .38, .3, .12, .04); ctx.fill(); }
      ctx.fillStyle = col; ctx.fillRect(hl - .92, -.05, .36, .1);
      glint(hl - .6, -hw * .5, hl - .88, -hw * .1); glint(hl - .6, hw * .15, hl - .88, hw * .5);
      ctx.strokeStyle = "#454a52"; ctx.lineWidth = .07; ctx.strokeRect(-hl + .7, -hw + .62, 1.9, Wd - 1.24);
      ctx.beginPath(); for (let k = 1; k < 4; k++) { ctx.moveTo(-hl + .7 + k * .475, -hw + .62); ctx.lineTo(-hl + .7 + k * .475, hw - .62); } ctx.stroke();
      ctx.fillStyle = "#8a5a35"; rrect(-hl + .85, -.42, .85, .55, .08); ctx.fill(); ctx.fillStyle = "#6b4426"; ctx.fillRect(-hl + .85, -.18, .85, .06);
      ctx.fillStyle = "#3d6fb6"; rrect(-hl + 1.78, -.08, .62, .5, .06); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = .09; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(hl - .1, -.32); ctx.lineTo(hl - .3, 0); ctx.lineTo(hl - .1, .32); ctx.stroke();
      mirrors(hl - .75, hw, roof);
      lamps(L, Wd, brake, true, .4, o); break;
    }
    case "kart": return drawKart(L, Wd, col, st, o);
    case "sedan": case "parked": {
      softShadow(L, Wd, .6); wheels4(L, Wd, st, L * .3, -L * .3, .74, .34);
      carBody(L, Wd, col, { hood: 1.08, ws: .5, trunk: .78, rw: .42 });
      lamps(L, Wd, brake, false, .45, o); break;
    }
    case "pickup": {
      softShadow(L, Wd, .5); wheels4(L, Wd, st, hl - 1.0, -hl + 1.05, .8, .4);
      ctx.fillStyle = paint(Wd, col); rrect(-hl, -hw + .05, L, Wd - .1, .45); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.32)"; ctx.lineWidth = .05; ctx.stroke();
      const xf = hl - 1.05; glassRect(xf - 1.35, -hw + .2, 1.35, Wd - .4, .3);
      ctx.fillStyle = paint(Wd - .56, col); rrect(xf - 1.15, -hw + .28, .95, Wd - .56, .25); ctx.fill(); glint(xf - .1, -hw * .5, xf - .3, -hw * .1);
      const bx = -hl + .15, bl = xf - 1.55 - bx;
      ctx.fillStyle = "#2b2f35"; rrect(bx, -hw + .22, bl, Wd - .44, .08); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.08)"; ctx.lineWidth = .05; ctx.beginPath(); for (let k = 1; k < 5; k++) { ctx.moveTo(bx, -hw + .22 + k * (Wd - .44) / 5); ctx.lineTo(bx + bl, -hw + .22 + k * (Wd - .44) / 5); } ctx.stroke();
      const sd = o ? o.seed : 1;
      if (sd % 3 === 0) { circ(bx + .55, -.3, .38, "#3b6ea5"); circ(bx + .55, -.3, .2, "#4f86c0"); ctx.fillStyle = "#b07a45"; ctx.fillRect(bx + 1.1, -.1, .7, .65); }
      else if (sd % 3 === 1) { ctx.fillStyle = "#e8c15a"; rrect(bx + .2, -.6, 1.5, 1.15, .2); ctx.fill(); ctx.strokeStyle = "#c79a3a"; ctx.lineWidth = .06; ctx.beginPath(); ctx.moveTo(bx + .2, -.05); ctx.lineTo(bx + 1.7, -.05); ctx.stroke(); }
      else { ctx.fillStyle = "#b07a45"; ctx.fillRect(bx + .15, -.55, .75, .75); ctx.fillStyle = "#9a6a3c"; ctx.fillRect(bx + 1.0, -.15, .7, .7); ctx.strokeStyle = "#7a5230"; ctx.lineWidth = .05; ctx.strokeRect(bx + .15, -.55, .75, .75); ctx.strokeRect(bx + 1.0, -.15, .7, .7); }
      mirrors(xf - .25, hw, col); lamps(L, Wd, brake, false, .45, o); break;
    }
    case "van": {
      softShadow(L, Wd, .5); wheels4(L, Wd, st, hl - .85, -hl + .95, .76, .36);
      ctx.fillStyle = paint(Wd, col); rrect(-hl, -hw + .05, L, Wd - .1, .45); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.32)"; ctx.lineWidth = .05; ctx.stroke();
      glassRect(hl - 1.15, -hw + .2, .5, Wd - .4, .22); glint(hl - .7, -hw * .5, hl - 1.05, -hw * .1);
      ctx.fillStyle = paint(Wd - .4, col); rrect(-hl + .12, -hw + .2, L - 1.3, Wd - .4, .25); ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.12)"; ctx.lineWidth = .05; ctx.beginPath(); for (let k = 1; k < 7; k++) { const x = -hl + .12 + k * (L - 1.3) / 7; ctx.moveTo(x, -hw + .3); ctx.lineTo(x, hw - .3); } ctx.stroke();
      const sc = (o ? o.seed : 0) % 3, lc = ["#e03131", "#1971c2", "#2f9e44"][sc];
      circ(-.4, 0, .5, lc); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-.15, 0); ctx.lineTo(-.6, -.25); ctx.lineTo(-.6, .25); ctx.closePath(); ctx.fill();
      mirrors(hl - .85, hw, col); lamps(L, Wd, brake, false, .5, o); break;
    }
    case "camper": {
      softShadow(L, Wd, .55); wheels4(L, Wd, st, hl - 1.0, -hl + 1.5, .8, .38);
      ctx.fillStyle = paint(Wd, "#f1efe8"); rrect(-hl, -hw + .05, L, Wd - .1, .5); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = .05; ctx.stroke();
      ctx.fillStyle = col; ctx.fillRect(-hl + .15, -hw + .06, L - 1.2, .14); ctx.fillRect(-hl + .15, hw - .2, L - 1.2, .14);
      ctx.fillStyle = paint(Wd - .2, col); rrect(hl - 1.0, -hw + .1, 1.0, Wd - .2, .45); ctx.fill();
      glassRect(hl - .9, -hw + .25, .42, Wd - .5, .2); glint(hl - .52, -hw * .5, hl - .85, -hw * .1);
      ctx.fillStyle = "#e4e1d8"; rrect(-hl + .25, -hw + .32, L - 1.35, Wd - .64, .3); ctx.fill();
      ctx.fillStyle = "#cfd6de"; rrect(hl - 2.0, -.35, .7, .7, .1); ctx.fill(); rrect(-hl + .6, -.3, .55, .6, .1); ctx.fill();
      ctx.fillStyle = "#24446e"; ctx.fillRect(-1.3, -.7, 1.4, 1.0); ctx.strokeStyle = "rgba(255,255,255,.3)"; ctx.lineWidth = .03; ctx.beginPath();
      for (let k = 1; k < 4; k++) { ctx.moveTo(-1.3 + k * .35, -.7); ctx.lineTo(-1.3 + k * .35, .3); } ctx.moveTo(-1.3, -.2); ctx.lineTo(.1, -.2); ctx.stroke();
      ctx.strokeStyle = "#2c2f35"; ctx.lineWidth = .08; for (const y of [-.45, .3]) { ctx.beginPath(); ctx.arc(-hl - .25, y - .22, .2, 0, TAU); ctx.moveTo(-hl - .25, y); ctx.arc(-hl - .25, y + .22, .2, -PI / 2, TAU - PI / 2); ctx.stroke(); }
      mirrors(hl - .7, hw, "#f1efe8"); lamps(L, Wd, brake, false, .5, o); break;
    }
    case "truck": case "logtruck": {
      softShadow(L, Wd, .3);
      tire(hl - 1.0, -hw + .02, .95, .42, st); tire(hl - 1.0, hw - .02, .95, .42, st);
      for (const x of [-hl + 1.1, -hl + 2.15, hl - 3.6]) { tire(x, -hw + .02, .95, .46); tire(x, hw - .02, .95, .46); }
      if (id === "truck") {
        ctx.fillStyle = paint(Wd, "#e9ecef"); rrect(-hl, -hw, L - 2.45, Wd, .15); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.28)"; ctx.lineWidth = .05; ctx.stroke();
        ctx.strokeStyle = "rgba(0,0,0,.08)"; ctx.beginPath(); for (let x = -hl + .6; x < hl - 2.6; x += .6) { ctx.moveTo(x, -hw + .1); ctx.lineTo(x, hw - .1); } ctx.stroke();
        ctx.fillStyle = col; ctx.fillRect(-hl + .05, -.32, L - 2.6, .64);
        circ(-.7, 0, .62, "#fff"); circ(-.7, 0, .48, col); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-.4, 0); ctx.lineTo(-.9, -.28); ctx.lineTo(-.9, .28); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = "#3b3f46"; ctx.fillRect(-hl, -hw + .25, L - 2.45, Wd - .5);
        const lc = ["#8a5a35", "#9c6a3f", "#7a4d2c", "#a8754a"];
        for (let k = 0; k < 4; k++) { const y = -hw + .55 + k * (Wd - 1.1) / 3; capsule(-hl + .25, y, hl - 2.75, y, .3, lc[k]); ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = .06; ctx.beginPath(); ctx.moveTo(-hl + .3, y - .12); ctx.lineTo(hl - 2.8, y - .12); ctx.stroke(); circ(-hl + .25, y, .27, "#d8b68a"); circ(-hl + .25, y, .14, "#b8915f"); }
        ctx.fillStyle = "#24272c"; for (let x = -hl + .8; x < hl - 2.6; x += 1.6) { ctx.fillRect(x, -hw + .05, .14, .22); ctx.fillRect(x, hw - .27, .14, .22); }
      }
      const cx = hl - 2.3;
      ctx.fillStyle = paint(Wd, col); rrect(cx, -hw + .05, 2.3, Wd - .1, .35); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = .05; ctx.stroke();
      glassRect(hl - .5, -hw + .18, .32, Wd - .36, .1);
      ctx.fillStyle = paint(Wd - .5, col); rrect(cx + .25, -hw + .25, 1.55, Wd - .5, .3); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.22)"; rrect(cx + .4, -hw + .4, 1.2, .18, .08); ctx.fill();
      ctx.fillStyle = "#ffb300"; for (let k = 0; k < 4; k++) circ(hl - .62, -.55 + k * .37, .07, "#ffb300");
      mirrors(hl - .45, hw + .1, col); lamps(L, Wd, brake, false, .4, o); break;
    }
    case "tractor": {
      ctx.fillStyle = "rgba(0,0,0,.22)"; rrect(-hl + .2, -hw - .1, L + .1, Wd + .45, .4); ctx.fill();
      tire(-.95, -hw - .08, 1.5, .62); tire(-.95, hw + .08, 1.5, .62); tire(1.15, -hw + .32, .82, .36, st); tire(1.15, hw - .32, .82, .36, st);
      ctx.fillStyle = paint(1.05, col); rrect(-.3, -.52, hl + .3, 1.04, .22); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = .05; ctx.stroke();
      ctx.fillStyle = "#2b2b2b"; ctx.fillRect(hl - .12, -.38, .1, .76);
      ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = .04; ctx.beginPath(); for (let k = 0; k < 4; k++) { ctx.moveTo(.3 + k * .25, -.4); ctx.lineTo(.3 + k * .25, -.2); ctx.moveTo(.3 + k * .25, .2); ctx.lineTo(.3 + k * .25, .4); } ctx.stroke();
      circ(.72, -.28, .13, "#2c2c2c"); circ(.72, -.28, .07, "#555");
      for (const s of [-1, 1]) { ctx.fillStyle = paint(.6, col, s * (hw - .05)); rrect(-1.75, s * (hw - .05) - .3, 1.6, .6, .25); ctx.fill(); }
      ctx.fillStyle = "#2a3442"; rrect(-1.7, -hw + .3, 1.45, Wd - .6, .15); ctx.fill();
      ctx.fillStyle = paint(Wd - .5, "#f1f3f5"); rrect(-1.62, -hw + .28, 1.3, Wd - .56, .2); ctx.fill();
      ctx.fillStyle = "#ffb300"; circ(-1.0, 0, .1, (time * 3) % 1 < .5 ? "#ffcc33" : "#b8860b");
      ctx.fillStyle = "#fff6c8"; ctx.fillRect(hl - .2, -.42, .12, .2); ctx.fillRect(hl - .2, .22, .12, .2);
      ctx.fillStyle = "#555"; ctx.fillRect(-hl - .35, -.08, .45, .16);
      if (o) smokeStack(.72, -.28, o.seed);
      break;
    }
    case "plow": {
      softShadow(L, Wd, .3);
      for (const x of [hl - 1.2, -hl + 1.2]) { tire(x, -hw + .02, 1.0, .46, x > 0 ? st : 0); tire(x, hw - .02, 1.0, .46, x > 0 ? st : 0); }
      ctx.fillStyle = paint(Wd, "#9aa3ad"); rrect(-hl, -hw + .1, L - 2.3, Wd - .2, .2); ctx.fill();
      ctx.fillStyle = "#6c757d"; ctx.beginPath(); ctx.moveTo(-hl + .3, -.8); ctx.lineTo(hl - 2.8, -.5); ctx.lineTo(hl - 2.8, .5); ctx.lineTo(-hl + .3, .8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#f8f9fa"; ell(-hl + 1.6, 0, 1.2, .55, 0, "#f8f9fa");
      ctx.fillStyle = paint(Wd, col); rrect(hl - 2.3, -hw + .05, 2.3, Wd - .1, .35); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = .05; ctx.stroke();
      glassRect(hl - .55, -hw + .2, .32, Wd - .4, .1); ctx.fillStyle = paint(Wd - .5, col); rrect(hl - 2.05, -hw + .25, 1.45, Wd - .5, .3); ctx.fill();
      const on = (time * 2.2) % 1 < .5; ell(hl - 1.3, 0, 2.2, 1.6, 0, on ? "rgba(255,190,40,.28)" : "rgba(255,190,40,.08)"); circ(hl - 1.3, 0, .2, on ? "#ffd43b" : "#a0700b");
      box(hl + .35, 0, .28, () => { ctx.fillStyle = "#d9480f"; rrect(-.16, -1.7, .32, 3.4, .1); ctx.fill(); ctx.fillStyle = "#fff"; for (let k = 0; k < 5; k++) ctx.fillRect(-.16, -1.6 + k * .7, .32, .25); ctx.fillStyle = "rgba(255,255,255,.85)"; ell(.4, 1.5, .55, .35, 0, "rgba(255,255,255,.85)"); });
      mirrors(hl - .45, hw + .1, col); lamps(L, Wd, brake, false, .4, o); break;
    }
    case "dumper": {
      ctx.fillStyle = "rgba(0,0,0,.24)"; rrect(-hl + .2, -hw + .2, L + .2, Wd + .2, .3); ctx.fill();
      for (const x of [hl - 1.3, -hl + 1.4]) { tire(x, -hw + .05, 1.4, .7, x > 0 ? st : 0); tire(x, hw - .05, 1.4, .7, x > 0 ? st : 0); }
      ctx.fillStyle = paint(Wd - .3, col); rrect(-hl, -hw + .15, L - 1.7, Wd - .3, .25); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = .06; ctx.stroke();
      ctx.fillStyle = "#4a4040"; rrect(-hl + .25, -hw + .4, L - 2.2, Wd - .8, .15); ctx.fill();
      const rc = ["#6b6262", "#857a78", "#5a5050"]; for (let k = 0; k < 11; k++) circ(-hl + .7 + (k * 1.37) % (L - 2.9), -hw + .7 + (k * .83) % (Wd - 1.4), .32 + (k % 3) * .08, rc[k % 3]);
      for (let k = 0; k < 3; k++) circ(-hl + 1 + k * 1.2, -.2 + (k % 2) * .5, .1, (time * 2 + k) % 1 < .6 ? "#ff8c2a" : "#c0392b");
      ctx.strokeStyle = shade(col, -.3); ctx.lineWidth = .08; ctx.beginPath(); for (let k = 1; k < 4; k++) { const x = -hl + k * (L - 1.7) / 4; ctx.moveTo(x, -hw + .17); ctx.lineTo(x, -hw + .38); ctx.moveTo(x, hw - .17); ctx.lineTo(x, hw - .38); } ctx.stroke();
      ctx.fillStyle = paint(Wd - .3, col); rrect(hl - 1.65, -hw + .15, 1.65, Wd - .3, .3); ctx.fill();
      ctx.fillStyle = "#2a3442"; rrect(hl - 1.5, -hw + .3, 1.0, 1.05, .15); ctx.fill(); ctx.fillStyle = paint(.9, "#f1f3f5", -hw + .82); rrect(hl - 1.42, -hw + .37, .8, .9, .12); ctx.fill();
      ctx.fillStyle = "#2b2b2b"; for (let k = 0; k < 4; k++) ctx.fillRect(hl - 1.3 + k * .3, .2, .14, .9);
      lamps(L, Wd, brake, false, .4, o); if (o) smokeStack(hl - .4, -hw + .4, o.seed); break;
    }
  }
}
function drawKart(L, Wd, col, st, o) {
  const hl = L / 2, hw = Wd / 2;
  ctx.fillStyle = "rgba(0,0,0,.22)"; rrect(-hl + .15, -hw + .2, L, Wd, .4); ctx.fill();
  ctx.strokeStyle = "#8d949c"; ctx.lineWidth = .08; ctx.lineJoin = "round"; ctx.beginPath();
  ctx.moveTo(hl - .45, -hw + .38); ctx.lineTo(-hl + .4, -hw + .3); ctx.lineTo(-hl + .4, hw - .3); ctx.lineTo(hl - .45, hw - .38); ctx.closePath();
  ctx.moveTo(hl - .55, -hw + .1); ctx.lineTo(hl - .55, hw - .1); ctx.moveTo(-hl + .55, -hw); ctx.lineTo(-hl + .55, hw); ctx.stroke();
  tire(hl - .55, -hw + .13, .52, .34, st); tire(hl - .55, hw - .13, .52, .34, st); tire(-hl + .55, -hw + .08, .64, .5); tire(-hl + .55, hw - .08, .64, .5);
  for (const s of [-1, 1]) { ctx.fillStyle = paint(.32, col, s * (hw - .4)); rrect(-.6, s * (hw - .4) - .16, 1.05, .32, .14); ctx.fill(); }
  ctx.fillStyle = paint(.8, col); ctx.beginPath(); ctx.moveTo(hl - .25, -hw + .32); ctx.quadraticCurveTo(hl + .2, 0, hl - .25, hw - .32); ctx.lineTo(hl - .95, .26); ctx.lineTo(hl - .95, -.26); ctx.closePath(); ctx.fill();
  circ(hl - .45, 0, .2, "#fff");
  ctx.save(); ctx.translate(hl - .45, 0); ctx.rotate(PI / 2); ctx.scale(.02, .02); ctx.fillStyle = "#111"; ctx.font = "800 18px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillText("7", 0, 6.5); ctx.restore();
  ctx.fillStyle = "#5b6169"; rrect(-hl + .12, -.4, .5, .5, .08); ctx.fill(); ctx.fillStyle = "#3d4248"; ctx.fillRect(-hl + .2, -.32, .34, .08);
  capsule(-hl + .2, .32, -hl - .05, .32, .07, "#a5abb1");
  capsule(-hl + .05, -hw + .25, -hl + .05, hw - .25, .06, "#7d848b");
  ctx.fillStyle = "#1f1f22"; rrect(-.78, -.36, .72, .72, .22); ctx.fill();
  const wx = .32; ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = .09; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(wx + st * .35, -.22); ctx.lineTo(wx - st * .35, .22); ctx.stroke();
  ctx.strokeStyle = "#2b3440"; ctx.lineWidth = .14; ctx.beginPath(); ctx.moveTo(-.3, -.32); ctx.lineTo(wx + st * .3, -.2); ctx.moveTo(-.3, .32); ctx.lineTo(wx - st * .3, .2); ctx.stroke();
  ell(-.35, 0, .26, .4, 0, "#2b3440");
  circ(-.3, 0, .27, "#ffd23f"); ctx.fillStyle = col; ctx.fillRect(-.56, -.06, .52, .12);
  ctx.fillStyle = "#1d2733"; ctx.beginPath(); ctx.arc(-.3, 0, .27, -1.05, 1.05); ctx.arc(-.3, 0, .15, 1.05, -1.05, true); ctx.closePath(); ctx.fill();
  circ(-.38, -.1, .06, "rgba(255,255,255,.6)");
  if (o && o.boost) { const f = .5 + Math.random() * .4; ell(-hl - .2 - f * .3, .32, f * .4, .1, 0, "#ff8c1a"); }
}
// Anhänger mit Heuballen (hinter dem Traktor)
function drawTrailer(L, Wd, o) {
  const hl = L / 2, hw = Wd / 2;
  ctx.fillStyle = "rgba(0,0,0,.2)"; rrect(-hl + .2, -hw + .2, L, Wd, .2); ctx.fill();
  for (const x of [-.55, .55]) { tire(x, -hw + .02, .8, .34); tire(x, hw - .02, .8, .34); }
  ctx.fillStyle = "#9c4a2a"; rrect(-hl, -hw + .1, L, Wd - .2, .12); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.22)"; ctx.lineWidth = .04; ctx.beginPath(); for (let k = 1; k < 6; k++) { ctx.moveTo(-hl, -hw + .1 + k * (Wd - .2) / 6); ctx.lineTo(hl, -hw + .1 + k * (Wd - .2) / 6); } ctx.stroke();
  const n = o.seed % 2 ? 3 : 2;
  for (let kx = 0; kx < n; kx++) for (const s of [-1, 1]) {
    const x = -hl + .3 + (kx + .5) * (L - .6) / n, w = (L - .6) / n - .12;
    ctx.fillStyle = "#e8c15a"; rrect(x - w / 2, s > 0 ? .06 : -hw + .25, w, hw - .3, .12); ctx.fill();
    ctx.strokeStyle = "#c79a3a"; ctx.lineWidth = .05; ctx.beginPath(); ctx.moveTo(x - w / 4, s > 0 ? .1 : -hw + .3); ctx.lineTo(x - w / 4, s > 0 ? hw - .3 : -.1); ctx.moveTo(x + w / 4, s > 0 ? .1 : -hw + .3); ctx.lineTo(x + w / 4, s > 0 ? hw - .3 : -.1); ctx.stroke();
  }
  ctx.fillStyle = "#9e2219"; ctx.fillRect(-hl + .02, -hw + .15, .12, .3); ctx.fillRect(-hl + .02, hw - .45, .12, .3);
  capsule(hl, 0, hl + .8, 0, .06, "#444");
}

/* ---------- Boost-Feld: leuchtende Platte mit Lauflicht, Puls-Ringen und Funken ---------- */
function chevron(x) { ctx.beginPath(); ctx.moveTo(x - .45, -.85); ctx.lineTo(x + .35, 0); ctx.lineTo(x - .45, .85); ctx.stroke(); }
function drawPad(p) {
  const hit = p.hit, pu = .5 + .5 * Math.sin(time * 6 + p.i);
  box(p.x, p.y, p.a, () => {
    if (!hit) {
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 5.8); g.addColorStop(0, "rgba(90,200,255," + (.5 + .2 * pu) + ")"); g.addColorStop(.55, "rgba(90,200,255," + (.18 + .08 * pu) + ")"); g.addColorStop(1, "rgba(90,200,255,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 5.8, 4.8, 0, 0, TAU); ctx.fill();
      for (let k = 0; k < 2; k++) {
        const u = (time * 1.1 + k * .5 + p.i * .07) % 1;
        ctx.globalAlpha = (1 - u) * .75; ctx.strokeStyle = "#a5e4ff"; ctx.lineWidth = .2;
        rrect(-2.8 - u * 2.2, -1.9 - u * 1.8, 5.6 + u * 4.4, 3.8 + u * 3.6, .6 + u); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "rgba(0,0,0,.25)"; rrect(-2.45, -1.55, 5.2, 3.4, .55); ctx.fill();
    const g2 = ctx.createLinearGradient(-2.6, 0, 2.6, 0);
    g2.addColorStop(0, hit ? "#2b4a66" : "#0a3d8f"); g2.addColorStop(.6, hit ? "#33597a" : "#1478e0"); g2.addColorStop(1, hit ? "#3b6a8a" : "#3fd6ff");
    ctx.fillStyle = g2; rrect(-2.6, -1.7, 5.2, 3.4, .55); ctx.fill();
    ctx.lineWidth = .18; ctx.strokeStyle = hit ? "rgba(255,255,255,.25)" : "#d4f4ff"; ctx.stroke();
    ctx.lineWidth = .07; ctx.strokeStyle = "rgba(255,255,255,.35)"; rrect(-2.3, -1.4, 4.6, 2.8, .4); ctx.stroke();
    if (!hit) { ctx.fillStyle = "rgba(255,255,255,.18)"; rrect(-2.4, -1.5, 4.8, .5, .25); ctx.fill(); }
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (let k = 0; k < 3; k++) {
      const lit = hit ? .25 : .35 + .65 * Math.max(0, Math.sin(time * 9 - k * 1.3)), x = -1.3 + k * 1.15;
      if (!hit && lit > .65) { ctx.strokeStyle = "rgba(170,235,255," + (lit - .45) + ")"; ctx.lineWidth = .6; chevron(x); }
      ctx.strokeStyle = "rgba(255,255,255," + lit + ")"; ctx.lineWidth = .28; chevron(x);
    }
    if (!hit) for (let k = 0; k < 5; k++) { const u = (time * .9 + k * .2 + p.i * .13) % 1; circ(-2.3 + u * 4.8, Math.sin(k * 2.1 + p.i) * 1.25, .12 * (1 - u) + .04, "rgba(225,250,255," + (1 - u) + ")"); }
  });
}

/* ---------- Bodendetails: Grasbüschel, Sandrippel, Glitzerschnee, Laub, glühende Risse ---------- */
const GD = { wiese: "grass", dorf: "grass", wald: "moss", wueste: "ripple", kueste: "ripple", schnee: "spark", herbst: "leaf", vulkan: "crack" };
const GDC = BIOMES.map(b => ({ dark: shade(b.ground, -.22), light: shade(b.ground, .22), mid: shade(b.ground, -.1) }));
function drawGroundDetail(i0, i1, view) {
  const smp = []; for (let i = i0; i <= i1; i += 6) smp.push(i);
  const biomeAt = (x, y) => { let bd = 1e18, bb = 0; for (const i of smp) { const d = (R.px[i] - x) ** 2 + (R.py[i] - y) ** 2; if (d < bd) { bd = d; bb = R.pb[i]; } } return bb; };
  // große, weiche Farbflecken (Wiesen sind nie einfarbig)
  const P = 16, px0 = Math.floor((cam.x - view) / P), px1 = Math.floor((cam.x + view) / P), py0 = Math.floor((cam.y - view) / P), py1 = Math.floor((cam.y + view) / P);
  for (let gx = px0; gx <= px1; gx++) for (let gy = py0; gy <= py1; gy++) {
    const h = hh(gx * 3 + 1, gy * 5 + 2); if (h > .55) continue;
    ell((gx + hh(gx, gy + 9)) * P, (gy + hh(gx + 9, gy)) * P, 5 + h * 12, 3.5 + h * 7, h * 9, h < .28 ? "rgba(255,255,240,.07)" : "rgba(0,20,0,.06)");
  }
  const G = 3, x0 = Math.floor((cam.x - view) / G), x1 = Math.floor((cam.x + view) / G), y0 = Math.floor((cam.y - view) / G), y1 = Math.floor((cam.y + view) / G);
  const paths = {}, P2 = k => paths[k] || (paths[k] = new Path2D());
  const dots = [];
  for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
    const h = hh(gx, gy); if (h > .6) continue;
    const x = (gx + hh(gx + 11, gy)) * G, y = (gy + hh(gx, gy + 11)) * G, bi = biomeAt(x, y), kind = GD[BIOMES[bi].id];
    switch (kind) {
      case "grass": { const p = P2("d" + bi); p.moveTo(x - .3, y + .25); p.lineTo(x - .05, y - .3); p.moveTo(x, y + .3); p.lineTo(x + .05, y - .45); p.moveTo(x + .3, y + .25); p.lineTo(x + .1, y - .3); if (h < .07) dots.push([x + .4, y, .17, FLOW[(gx + gy) & 3]]); break; }
      case "moss": { if (h < .3) dots.push([x, y, .35 + h, GDC[bi].dark]); else { const p = P2("d" + bi); p.moveTo(x - .4, y); p.lineTo(x + .4, y + .15); } if (h < .05) dots.push([x + .3, y, .18, "#d9483b"]); break; }
      case "ripple": { const p = P2("l" + bi); p.moveTo(x - .9, y); p.quadraticCurveTo(x, y - .35, x + .9, y); if (h < .12) dots.push([x + .5, y + .4, .12, BIOMES[bi].id === "kueste" ? "#ffffff" : "#a07c4f"]); break; }
      case "spark": { const tw = Math.sin(time * 3 + h * 60); if (tw > .55 && S.fx) dots.push([x, y, .08 + (tw - .55) * .3, "#ffffff"]); if (h < .2) dots.push([x, y + .5, .5, "rgba(150,180,215,.18)"]); break; }
      case "leaf": dots.push([x, y, .2, AUT[(gx * 7 + gy) & 3]]); if (h < .3) dots.push([x + .5, y - .3, .16, AUT[(gx + gy * 3) & 3]]); break;
      case "crack": { const p = P2("c"); p.moveTo(x - .8, y); p.lineTo(x - .2, y + .3); p.lineTo(x + .3, y - .2); p.lineTo(x + .8, y + .1); if (h < .12) dots.push([x - .2, y + .3, .14 + .06 * Math.sin(time * 3 + h * 40), "#ff7a2a"]); break; }
    }
  }
  ctx.lineCap = "round"; ctx.lineWidth = .09;
  for (const k in paths) {
    if (k === "c") { ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.lineWidth = .12; }
    else { const bi = +k.slice(1); ctx.strokeStyle = k[0] === "l" ? GDC[bi].light : GDC[bi].dark; ctx.lineWidth = k[0] === "l" ? .14 : .09; }
    ctx.stroke(paths[k]);
  }
  for (const [x, y, r, c] of dots) circ(x, y, r, c);
}

/* ---------- Landschaft zeichnen: Felder, Straßenrand, Asphalt, Bäume (gebündelt) ---------- */
const lbA = (arr, i) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].a < i) lo = m + 1; else hi = m; } return lo; };
// Band zwischen zwei Abständen zur Mittellinie in einen Path2D legen
function bandPath(P, a, b, f1, f2) {
  for (let i = a; i <= b; i++) { const o = f1(i), x = R.px[i] - Math.sin(R.pa[i]) * o, y = R.py[i] + Math.cos(R.pa[i]) * o; i === a ? P.moveTo(x, y) : P.lineTo(x, y); }
  for (let i = b; i >= a; i--) { const o = f2(i); P.lineTo(R.px[i] - Math.sin(R.pa[i]) * o, R.py[i] + Math.cos(R.pa[i]) * o); }
  P.closePath();
}
// parallele Linien (Saatreihen) im Abstand step zwischen o1 und o2 (Abstand ab Fahrbahnkante + Rand)
function rowPath(g, o1, o2, step, di) {
  const P = new Path2D(), tol = S.g.edgeTol;
  for (let o = o1; o < o2; o += step) {
    let pen = false;
    for (let i = g.a; i <= g.b; i += di) {
      const off = R.pw[i] / 2 + tol + o; if (capOff(i, g.s, off) < off - .05) { pen = false; continue; }
      const x = R.px[i] - Math.sin(R.pa[i]) * g.s * off, y = R.py[i] + Math.cos(R.pa[i]) * g.s * off;
      if (pen) P.lineTo(x, y); else { P.moveTo(x, y); pen = true; }
    }
  }
  return P;
}
const CROP = {
  wheat:     { base: "#dfc15c", rows: [[1, .12, "rgba(150,105,25,.22)"]], tram: 1, sheen: "rgba(255,248,205,.16)", flowers: 1 },
  rapeseed:  { base: "#f0d230", rows: [[1.1, .1, "rgba(120,130,20,.28)"]], tram: 1, sheen: "rgba(255,255,215,.2)", flowers: .4 },
  corn:      { base: "#7ab64e", rows: [[.8, .5, "#4f8b31", [.5, .3]], [.8, .16, "rgba(220,240,170,.35)", [.2, .6]]] },
  plowed:    { base: "#8e6d4c", rows: [[.5, .2, "#6e5238"], [.5, .07, "rgba(255,225,185,.14)", null, .25]] },
  meadow:    { base: "#86c45a", rows: [], sheen: "rgba(235,255,200,.14)", fence: 1, flowers: .6 },
  sunflower: { base: "#5f9a3a", rows: [[1, .5, "#4b8030", [.4, .6]], [1, .8, "#ffc61a", [.01, .99]], [1, .3, "#6b4423", [.01, .99]]] },
  stubble:   { base: "#d9c68c", rows: [[.45, .07, "rgba(130,100,45,.4)"]], tram: 1, flowers: .5 },
  pumpkin:   { base: "#5d8c36", rows: [[1.1, .55, "#4a7a2c", [.6, .4]], [1.1, .62, "#f08a24", [.01, 2.4]], [1.1, .2, "#ffb25c", [.01, 2.4]]] },
};
const FLOWC = ["#e03131", "#4c6ef5", "#ffffff", "#ffd43b"];
function landCache(g) {
  const C = CROP[g.k], tol = S.g.edgeTol, s = g.s, O = o => i => s * capOff(i, s, R.pw[i] / 2 + tol + o);
  const c = { base: new Path2D(), rain: new Path2D(), rows: [], dots: FLOWC.map(() => new Path2D()), fence: null };
  bandPath(c.base, g.a, g.b, O(g.g), O(g.g + g.d));
  bandPath(c.rain, g.a, g.b, O(g.g - .9), O(g.g));
  const maxO = g.g + Math.min(g.d, 34);
  for (const [step, lw, col, dash, sh] of C.rows) c.rows.push({ P: rowPath(g, g.g + step / 2 + (sh || 0), maxO, step, 1), lw, col, dash });
  if (C.tram) { const P = new Path2D(); for (let o = g.g + 8; o < maxO - 1; o += 18) for (const q of [-.9, .9]) P.addPath(rowPath(g, o + q, o + q + .01, 1, 2)); c.rows.push({ P, lw: .34, col: "rgba(110,85,30,.3)" }); }
  // Feldrain: Mohn, Kornblumen, Kamille
  for (let i = g.a; i <= g.b; i++) for (let q = 0; q < 2; q++) {
    const h = hr(i, 200 + q); if (h > (C.flowers || .25)) continue;
    const off = R.pw[i] / 2 + tol + g.g - .3 - hr(i, 210 + q) * .8, x = R.px[i] - Math.sin(R.pa[i]) * s * off + Math.cos(R.pa[i]) * q * .7, y = R.py[i] + Math.cos(R.pa[i]) * s * off + Math.sin(R.pa[i]) * q * .7;
    const P = c.dots[(hr(i, 220 + q) * 4) | 0]; P.moveTo(x + .16, y); P.arc(x, y, .16, 0, TAU);
  }
  if (C.fence) { // Weidezaun um die Wiese
    const P = new Path2D(); c.fence = { wire: new Path2D(), posts: P };
    for (const o of [g.g + .3, g.g + g.d - .3]) { c.fence.wire.addPath(rowPath(g, o, o + .01, 1, 1)); for (let i = g.a; i <= g.b; i += 2) { const off = s * capOff(i, s, R.pw[i] / 2 + tol + o), x = R.px[i] - Math.sin(R.pa[i]) * off, y = R.py[i] + Math.cos(R.pa[i]) * off; P.moveTo(x + .14, y); P.arc(x, y, .14, 0, TAU); } }
  }
  return c;
}
const FLOOR = { forest: "#335f2e", clearing: "rgba(51,95,46,.5)", snowforest: "#d3dee6" };
function drawLand(i0, i1, tol, band) {
  for (let q = Math.max(0, lbA(R.parc, i0 - 120)); q < R.parc.length && R.parc[q].a <= i1 + 2; q++) {
    const g = R.parc[q];
    if (FLOOR[g.k] && g.b >= i0 - 2) { const a = Math.max(g.a - 1, i0 - 2), b = Math.min(g.b + 1, i1 + 2), s = g.s; if (b > a) band(a, b, i => s * capOff(i, s, R.pw[i] / 2 + tol + 2.2), i => s * capOff(i, s, R.pw[i] / 2 + tol + 17), FLOOR[g.k]); }
    if (!g.d || g.b < i0 - 2) continue;
    const C = CROP[g.k], c = g.cache || (g.cache = landCache(g));
    ctx.fillStyle = "rgba(55,105,30,.16)"; ctx.fill(c.rain);
    ctx.fillStyle = C.base; ctx.fill(c.base);
    ctx.lineCap = "round";
    for (const r of c.rows) { ctx.strokeStyle = r.col; ctx.lineWidth = r.lw; if (r.dash) ctx.setLineDash(r.dash); ctx.stroke(r.P); if (r.dash) ctx.setLineDash([]); }
    // Wind streicht als helle Welle übers Feld
    if (C.sheen && S.fx) {
      const a = Math.max(g.a, i0 - 2), b = Math.min(g.b, i1 + 2), s = g.s, d = Math.min(g.d, 34);
      if (b > a) for (let w = 0; w < 2; w++) { const oc = g.g + d * ((time * .07 + w * .5 + g.a * .01) % 1); band(a, b, i => s * capOff(i, s, R.pw[i] / 2 + tol + Math.max(g.g, oc - 2.2 - Math.sin(i * .2 + time) * .8)), i => s * capOff(i, s, R.pw[i] / 2 + tol + Math.min(g.g + d, oc + 2.2 + Math.sin(i * .2 + time) * .8)), C.sheen); }
    }
    ctx.strokeStyle = "rgba(0,0,0,.08)"; ctx.lineWidth = .25; ctx.stroke(c.base);
    c.dots.forEach((P, k) => { ctx.fillStyle = FLOWC[k]; ctx.fill(P); });
    if (c.fence) { ctx.strokeStyle = "rgba(240,240,235,.8)"; ctx.lineWidth = .06; ctx.stroke(c.fence.wire); ctx.fillStyle = "#7a5a3a"; ctx.fill(c.fence.posts); }
    ctx.lineCap = "butt";
  }
}
// Traktoren ziehen ihre Bahnen auf den Feldern
function drawFieldMovers(i0, i1, tol) {
  for (let q = Math.max(0, lbA(R.parc, i0 - 120)); q < R.parc.length && R.parc[q].a <= i1 + 2; q++) {
    const g = R.parc[q]; if (!g.tr || !g.d) continue;
    const n = g.b - g.a, T = n * SP / 3.2, u = (time / (T * 2) + g.tr.ph) % 1, f = u < .5 ? u * 2 : 2 - u * 2, j = g.a + Math.min(n - 1, Math.floor(f * n));
    if (j < i0 - 6 || j > i1 + 6) continue;
    const o = g.g + 1.8 + g.tr.lat * Math.max(0, Math.min(g.d, 30) - 3.6), off = g.s * capOff(j, g.s, R.pw[j] / 2 + tol + o), [x, y] = side(j, off), hd = R.pa[j] + (u < .5 ? 0 : PI);
    if (g.k === "plowed" || g.k === "stubble") puffs(x - Math.cos(hd) * 2.4, y - Math.sin(hd) * 2.4, 3, .7, .5, .3, "150,120,85", q);
    box(x, y, hd, () => drawVehicle("tractor", 3.8, 2, g.tr.col, null, 0, false, { seed: q }));
  }
}
const BANK = { wiese: "#b8b294", herbst: "#bba889", wald: "#8f7e64" };
// Bankett, längeres Gras am Rand, Gehweg im Dorf
function drawRoadside(chunks, tol, band, edge, line) {
  for (const [a, b, B] of chunks) {
    const id = B.id;
    if (BANK[id]) {
      for (const s of [-1, 1]) band(a, b, i => s * R.pw[i] / 2, i => s * (R.pw[i] / 2 + .5), BANK[id]);
      const P = new Path2D();
      for (let i = a; i <= b; i++) for (let q = 0; q < 4; q++) {
        const s = q & 1 ? 1 : -1, h = hh(i * 4 + q, 77); if (h > .7) continue;
        const off = s * (R.pw[i] / 2 + .75 + hh(i * 4 + q, 78) * (tol - .9)), x = R.px[i] - Math.sin(R.pa[i]) * off + Math.cos(R.pa[i]) * h, y = R.py[i] + Math.cos(R.pa[i]) * off + Math.sin(R.pa[i]) * h;
        P.moveTo(x - .25, y + .2); P.lineTo(x - .05, y - .3); P.moveTo(x, y + .25); P.lineTo(x + .08, y - .4); P.moveTo(x + .25, y + .2); P.lineTo(x + .12, y - .25);
      }
      ctx.strokeStyle = shade(B.verge, -.2); ctx.lineWidth = .08; ctx.lineCap = "round"; ctx.stroke(P); ctx.lineCap = "butt";
    }
    if (id === "dorf") {
      ctx.lineWidth = .06; ctx.strokeStyle = "rgba(0,0,0,.1)"; ctx.beginPath();
      for (let i = a; i <= b; i++) for (const s of [-1, 1]) { const [x1, y1] = side(i, s * (R.pw[i] / 2 + .3)), [x2, y2] = side(i, s * (R.pw[i] / 2 + tol)); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
      ctx.stroke();
      for (const s of [-1, 1]) {
        ctx.lineWidth = .05; line(edge(a, b, i => s * (R.pw[i] / 2 + .3 + (tol - .3) / 2))); ctx.stroke();
        ctx.lineWidth = .14; ctx.strokeStyle = "rgba(0,0,0,.14)"; line(edge(a, b, i => s * (R.pw[i] / 2 + tol))); ctx.stroke();
        ctx.lineWidth = .3; ctx.strokeStyle = "#e9ecef"; line(edge(a, b, i => s * (R.pw[i] / 2 + .15))); ctx.stroke();
        ctx.strokeStyle = "rgba(0,0,0,.1)";
      }
    }
  }
}
// Asphalt: Fahrspuren, dunkler Rand, Körnung
function drawAsphalt(chunks, band) {
  for (const [a, b, B] of chunks) {
    const T = new Path2D();
    for (const L of [-1, 1]) { for (const c of [-.85, .85]) bandPath(T, a, b, i => L * (R.pw[i] / 4) + c - .28, i => L * (R.pw[i] / 4) + c + .28); bandPath(T, a, b, i => L * (R.pw[i] / 2 - .55), i => L * R.pw[i] / 2); }
    ctx.fillStyle = "rgba(0,0,0,.055)"; ctx.fill(T);
    const Pl = new Path2D(), Pd = new Path2D();
    for (let i = a; i <= b; i++) for (let q = 0; q < 6; q++) {
      const h = hh(i * 6 + q, 91), lat = (hh(i * 6 + q, 92) - .5) * (R.pw[i] - .6), [x, y] = side(i, lat), ca = Math.cos(R.pa[i]) * h * SP, sa = Math.sin(R.pa[i]) * h * SP;
      (q & 1 ? Pl : Pd).rect(x + ca, y + sa, .16, .16);
    }
    ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fill(Pl); ctx.fillStyle = "rgba(0,0,0,.1)"; ctx.fill(Pd);
  }
}
/* Bäume gebündelt: alle Kronen einer Farbe in einem Pfad → schnell, und nahe Bäume wachsen zu einem Blätterdach zusammen.
 * Palette: [Mitte, dunkel, hell, Glanz]. 0–3 grün, 4–6 Herbst, 9/10 Tanne, 11 verschneite Tanne */
const TPAL = [
  ["#3f8f3a", "#2c6a29", "#57a64a", "#86c768"], ["#4f9e35", "#3a7a26", "#69b64a", "#9ed46f"], ["#2f7a45", "#215a32", "#43935a", "#6fb784"], ["#5aa83f", "#43852e", "#76c05a", "#a6dd85"],
  ["#e8742a", "#b5561b", "#f29447", "#ffc07a"], ["#d9482b", "#a5331d", "#ec6847", "#ff9a7a"], ["#f2b233", "#c4891d", "#f7c85a", "#ffe08f"], ["#8f9a5c", "#6c7744", "#a8b274", "#c9cf9a"], null,
  ["#2f6d3a", "#1d4a27", "#3f8248", "#5c9e63"], ["#2a6340", "#18432a", "#38785a", "#5a987a"], ["#3c6a55", "#2a4d3e", "#4f7f67", "#f4f8fb"],
];
function treeOf(d) {
  if (d.r !== undefined) return d;
  const r = d.s;
  if (d.t === "tree") Object.assign(d, { r: 2.4 * r, p: d.c, k: 0, f: d.c === 2 ? 1 : 0 });
  else if (d.t === "atree") Object.assign(d, { r: 2.5 * r, p: 4 + d.c % 3, k: 0, f: 0 });
  else if (d.t === "fir") Object.assign(d, { r: 2.3 * r, p: 9 + d.c % 2, k: 1, f: 0 });
  else Object.assign(d, { r: 2.3 * r, p: 11, k: 2, f: 0 });
  return d;
}
const isTree = t => t === "T" || t === "tree" || t === "atree" || t === "fir" || t === "snowfir";
function starP(P, x, y, r, n, inner, rot) { for (let q = 0; q < n * 2; q++) { const a = rot + q * PI / n, rr = q % 2 ? r * inner : r, px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; q ? P.lineTo(px, py) : P.moveTo(px, py); } P.closePath(); }
function drawTrees(list) {
  if (!list.length) return;
  const sh = new Path2D(), L = [], fruit = new Path2D();
  const get = (p, l) => { const k = p * 4 + l; return L[k] || (L[k] = new Path2D()); };
  const C = (P, x, y, r) => { P.moveTo(x + r, y); P.arc(x, y, r, 0, TAU); };
  for (const d0 of list) {
    const d = treeOf(d0), r = d.r, p = d.p;
    if (d.k === 1 || d.k === 2) {
      if (!d.ns) starP(sh, d.x + r * .5, d.y + r * .5, r, 11, .76, d.a);
      starP(get(p, 1), d.x, d.y, r, 11, .76, d.a); starP(get(p, 0), d.x - r * .05, d.y - r * .05, r * .74, 10, .72, d.a + .3); starP(get(p, 2), d.x - r * .1, d.y - r * .1, r * .44, 8, .66, d.a + .6);
      if (d.k === 2) { for (let q = 0; q < 4; q++) { const a = d.a + q * 1.9; C(get(p, 3), d.x + Math.cos(a) * r * .42, d.y + Math.sin(a) * r * .42, r * (.2 + (q & 1) * .08)); } C(get(p, 3), d.x - r * .1, d.y - r * .1, r * .26); }
      else C(get(p, 3), d.x - r * .12, d.y - r * .12, r * .1);
    } else {
      const sw = S.fx ? Math.sin(time * 1.2 + d.x * .21 + d.y * .17) * .07 * r : 0, x = d.x + sw, y = d.y + sw * .5, k = d.k === 3 ? 3 : 4;
      if (!d.ns) C(sh, d.x + r * .5, d.y + r * .5, r);
      C(get(p, 1), x, y, r);
      for (let q = 0; q < k; q++) { const a = q * TAU / k + d.a; C(get(p, 0), x + Math.cos(a) * r * .4, y + Math.sin(a) * r * .4, r * .56); }
      C(get(p, 2), x - r * .2, y - r * .22, r * .5);
      C(get(p, 3), x - r * .36, y - r * .4, r * .22);
      if (d.f) for (let q = 0; q < 5; q++) C(fruit, x + Math.cos(q * 1.7 + d.a) * r * .6, y + Math.sin(q * 1.7 + d.a) * r * .6, .17);
    }
  }
  ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fill(sh);
  for (let p = 0; p < TPAL.length; p++) { if (!TPAL[p]) continue; for (const l of [1, 0, 2, 3]) { const P = L[p * 4 + l]; if (P) { ctx.fillStyle = TPAL[p][l]; ctx.fill(P); } } }
  ctx.fillStyle = "#e03131"; ctx.fill(fruit);
}
/* ---------- Häuser mit Garten (Dorf) ---------- */
const ROOF2 = [["#c0533c", "#9c3f2c"], ["#a5462f", "#82351f"], ["#8d5b4c", "#6c4438"], ["#4a525e", "#363c46"], ["#b86a3d", "#94522c"], ["#6b4a3a", "#523629"]];
function drawHome(d) {
  const v = d.v;
  box(d.x, d.y, d.a, () => {
    ctx.scale(1, d.c);
    const LW = 15, LD = 21, hw = 8 + (v % 3), hd = 7 + ((v >> 2) & 1) * 1.5, hx = ((v >> 3) & 1 ? -1 : 1) * 1.6, hy = 4.6, rf = ROOF2[(v >> 4) % 6];
    const drive = -Math.sign(hx) * (LW / 2 - 2.3), item = (v >> 7) % 5, fence = (v >> 10) % 3;
    ctx.fillStyle = "#8cc965"; ctx.fillRect(-LW / 2, .35, LW, LD);
    ctx.fillStyle = "rgba(255,255,255,.07)"; for (let k = 0; k < 7; k += 2) ctx.fillRect(-LW / 2 + k * LW / 7, hy + hd + .8, LW / 7, LD - hy - hd - .8);
    ctx.fillStyle = "#3e7b33"; for (const sx of [-1, 1]) { rrect(sx * LW / 2 - .5, .6, 1, LD - .6, .45); ctx.fill(); }
    // Einfahrt (Pflaster) + Weg zur Tür
    ctx.fillStyle = "#cbc5ba"; ctx.fillRect(drive - 1.5, .35, 3, hy + 2.5);
    ctx.strokeStyle = "rgba(0,0,0,.08)"; ctx.lineWidth = .04; ctx.beginPath(); for (let k = .9; k < hy + 2.8; k += .5) { ctx.moveTo(drive - 1.5, k); ctx.lineTo(drive + 1.5, k); } ctx.stroke();
    for (let k = 0; k < 5; k++) { ctx.fillStyle = "#ddd6c8"; rrect(hx - .35, .8 + k * .78, .7, .5, .12); ctx.fill(); }
    // Vorgarten: Beet mit Blumen
    ctx.fillStyle = "#7a5a3c"; rrect(hx + 1, 1.1, 3, 1.4, .5); ctx.fill();
    for (let k = 0; k < 6; k++) circ(hx + 1.4 + (k % 3) * .9, 1.45 + (k >> 1 & 1) * .6, .22, FLOWC[(v + k) % 4]);
    // Zaun vorne
    if (fence === 2) { ctx.fillStyle = "#3e7b33"; rrect(-LW / 2, .35, LW / 2 + hx - .6, .8, .4); ctx.fill(); rrect(hx + .6, .35, drive > hx ? drive - 1.6 - hx - .6 : LW / 2 - hx - .6, .8, .4); ctx.fill(); }
    else {
      ctx.fillStyle = fence ? "#9a7650" : "#f1f3f5";
      for (let px = -LW / 2 + .2; px < LW / 2; px += .32) { if (Math.abs(px - hx) < .6 || Math.abs(px - drive) < 1.6) continue; ctx.fillRect(px - .06, .45, .12, .22); }
      ctx.fillStyle = fence ? "rgba(110,80,50,.6)" : "rgba(200,205,210,.9)"; ctx.fillRect(-LW / 2, .53, LW, .06);
    }
    // Haus: Schatten, Traufe, Satteldach mit Ziegelreihen
    ctx.fillStyle = "rgba(0,0,0,.26)"; ctx.fillRect(hx - hw / 2 + .9, hy + .9, hw, hd);
    ctx.fillStyle = "#e9e2d4"; ctx.fillRect(hx - hw / 2 - .1, hy - .1, hw + .2, hd + .2);
    ctx.fillStyle = rf[0]; ctx.fillRect(hx - hw / 2, hy, hw, hd / 2);
    ctx.fillStyle = rf[1]; ctx.fillRect(hx - hw / 2, hy + hd / 2, hw, hd / 2);
    ctx.strokeStyle = "rgba(0,0,0,.13)"; ctx.lineWidth = .05; ctx.beginPath();
    for (let k = .45; k < hd / 2; k += .45) { ctx.moveTo(hx - hw / 2, hy + k); ctx.lineTo(hx + hw / 2, hy + k); ctx.moveTo(hx - hw / 2, hy + hd - k); ctx.lineTo(hx + hw / 2, hy + hd - k); }
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.fillRect(hx - hw / 2, hy + hd / 2 - .07, hw, .14);
    if ((v >> 13) & 1) { // Solarzellen auf der Sonnenseite
      ctx.fillStyle = "#26365e"; ctx.fillRect(hx - hw / 2 + .8, hy + .5, hw - 3.2, hd / 2 - 1);
      ctx.strokeStyle = "rgba(140,170,255,.45)"; ctx.lineWidth = .05; ctx.beginPath(); for (let k = hx - hw / 2 + .8; k < hx + hw / 2 - 2.4; k += 1) { ctx.moveTo(k, hy + .5); ctx.lineTo(k, hy + hd / 2 - .5); } ctx.moveTo(hx - hw / 2 + .8, hy + hd / 4); ctx.lineTo(hx + hw / 2 - 2.4, hy + hd / 4); ctx.stroke();
    } else { ctx.fillStyle = "#9cc3e0"; ctx.fillRect(hx - 1.6, hy + 1, .9, 1.2); ctx.fillRect(hx + 1, hy + 1, .9, 1.2); }
    ctx.fillStyle = "#7d4d3c"; ctx.fillRect(hx + hw / 2 - 1.8, hy + hd / 2 + .6, .8, .8); ctx.fillStyle = "#3a2a24"; ctx.fillRect(hx + hw / 2 - 1.65, hy + hd / 2 + .75, .5, .5);
    if (!((v >> 14) % 3)) puffs(hx + hw / 2 - 1.4, hy + hd / 2 + 1, 3, .45, .35, .22, "200,200,205", v & 7);
    // Garten hinten
    const gy = hy + hd + 4.5, gx = -hx * 1.2;
    if (item === 0) { circ(gx + .3, gy + .3, 1.7, "rgba(0,0,0,.18)"); circ(gx, gy, 1.7, "#1c7ed6"); circ(gx, gy, 1.4, "#22262e"); circ(gx - .4, gy - .4, .4, "rgba(255,255,255,.1)"); }
    else if (item === 1) { ctx.fillStyle = "#f1f3f5"; rrect(gx - 2.1, gy - 1.3, 4.2, 2.6, .4); ctx.fill(); ctx.fillStyle = "#4dc3f7"; rrect(gx - 1.8, gy - 1, 3.6, 2, .3); ctx.fill(); ctx.fillStyle = "rgba(255,255,255," + (.25 + .15 * Math.sin(time * 2 + v)) + ")"; ctx.fillRect(gx - 1.2, gy - .5, 1.4, .12); }
    else if (item === 2) { capsule(gx - 2.5, gy, gx + 2.5, gy, .03, "#dee2e6"); for (const ex of [-2.5, 2.5]) circ(gx + ex, gy, .12, "#868e96"); for (let k = 0; k < 5; k++) { ctx.fillStyle = SHIRT[(v + k) % 8]; const sw = Math.sin(time * 2.4 + k) * .08; ctx.fillRect(gx - 2 + k * .9, gy + sw, .6, .5); } }
    else if (item === 3) { for (let k = 0; k < 2; k++) { ctx.fillStyle = "#8a6440"; rrect(gx - 2.2 + k * 2.4, gy - .7, 2, 1.4, .15); ctx.fill(); for (let q = 0; q < 6; q++) circ(gx - 1.9 + k * 2.4 + (q % 3) * .65, gy - .35 + (q >> 1 & 1) * .7, .2, q % 2 ? "#5aa83f" : "#d9482b"); } }
    else { ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fillRect(gx - 1.3, gy - 1, 2.8, 2.2); ctx.fillStyle = "#8d6e52"; ctx.fillRect(gx - 1.5, gy - 1.2, 2.8, 2.2); ctx.fillStyle = "#6f553f"; ctx.fillRect(gx - 1.5, gy - .1, 2.8, 1.1); }
    // Auto in der Einfahrt
    if ((v >> 15) & 1) box(drive, 2.9, PI / 2, () => drawVehicle("parked", 4.2, 1.9, CARC[(v >> 16) & 3]));
  });
}
/* ---------- Bäume mit Blätterdach (leicht im Wind wiegend) ---------- */
function canopy(x, y, R0, col, k) {
  const sw = S.fx ? Math.sin(time * 1.2 + x * .21 + y * .17) * .1 * R0 : 0, cx = x + sw, cy = y + sw * .5;
  circ(x + R0 * .5, y + R0 * .5, R0 * 1.02, "rgba(0,0,0,.2)");
  circ(cx, cy, R0, shade(col, -.28));
  for (let q = 0; q < 5; q++) { const a = q * 1.26 + k; circ(cx + Math.cos(a) * R0 * .4, cy + Math.sin(a) * R0 * .4, R0 * .58, col); }
  circ(cx - R0 * .18, cy - R0 * .2, R0 * .55, shade(col, .1));
  circ(cx - R0 * .35, cy - R0 * .38, R0 * .26, shade(col, .26));
}
// Strommasten mit Leitungen entlang der Landstraße
function poleShadow(d) { if (!d.p) return; ctx.strokeStyle = "rgba(0,0,0,.13)"; ctx.lineWidth = .07; ctx.beginPath(); for (const o of [-.35, .35]) { const nx = -Math.sin(d.a) * o, ny = Math.cos(d.a) * o; ctx.moveTo(d.p[0] + 2 + nx, d.p[1] + 2 + ny); ctx.lineTo(d.x + 2 + nx, d.y + 2 + ny); } ctx.stroke(); }
function drawPole(d) {
  const nx = -Math.sin(d.a), ny = Math.cos(d.a);
  if (d.p) {
    ctx.strokeStyle = "rgba(35,35,40,.7)"; ctx.lineWidth = .08; ctx.beginPath();
    for (const o of [-.35, .35]) { ctx.moveTo(d.p[0] + nx * o, d.p[1] + ny * o); ctx.lineTo(d.x + nx * o, d.y + ny * o); } ctx.stroke();
    if (d.c === 0) for (let q = 0; q < 3; q++) { const u = .35 + q * .08, bx = d.p[0] + (d.x - d.p[0]) * u + nx * .35, by = d.p[1] + (d.y - d.p[1]) * u + ny * .35; circ(bx, by, .16, "#2b2f36"); circ(bx + .1, by, .07, "#f08c00"); }
  }
  circ(d.x + .5, d.y + .5, .25, "rgba(0,0,0,.2)");
  capsule(d.x - nx * .7, d.y - ny * .7, d.x + nx * .7, d.y + ny * .7, .12, "#4a3524");
  circ(d.x, d.y, .32, "#6e4e31"); circ(d.x - .08, d.y - .08, .14, "#8a6644");
  for (const o of [-.35, .35]) circ(d.x + nx * o, d.y + ny * o, .09, "#e9ecef");
}
// Glitzern auf dem Meer
function seaSparkles(a, b, tol) {
  for (let i = a - a % 3; i <= b; i += 3) {
    const h = hh(i, 7), tw = Math.sin(time * 2.4 + h * 40); if (tw < .55) continue;
    const off = R.ps[i] * (R.pw[i] / 2 + tol + WATER_IN + 5 + h * 70), [x, y] = side(i, off);
    ctx.fillStyle = "rgba(255,255,255," + ((tw - .55) * 2) + ")"; ctx.fillRect(x - .6, y - .07, 1.2, .14); ctx.fillRect(x - .07, y - .3, .14, .6);
  }
}

function drawRamp(r) {
  const w = R.pw[r.i];
  box(r.x, r.y, r.a, () => {
    ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.fillRect(1.6, -w / 2, 1.2, w);               // Schatten hinter der Kante
    ctx.fillStyle = "#8b8f96"; ctx.fillRect(-1.6, -w / 2, 3.2, w);
    ctx.fillStyle = "#b9bdc4"; ctx.fillRect(.6, -w / 2, 1, w);                         // höchste Stelle hell
    for (let k = 0; k < Math.ceil(w); k++) { ctx.fillStyle = k % 2 ? "#222" : "#ffd43b"; ctx.fillRect(1.35, -w / 2 + k, .35, Math.min(1, w - k)); }
    ctx.strokeStyle = "#fff"; ctx.lineWidth = .25; ctx.beginPath(); for (const y of [-w / 4, 0, w / 4]) { ctx.moveTo(-1.1, y - .6); ctx.lineTo(-.3, y); ctx.lineTo(-1.1, y + .6); } ctx.stroke();
  });
}
function drawStar(s) {
  const bob = 1 + Math.sin(time * 5 + s.i) * 0.08;
  circ(s.x, s.y, 1.1 * bob, "rgba(255,224,102,.25)");
  star(s.x, s.y, .85 * bob, 5, .45, "#ffd43b", time * 2 + s.i);
  star(s.x - .05, s.y - .05, .45 * bob, 5, .45, "#fff3bf", time * 2 + s.i);
}
// Wetter im Bildschirm-Raum
let weather = [], streaks = [];
function weatherKind(b) { if (N > .5 && ["wiese", "wald", "dorf", "herbst"].includes(b.id)) return "glow"; return b.id === "schnee" ? "snow" : b.id === "herbst" ? "leaf" : b.id === "vulkan" ? "ember" : b.id === "wueste" ? "dust" : b.id === "wiese" ? "fly" : null; }

function draw(dt) {
  const c = car, C = S.cars[S.car], g = S.g, spd = Math.hypot(c.vx, c.vy);
  time += dt; fdt = dt;
  const vdir = spd > 2 ? Math.atan2(c.vy, c.vx) : c.a;
  cam.a += angDiff(cam.a, vdir) * (1 - Math.exp(-3.2 * dt));
  const base = Math.min(W / 24, H / 36), sp = clamp((spd - g.startSpeed) / Math.max(1, g.maxSpeed - g.startSpeed), 0, 1);
  const sTarget = base * (1 - 0.38 * sp) * (c.boostT > 0 ? 0.92 : 1) * (c.air > 0 ? 0.9 : 1);
  cam.s = cam.s ? cam.s + (sTarget - cam.s) * (1 - Math.exp(-2 * dt)) : sTarget;
  const look = Math.min(spd * 0.42, H * 0.24 / cam.s);
  cam.x += (c.x + Math.cos(vdir) * look - cam.x) * (1 - Math.exp(-6 * dt));
  cam.y += (c.y + Math.sin(vdir) * look - cam.y) * (1 - Math.exp(-6 * dt));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Boden: Mischfarbe der Gebiete rund ums Auto
  const mix = [0, 0, 0], wk = {}; let n = 0;
  for (let i = Math.max(0, c.ci - 40); i < Math.min(R.px.length, c.ci + 40); i++) { const h = GROUND[R.pb[i]]; mix[0] += h[0]; mix[1] += h[1]; mix[2] += h[2]; n++; }
  ctx.fillStyle = `rgb(${mix[0] / n | 0},${mix[1] / n | 0},${mix[2] / n | 0})`; ctx.fillRect(0, 0, W, H);
  let sx = 0, sy = 0; if (shake > 0) { const sk = S.fx ? 18 : 6; sx = (Math.random() - .5) * shake * sk; sy = (Math.random() - .5) * shake * sk; shake -= dt; }
  ctx.translate(W / 2 + sx, H * 0.56 + sy); ctx.rotate(-PI / 2 - cam.a); ctx.scale(cam.s, cam.s); ctx.translate(-cam.x, -cam.y);
  const WM = ctx.getTransform();
  N = forceN !== null ? forceN : N + (nightAt(c.ci * SP) - N) * Math.min(1, dt * 2); if (st === "run") dayBanner(c.ci * SP);
  const view = Math.hypot(W, H) / cam.s / 2 + 10;
  const i0 = Math.max(0, c.ci - Math.ceil(view / SP) - 10), i1 = Math.min(R.px.length - 1, c.ci + Math.ceil((view + look) / SP) + 20);
  ctx.lineJoin = "round"; ctx.lineCap = "butt";
  const chunks = []; for (let i = i0; i <= i1;) { let j = i; while (j < i1 && R.pb[j + 1] === R.pb[i]) j++; chunks.push([i, Math.min(i1, j + 1), BIOMES[R.pb[i]]]); i = j + 1; }
  const edge = (a, b, f) => { const L = []; for (let i = a; i <= b; i++) { const o = f(i); L.push(R.px[i] - Math.sin(R.pa[i]) * o, R.py[i] + Math.cos(R.pa[i]) * o); } return L; };
  const band = (a, b, o1, o2, col) => { const L = edge(a, b, o1), Rr = edge(a, b, o2); ctx.beginPath(); ctx.moveTo(L[0], L[1]); for (let k = 2; k < L.length; k += 2) ctx.lineTo(L[k], L[k + 1]); for (let k = Rr.length - 2; k >= 0; k -= 2) ctx.lineTo(Rr[k], Rr[k + 1]); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); };
  const line = L => { ctx.beginPath(); ctx.moveTo(L[0], L[1]); for (let k = 2; k < L.length; k += 2) ctx.lineTo(L[k], L[k + 1]); };
  const tol = g.edgeTol;
  for (const [a, b, B] of chunks) band(a, b, () => -55, () => 55, B.ground);
  drawGroundDetail(i0, i1, view);
  drawLand(i0, i1, tol, band);
  const dS = Math.max(0, lowerBound(R.deco, i0 - 40)), vis = d => d.i >= i0 - 40 && d.i <= i1 + 40;
  const eachDeco = fn => { for (let k = dS; k < R.deco.length && R.deco[k].i <= i1 + 40; k++) fn(R.deco[k]); };
  eachDeco(d => { if (FLAT.has(d.t)) drawDeco(d); else if (d.t === "pole") poleShadow(d); });
  // Meer an der Küste
  for (const [a, b, B] of chunks) if (B.water) {
    const s = i => R.ps[i];
    band(a, b, i => s(i) * (R.pw[i] / 2 + tol + WATER_IN), i => s(i) * (R.pw[i] / 2 + tol + WATER_OUT), "#3ea6d8");
    band(a, b, i => s(i) * (R.pw[i] / 2 + tol + WATER_IN + 18), i => s(i) * (R.pw[i] / 2 + tol + WATER_OUT), "#2f93c7");
    // flaches, türkises Wasser am Ufer, nasser Sand, heranrollende Welle
    band(a, b, i => s(i) * (R.pw[i] / 2 + tol + WATER_IN - 1.6), i => s(i) * (R.pw[i] / 2 + tol + WATER_IN), "rgba(150,115,60,.22)");
    band(a, b, i => s(i) * (R.pw[i] / 2 + tol + WATER_IN), i => s(i) * (R.pw[i] / 2 + tol + WATER_IN + 11), "#4fbcd9");
    band(a, b, i => s(i) * (R.pw[i] / 2 + tol + WATER_IN), i => s(i) * (R.pw[i] / 2 + tol + WATER_IN + 5), "#6fd0dc");
    if (S.fx) { const u = (time * .22) % 1, o = WATER_IN + 1.5 + 10 * (1 - u); band(a, b, i => s(i) * (R.pw[i] / 2 + tol + o), i => s(i) * (R.pw[i] / 2 + tol + o + .5 + u * .5), "rgba(255,255,255," + (.45 * Math.sin(PI * u)) + ")"); }
    if (S.fx) seaSparkles(a, b, tol);
    const wv = .6 + .4 * Math.sin(time * 1.6);
    band(a, b, i => s(i) * (R.pw[i] / 2 + tol + WATER_IN), i => s(i) * (R.pw[i] / 2 + tol + WATER_IN + 1 + wv), "rgba(255,255,255,.8)");
    band(a, b, i => s(i) * (R.pw[i] / 2 + tol + WATER_IN + 3 + wv * 1.5), i => s(i) * (R.pw[i] / 2 + tol + WATER_IN + 3.6 + wv * 1.5), "rgba(255,255,255,.35)");
  }
  // Flüsse (unter der Straße; ohne Brücke später darüber)
  const drawRiver = rv => {
    const pts = [], dx = rv.x2 - rv.x1, dy = rv.y2 - rv.y1, L = Math.hypot(dx, dy), tx = -dy / L, ty = dx / L;
    for (let k = 0; k <= 24; k++) { const u = k / 24, wob = Math.sin(u * 9 + rv.ph) * 2.2 * Math.abs(u - .5) * 2; pts.push(rv.x1 + dx * u + tx * wob, rv.y1 + dy * u + ty * wob); }
    const lava = rv.k === "lava", ice = rv.k === "ice";
    ctx.lineCap = "round";
    ctx.lineWidth = rv.w + 2.4; ctx.strokeStyle = lava ? "rgba(255,120,30,.35)" : ice ? "#d9e8f2" : "#b59a6a"; line(pts); ctx.stroke();
    ctx.lineWidth = rv.w; ctx.strokeStyle = lava ? "#ff5a1f" : ice ? "#bfe3f7" : "#3ea6d8"; line(pts); ctx.stroke();
    if (!ice) { ctx.lineWidth = rv.w * .35; ctx.strokeStyle = lava ? "#ffb03b" : "rgba(255,255,255,.35)"; ctx.setLineDash([3, 5]); ctx.lineDashOffset = -time * (lava ? 1.5 : 4); line(pts); ctx.stroke(); ctx.setLineDash([]); }
    else { ctx.lineWidth = .1; ctx.strokeStyle = "rgba(255,255,255,.8)"; line(pts); ctx.stroke(); }
    ctx.lineCap = "butt";
  };
  for (const rv of R.rivers) if (rv.i >= i0 - 40 && rv.i <= i1 + 40) drawRiver(rv);
  const TV = tunVis(i0, i1);
  if (TV.length) drawMountains(TV, i0, i1, band, edge, line);
  for (const [a, b, B] of chunks) band(a, b, i => -(R.pw[i] / 2 + tol), i => R.pw[i] / 2 + tol, B.verge);
  drawRoadside(chunks, tol, band, edge, line);
  if (TV.length) drawTunnelInside(TV, i0, i1, band, edge, line);
  for (const [a, b, B] of chunks) band(a, b, i => -R.pw[i] / 2, i => R.pw[i] / 2, B.road);
  drawAsphalt(chunks, band);
  if (TV.length) drawTunnelRoad(TV, i0, i1, band);
  // Brückendeck über dem Randstreifen
  for (const rv of R.rivers) {
    if (rv.jump || rv.i < i0 - 20 || rv.i > i1 + 20) continue;
    const a = Math.max(i0, rv.i - rv.span), b = Math.min(i1, rv.i + rv.span); if (b <= a) continue;
    band(a, b, i => -(R.pw[i] / 2 + tol + .4), i => -R.pw[i] / 2, "#9a8f84"); band(a, b, i => R.pw[i] / 2, i => R.pw[i] / 2 + tol + .4, "#9a8f84");
  }
  // Beläge (Glatteis, Öl …) und Straßen-Details
  for (let k = Math.max(0, lowerBound(R.surf, i0 - 10)); k < R.surf.length && R.surf[k].i <= i1 + 10; k++) {
    const s = R.surf[k], col = SURF[s.k].col;
    if (s.k === "leaves") { for (let q = 0; q < 14; q++) ell(s.x + Math.cos(q * 2.4) * s.rx * .8 * ((q % 3 + 1) / 3), s.y + Math.sin(q * 2.4) * s.ry * .8 * ((q % 3 + 1) / 3), .45, .28, q, AUT[q % 4]); continue; }
    ell(s.x, s.y, s.rx, s.ry, s.a, col);
    if (s.k === "ice" || s.k === "puddle") ell(s.x - s.rx * .25, s.y - s.ry * .2, s.rx * .45, s.ry * .25, s.a, "rgba(255,255,255,.45)");
    if (s.k === "oil") ell(s.x + .3, s.y, s.rx * .5, s.ry * .4, s.a, "rgba(120,80,200,.25)");
  }
  eachDeco(d => { if (d.road) drawDeco(d); });
  // Markierungen – fest an die Strecke gebunden (kein Flackern)
  for (const [a, b, B] of chunks) {
    if (B.line) { ctx.lineWidth = .2; ctx.strokeStyle = "rgba(255,255,255,.85)"; for (const s of [-1, 1]) { line(edge(a, b, i => s * (R.pw[i] / 2 - .4))); ctx.stroke(); } }
    if (B.id === "schnee") { ctx.lineWidth = .6; ctx.strokeStyle = "rgba(255,255,255,.4)"; for (const s of [-1, 1]) { line(edge(a, b, i => s * (R.pw[i] / 2 - .5))); ctx.stroke(); } }
    if (B.center) { ctx.lineWidth = .22; ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.beginPath(); for (let i = a; i < b; i++) if (i % 4 < 2 && !R.pff[i]) { ctx.moveTo(R.px[i], R.py[i]); ctx.lineTo(R.px[i + 1], R.py[i + 1]); } ctx.stroke(); }
  }
  // Drift-Zonen: gelb-schwarze Kante außen + Schrift am Anfang
  for (let i = i0; i < i1; i++) {
    if (!R.pz[i]) continue;
    const s = -R.pz[i], o1 = s * (R.pw[i] / 2 - .1), o2 = s * (R.pw[i] / 2 + .9);
    const p1 = side(i, o1), p2 = side(i, o2), p3 = side(i + 1, o2), p4 = side(i + 1, o1);
    ctx.fillStyle = i % 2 ? "#222" : "#ffd43b"; ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]); ctx.closePath(); ctx.fill();
  }
  for (const z of R.zones) if (z.i >= i0 - 5 && z.i <= i1) box(R.px[z.i], R.py[z.i], R.pa[z.i] + PI / 2, () => { ctx.scale(.1, .1); ctx.font = "800 20px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,212,59,.9)"; ctx.fillText("DRIFT-ZONE ×2", 0, 7); });
  drawForks(i0, i1, band, edge, line);
  for (const rv of R.rivers) if (rv.jump && rv.i >= i0 - 40 && rv.i <= i1 + 40) drawRiver(rv);
  for (let k = Math.max(0, lowerBound(R.pads, i0 - 5)); k < R.pads.length && R.pads[k].i <= i1 + 5; k++) drawPad(R.pads[k]);
  for (let k = Math.max(0, lowerBound(R.ramps, i0 - 5)); k < R.ramps.length && R.ramps[k].i <= i1 + 5; k++) drawRamp(R.ramps[k]);
  // Startlinie
  if (i0 < 12) { for (let k = 0; k < 13; k++) for (let r = 0; r < 2; r++) { ctx.fillStyle = (k + r) % 2 ? "#222" : "#fff"; ctx.fillRect(-6.5 + k, -1.5 + r * 0.5, 1, 0.5); } }
  // Begrenzung außen (hier ist Schluss)
  for (const [a, b, B] of chunks) drawBarrier(a, b, B, tol, edge, line);
  // Brückengeländer
  for (const rv of R.rivers) {
    if (rv.jump || rv.i < i0 - 20 || rv.i > i1 + 20) continue;
    const a = Math.max(i0, rv.i - rv.span), b = Math.min(i1, rv.i + rv.span); if (b <= a) continue;
    for (const s of [-1, 1]) { ctx.lineWidth = .45; ctx.strokeStyle = "#6f6a66"; line(edge(a, b, i => s * (R.pw[i] / 2 + tol + .2))); ctx.stroke(); ctx.lineWidth = .18; ctx.strokeStyle = "#d8d2cc"; line(edge(a, b, i => s * (R.pw[i] / 2 + tol + .2))); ctx.stroke(); }
  }
  // Reifenspuren (gebündelt nach Stärke)
  ctx.lineWidth = 0.38; ctx.lineCap = "round";
  for (let lv = 0; lv < 5; lv++) {
    ctx.strokeStyle = lv === 4 ? "rgba(255,110,30,.3)" : "rgba(25,25,30," + (0.12 + lv * 0.09) + ")"; ctx.lineWidth = lv === 4 ? .9 : .38; ctx.beginPath();
    for (const s of skids) if (s[4] === lv && Math.abs(s[0] - cam.x) < view && Math.abs(s[1] - cam.y) < view) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); }
    ctx.stroke(); if (lv === 4) { ctx.strokeStyle = "rgba(255,190,70,.85)"; ctx.lineWidth = .28; ctx.stroke(); }
  }
  eachDeco(d => { if (LOW.has(d.t)) drawDeco(d); });
  drawFieldMovers(i0, i1, tol);
  for (let k = Math.max(0, lowerBound(R.obs, i0 - 40)); k < R.obs.length && R.obs[k].i <= i1 + 40; k++) if (R.obs[k].kind === "bake") drawObs(R.obs[k], 0);
  for (let k = Math.max(0, lowerBound(R.obs, i0 - 40)); k < R.obs.length && R.obs[k].i <= i1 + 40; k++) { const o = R.obs[k]; if (o.hit && o.hit.t <= 0) continue; drawObs(o, 1); }
  for (const o of R.traffic) if (!o.gone && o.s > i0 - 10 && o.s < i1 + 12) drawTraffic(o);
  for (let k = Math.max(0, lowerBound(R.stars, i0 - 5)); k < R.stars.length && R.stars[k].i <= i1 + 5; k++) if (!R.stars[k].got) drawStar(R.stars[k]);
  for (let k = Math.max(0, lowerBound(R.boxes, i0 - 5)); k < R.boxes.length && R.boxes[k].i <= i1 + 5; k++) if (!R.boxes[k].got) drawLucky(R.boxes[k]);
  // Auto (in der Luft größer, Schatten weiter weg)
  // Scheinwerfer im dunklen Vulkangebiet
  if ((BIOMES[R.pb[c.ci]].id === "vulkan" || N > .3 || TV.length) && st !== "over") box(c.x, c.y, c.a, () => { const g = ctx.createLinearGradient(C.len / 2, 0, C.len / 2 + 16, 0); g.addColorStop(0, "rgba(255,240,190,.3)"); g.addColorStop(1, "rgba(255,240,190,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(C.len / 2, -C.wid / 2 + .2); ctx.lineTo(C.len / 2 + 16, -5); ctx.lineTo(C.len / 2 + 16, 5); ctx.lineTo(C.len / 2, C.wid / 2 - .2); ctx.closePath(); ctx.fill(); });
  drawGhosts(view);
  const lift = c.air > 0 ? Math.sin(PI * (1 - c.air / c.airMax)) : 0, VC = vehCols(S.car);
  if (S.neon[S.car]) drawNeon(c, C);
  const zs = (1 + lift * 0.35) * c.size;
  if (c.fx.magnet > 0 && st === "run") { ctx.globalAlpha = Math.min(1, c.fx.magnet) * .5; ctx.strokeStyle = "#ff6b6b"; ctx.lineWidth = .18; ctx.setLineDash([.8, .8]); ctx.lineDashOffset = -time * 4; ctx.beginPath(); ctx.arc(c.x, c.y, 5 + Math.sin(time * 6) * .4, 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
  if (lift > 0) { ctx.fillStyle = "rgba(0,0,0," + (0.25 - lift * 0.1) + ")"; box(c.x + lift * 1.6, c.y + lift * 1.6, c.a, () => { ctx.scale(c.size, c.size); rrect(-C.len / 2, -C.wid / 2, C.len, C.wid, .6); ctx.fill(); }); }
  if (c.fx.grace > 0 && (time * 12) % 1 < .4) ctx.globalAlpha = .45;
  box(c.x, c.y, c.a, () => ctx.scale(zs, zs) || drawVehicle(S.car, C.len, C.wid, VC[0], VC[1], c.drifting ? -c.dDir * Math.min(1, c.sl / .6) : c.steer, c.drifting || st === "crash", { boost: c.boostT > 0 && st === "run" }));
  ctx.globalAlpha = 1;
  if (c.fx.shield > 0 && st === "run") { const pu = .5 + .5 * Math.sin(time * 5), R0 = C.len * .68 * c.size; const g = ctx.createRadialGradient(c.x, c.y, R0 * .6, c.x, c.y, R0); g.addColorStop(0, "rgba(116,192,252,0)"); g.addColorStop(1, "rgba(116,192,252," + (.28 + .15 * pu) * Math.min(1, c.fx.shield) + ")"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, R0, 0, TAU); ctx.fill(); ctx.strokeStyle = "rgba(208,235,255," + (.5 + .3 * pu) * Math.min(1, c.fx.shield) + ")"; ctx.lineWidth = .12; ctx.stroke(); }
  for (const p of parts) {
    if (p.k === "spark") circ(p.x, p.y, p.r * 1.5, "rgba(255," + (180 + (p.life * 150 | 0)) + ",60," + Math.min(1, p.life * 2.5) + ")");
    else if (p.k === "tspark") { ctx.globalAlpha = Math.min(1, p.life * 3); circ(p.x, p.y, p.r * 1.4, TCOL[p.tier]); ctx.globalAlpha = 1; }
    else if (p.k === "flame") { ctx.globalAlpha = Math.min(1, p.life * 3); circ(p.x, p.y, p.r, p.life > .2 ? "#ffd43b" : "#ff6b1a"); ctx.globalAlpha = 1; }
    else if (p.k === "star") { ctx.globalAlpha = Math.min(1, p.life * 2.5); circ(p.x, p.y, p.r * 1.5, "#ffe066"); ctx.globalAlpha = 1; }
    else if (p.k === "dust") { ctx.globalAlpha = p.life * 0.45; circ(p.x, p.y, p.r, p.col); ctx.globalAlpha = 1; }
    else if (p.k === "debris") { ctx.globalAlpha = Math.min(1, p.life * 2); box(p.x, p.y, p.rot, () => { ctx.fillStyle = p.col; ctx.fillRect(-p.r, -p.r * .6, p.r * 2, p.r * 1.2); }); ctx.globalAlpha = 1; }
    else circ(p.x, p.y, p.r, "rgba(235,235,240," + (p.life * 0.28) + ")");
  }
  const TQ = [], SQ = []; eachDeco(d => { if (FLAT.has(d.t) || LOW.has(d.t) || d.road) return; const d2 = (d.x - cam.x) ** 2 + (d.y - cam.y) ** 2; if (isTree(d.t)) { if (d2 < (view - 6) ** 2) TQ.push(d); } else if (d.t === "sign") SQ.push(d); else if (d.t !== "home" || d2 < (view + 16) ** 2) drawDeco(d); }); drawTrees(TQ); for (const d of SQ) drawDeco(d);
  if (TV.length) drawTunnelTop(TV, i0, i1, band, edge, line);
  eachDeco(d => { if (d.t === "balloon") drawBalloon(d); });
  if (S.fx && N < .6) { ctx.globalAlpha = 1 - N / .6; drawClouds(view); ctx.globalAlpha = 1; }
  const dusk = 4 * N * (1 - N); if (dusk > .02) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "rgba(255,120,50," + (.16 * dusk) + ")"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.restore(); }
  if (N > .02 || TV.length) { collectLights(c, C, i0, i1, eachDeco, TV); renderNight(WM, TV, i0, i1); }
  drawRings(dt);
  drawGhostNames(view);
  drawFloats(dt);

  // ---- Bildschirm-Ebene: Wetter, Tempo-Streifen, Vignette ----
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const wkind = R.ptn[c.ci] ? null : weatherKind(BIOMES[R.pb[c.ci]]), pxs = spd * cam.s;
  const WMAX = { snow: 70, leaf: 26, ember: 40, dust: 14, fly: 5, glow: 16 };
  if (wkind && weather.filter(q => q.k === wkind).length < WMAX[wkind] && Math.random() < (wkind === "fly" ? 0.03 : wkind === "glow" ? 0.06 : 0.5)) weather.push({ k: wkind, x: Math.random() * W, y: -10, z: .5 + Math.random(), r: Math.random() * TAU, life: 1 });
  for (const p of weather) {
    if (p.k !== wkind) p.life -= dt * 1.5;
    const fall = p.k === "ember" ? -30 : p.k === "fly" || p.k === "glow" ? 10 : 40;
    p.y += (pxs * 0.35 * p.z + fall * p.z) * dt; p.x += Math.sin(time * 1.3 + p.r * 5) * 20 * dt; p.r += dt;
    if (p.k === "ember" && p.y < -10) p.y = H + 10;
    ctx.globalAlpha = clamp(p.life, 0, 1) * (p.k === "dust" ? .35 : .9);
    if (p.k === "snow") circ(p.x, p.y, 2.2 * p.z, "#ffffff");
    else if (p.k === "leaf") box(p.x, p.y, p.r * 2, () => ell(0, 0, 5 * p.z, 2.6 * p.z, 0, AUT[(p.z * 10 | 0) % 4]));
    else if (p.k === "ember") circ(p.x, p.y, 1.6 * p.z, "#ffb03b");
    else if (p.k === "dust") ell(p.x, p.y, 14 * p.z, 1.5 * p.z, 0, "#fff3d6");
    else if (p.k === "glow") { const f = .5 + .5 * Math.sin(time * 3 + p.r * 7); circ(p.x, p.y, 9 * p.z, "rgba(200,255,120," + (.16 * f) + ")"); circ(p.x, p.y, 2 * p.z, "rgba(230,255,150," + (.5 + .5 * f) + ")"); }
    else if (p.k === "fly") { const f = Math.abs(Math.sin(time * 14 + p.r * 9)); ell(p.x - 4 * f, p.y, 4 * f + 1, 3, 0, "#ffd23f"); ell(p.x + 4 * f, p.y, 4 * f + 1, 3, 0, "#ffd23f"); ell(p.x, p.y, 1, 3.5, 0, "#4a3a2a"); }
  }
  ctx.globalAlpha = 1;
  weather = weather.filter(p => p.life > 0 && p.y < H + 20 && p.y > -30);
  const spx = Math.max(sp, c.boostT > 0 ? 0.9 : 0);
  if (spx > 0.35 && st === "run" && streaks.length < 14 && Math.random() < (c.boostT > 0 ? 0.6 : 0.2)) streaks.push({ x: Math.random() < .5 ? Math.random() * W * .16 : W - Math.random() * W * .16, y: -80, l: 40 + Math.random() * 60 });
  if (streaks.length) {
    ctx.strokeStyle = "rgba(255,255,255," + clamp((spx - 0.35) * 0.45, 0, .3) + ")"; ctx.lineWidth = 1.5; ctx.beginPath();
    for (const q of streaks) { q.y += (pxs * 1.4 + 200) * dt; ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y + q.l * (0.5 + spx)); }
    ctx.stroke(); streaks = streaks.filter(q => q.y < H + 10);
  }
  drawFlocks(dt, BIOMES[R.pb[c.ci]]);
  if (c.fx.fog > 0 && st === "run") { // Nebel: nur ums Auto herum klar
    const a = Math.min(1, c.fx.fog * 1.5, (LUCKY.fog.t - c.fx.fog) * 2) * .92, cx = W / 2, cy = H * .56, r0 = Math.min(W, H) * .14, r1 = Math.max(W, H) * .5;
    const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1); g.addColorStop(0, "rgba(225,230,236,0)"); g.addColorStop(.45, "rgba(225,230,236," + a * .8 + ")"); g.addColorStop(1, "rgba(225,230,236," + a + ")");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.globalAlpha = 0.4 + sp * 0.6; ctx.fillStyle = vign; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  drawScreenFx(dt, c);
}
/* ---------- Tunnel: Berg, Innenwände, Portale, Lüfter ---------- */
const MT = { wald: ["#55703f", "#465d34", "#6d8b52", "#7a7468"], schnee: ["#e8eef3", "#cdd7e0", "#ffffff", "#8e98a3"], vulkan: ["#3b3232", "#2b2424", "#4d403c", "#1f1a1a"],
  herbst: ["#8e8a4b", "#787440", "#a6a15e", "#857c6c"], wiese: ["#6aa84f", "#5a9343", "#80bf62", "#8a8478"] };
const tunVis = (i0, i1) => R.tunnels.filter(t => t.e && t.e >= i0 - 2 && t.s <= i1 + 2);
function drawMountains(TV, i0, i1, band, edge, line) {
  for (const tn of TV) {
    const a = Math.max(i0, tn.s), b = Math.min(i1, tn.e), P = MT[BIOMES[tn.bi].id] || MT.wald; if (b <= a) continue;
    for (const sd of [-1, 1]) {
      const out = i => sd * capOff(i, sd, mtOuter(tn, i));
      band(a, b, out, i => sd * capOff(i, sd, mtOuter(tn, i) + 3), "rgba(0,0,0,.13)");
      band(a, b, i => sd * (edgeOf(i) + .4), out, P[0]);
      band(a, b, i => sd * capOff(i, sd, mtOuter(tn, i) - 5), out, P[1]);
      band(a, b, i => sd * (edgeOf(i) + .4), i => sd * (edgeOf(i) + 3.2), P[3]);
      band(a, b, i => sd * (edgeOf(i) + 2.6), i => sd * (edgeOf(i) + 3.2), "rgba(0,0,0,.14)");
      ctx.lineWidth = .3; ctx.strokeStyle = P[2];
      for (const f of [.42, .7]) { line(edge(a, b, i => sd * capOff(i, sd, edgeOf(i) + 3.2 + (mtOuter(tn, i) - edgeOf(i) - 3.2) * f))); ctx.stroke(); }
    }
  }
}
function drawTunnelInside(TV, i0, i1, band, edge, line) {
  for (const tn of TV) {
    const a = Math.max(i0, tn.s), b = Math.min(i1, tn.e); if (b <= a) continue;
    for (const sd of [-1, 1]) {
      band(a, b, i => sd * R.pw[i] / 2, i => sd * (edgeOf(i) + .4), "#8f8b85");
      band(a, b, i => sd * (edgeOf(i) - .15), i => sd * (edgeOf(i) + .4), "#5f5b56");
      ctx.lineWidth = .14; ctx.strokeStyle = "#c4bfb6"; line(edge(a, b, i => sd * (R.pw[i] / 2 + .3))); ctx.stroke();
    }
    for (let i = a; i <= b; i++) if ((i - tn.s) % 55 === 28) {   // Notrufnische
      box(...side(i, edgeOf(i) - .2), R.pa[i], () => { ctx.fillStyle = "#e8590c"; ctx.fillRect(-1.1, -.35, 2.2, .7); ctx.fillStyle = "#fff"; ctx.fillRect(-.25, -.2, .5, .4); ctx.fillStyle = "#e8590c"; ctx.fillRect(-.06, -.15, .12, .3); ctx.fillRect(-.15, -.06, .3, .12); });
    }
  }
}
function drawTunnelRoad(TV, i0, i1, band) {
  for (const tn of TV) { const a = Math.max(i0, tn.s), b = Math.min(i1, tn.e); if (b > a) band(a, b, i => -R.pw[i] / 2, i => R.pw[i] / 2, "rgba(10,10,20,.18)"); }
}
// über dem Auto: Lampen an der Decke, Strahllüfter, Portale
function drawTunnelTop(TV, i0, i1, band, edge, line) {
  for (const tn of TV) {
    const a = Math.max(i0, tn.s), b = Math.min(i1, tn.e);
    for (let i = a - a % 6; i <= b; i += 6) { if (i < tn.s) continue; const [x, y] = side(i, R.pw[i] / 2 + .7); box(x, y, R.pa[i], () => { ctx.fillStyle = "#3d3a36"; ctx.fillRect(-.75, -.22, 1.5, .44); ctx.fillStyle = "#ffe8a8"; ctx.fillRect(-.6, -.12, 1.2, .24); }); }
    for (let i = a; i <= b; i++) if ((i - tn.s) % 64 === 40) box(R.px[i], R.py[i], R.pa[i], () => {
      for (const o of [-.75, .75]) {
        ctx.fillStyle = "rgba(0,0,0,.25)"; rrect(-1.5 + .4, o - .45 + .4, 3, .9, .4); ctx.fill();
        const g = ctx.createLinearGradient(0, o - .45, 0, o + .45); g.addColorStop(0, "#9aa0a6"); g.addColorStop(.5, "#d0d4d8"); g.addColorStop(1, "#6c7278");
        ctx.fillStyle = g; rrect(-1.5, o - .45, 3, .9, .4); ctx.fill();
        ell(-1.5, o, .12, .42, 0, "#43474c"); ell(1.5, o, .12, .42, 0, "#43474c");
      }
      ctx.fillStyle = "#55595e"; ctx.fillRect(-.15, -.9, .3, 1.8);
    });
    for (const p of [tn.s, tn.e]) {
      if (p < i0 - 3 || p > i1 + 3) continue;
      const pa = Math.max(0, p - 1), pb = Math.min(R.px.length - 1, p + 1), out = p === tn.s ? -1 : 1;
      band(pa, pb, i => -(edgeOf(i) + 1.8), i => edgeOf(i) + 1.8, "#c9c3b8");
      ctx.lineWidth = .25; ctx.strokeStyle = "#8a847a"; line(edge(pa, pb, i => -(edgeOf(i) + 1.8))); ctx.stroke(); line(edge(pa, pb, i => edgeOf(i) + 1.8)); ctx.stroke();
      // Flügelmauern
      const ca = Math.cos(R.pa[p]), sa = Math.sin(R.pa[p]);
      ctx.lineWidth = .7; ctx.strokeStyle = "#b5afa4"; ctx.lineCap = "round"; ctx.beginPath();
      for (const sd of [-1, 1]) { const [x, y] = side(p, sd * (edgeOf(p) + 1.6)); ctx.moveTo(x, y); ctx.lineTo(x + ca * out * 4 - sa * sd * 4, y + sa * out * 4 + ca * sd * 4); }
      ctx.stroke(); ctx.lineCap = "butt";
      // dunkle Öffnung auf der Innenseite
      const q = p === tn.s ? p + 1 : p - 1, qa = Math.min(p, q), qb = Math.max(p, q) + (p === tn.s ? 1 : 0);
      band(Math.min(qa, qb), Math.max(qa, qb), i => -(edgeOf(i) + .4), i => edgeOf(i) + .4, "rgba(0,0,0,.28)");
    }
  }
}
/* ---------- Gabelung: Verkehrsinsel + Sperrflächen ---------- */
function drawForks(i0, i1, band, edge, line) {
  for (const f of R.forks) {
    if (f.s + f.n < i0 - 2 || f.s > i1 + 2) continue;
    const ia = f.s + Math.floor(ISLE_A * f.n), ib = f.s + Math.ceil(ISLE_B * f.n);
    // Sperrflächen vor und hinter der Insel (weiße Schraffur)
    ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = .2;
    for (const [p, q] of [[f.s + Math.round(.1 * f.n), ia + 1], [f.s + Math.round(.9 * f.n), ib - 1]]) {
      const lo = Math.min(p, q), hi = Math.max(p, q), H = R.pih[f.s + Math.round(.5 * f.n)] || f.H;
      const hw = i => (H + .3) * clamp((i - p) / (q - p), 0, 1);
      const a = Math.max(i0, lo), b = Math.min(i1, hi); if (b <= a) continue;
      for (const sd of [-1, 1]) { line(edge(a, b, i => R.pic[i] + sd * hw(i))); ctx.stroke(); }
      ctx.beginPath();
      for (let i = a; i < b; i += 2) { const [x1, y1] = side(i, R.pic[i] - hw(i)), j = Math.min(b, i + 2), [x2, y2] = side(j, R.pic[j] + hw(j)); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
      ctx.stroke();
    }
    const a = Math.max(i0, ia - 1), b = Math.min(i1, ib + 1); if (b <= a) continue;
    const B = BIOMES[f.bi], top = i => R.pic[i] - R.pih[i], bot = i => R.pic[i] + R.pih[i];
    band(a, b, i => top(i) - .55, i => bot(i) + .55, "rgba(0,0,0,.16)");
    band(a, b, i => top(i) - .32, i => bot(i) + .32, "#cfd2d6");
    band(a, b, i => top(i) - .32, i => top(i) - .2, "#9ea3a9");
    band(a, b, i => top(i) + .02, i => bot(i) - .02, B.id === "dorf" || B.id === "wiese" ? "#79bf55" : B.ground);
    band(a, b, i => top(i) + .02, i => top(i) + .35, "rgba(0,0,0,.1)");
    if (B.id === "wiese" || B.id === "dorf" || B.id === "herbst") for (let i = Math.max(a, ia + 2); i < Math.min(b, ib - 2); i++) {
      const h = R.pih[i]; if (h < .8) continue;
      for (let q = 0; q < 2; q++) { const [x, y] = side(i, R.pic[i] + (hh(i * 2 + q, 61) - .5) * 2 * (h - .5)); circ(x, y, .16, hh(i, q + 62) < .3 ? FLOWC[(hh(i, q + 63) * 4) | 0] : "rgba(40,90,30,.35)"); }
    }
  }
}
/* ---------- Glücks-Kiste ---------- */
function drawLucky(b) {
  const bob = Math.sin(time * 3 + b.t0), sc = 1.3 + bob * .07;
  ell(b.x + .6, b.y + .6, 1.4, 1.4, 0, "rgba(0,0,0,.22)");
  const g = ctx.createRadialGradient(b.x, b.y, .5, b.x, b.y, 3.2); g.addColorStop(0, "rgba(255,212,59,.45)"); g.addColorStop(1, "rgba(255,212,59,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, 3.2, 0, TAU); ctx.fill();
  box(b.x, b.y, cam.a + PI / 2 + Math.sin(time * 1.4 + b.t0) * .18, () => {
    ctx.scale(sc, sc);
    ctx.fillStyle = "#8a5a00"; rrect(-1.05, -1.05, 2.1, 2.1, .28); ctx.fill();
    const gg = ctx.createLinearGradient(0, -.9, 0, .9); gg.addColorStop(0, "#ffe066"); gg.addColorStop(1, "#f08c00");
    ctx.fillStyle = gg; rrect(-.9, -.9, 1.8, 1.8, .2); ctx.fill();
    for (const [px, py] of [[-.68, -.68], [.68, -.68], [-.68, .68], [.68, .68]]) circ(px, py, .1, "#fff3bf");
    const u = (time * .5 + b.t0) % 1; ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.moveTo(-.9 + u * 2.4, -.9); ctx.lineTo(-.5 + u * 2.4, -.9); ctx.lineTo(-1.3 + u * 2.4, .9); ctx.lineTo(-1.7 + u * 2.4, .9); ctx.closePath(); ctx.save(); rrect(-.9, -.9, 1.8, 1.8, .2); ctx.clip(); ctx.fill(); ctx.restore();
    ctx.scale(.1, .1); ctx.font = "900 15px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineWidth = 3; ctx.strokeStyle = "#8a5a00"; ctx.strokeText("?", 0, 1); ctx.fillStyle = "#fff"; ctx.fillText("?", 0, 1);
  });
}
function drawBarrier(a, b, B, tol, edge, line) {
  const off = s => i => s * (R.pw[i] / 2 + tol + .35);
  for (const s of [-1, 1]) {
    // auf Brücken übernimmt das Geländer
    let segs = [], st0 = -1;
    for (let i = a; i <= b; i++) { const ok = !R.pbr[i] && !R.ptn[i]; if (ok && st0 < 0) st0 = i; if ((!ok || i === b) && st0 >= 0) { const e = ok ? i : i - 1; if (e > st0) segs.push([st0, e]); st0 = -1; } }
    for (const [p, q] of segs) {
      const L = edge(p, q, off(s));
      switch (B.barrier) {
        case "fence": ctx.lineWidth = .16; ctx.strokeStyle = "#8b6a45"; line(L); ctx.stroke(); for (let i = p; i <= q; i++) if (i % 3 === 0) { const k = (i - p) * 2; circ(L[k], L[k + 1], .2, "#6e5234"); } break;
        case "logs": ctx.lineWidth = .55; ctx.strokeStyle = "#6e4e31"; line(L); ctx.stroke(); ctx.lineWidth = .2; ctx.strokeStyle = "#8f6a45"; line(L); ctx.stroke(); break;
        case "dune": ctx.lineWidth = 1.2; ctx.strokeStyle = "rgba(170,120,60,.35)"; line(L); ctx.stroke(); for (let i = p; i <= q; i++) if (i % 5 === 0) { const k = (i - p) * 2; circ(L[k], L[k + 1], .3, "#b9805a"); } break;
        case "rail": ctx.lineWidth = .3; ctx.strokeStyle = "#7d858f"; line(L); ctx.stroke(); ctx.lineWidth = .12; ctx.strokeStyle = "#e3e7ec"; line(L); ctx.stroke(); for (let i = p; i <= q; i++) if (i % 3 === 0) { const k = (i - p) * 2; ctx.fillStyle = "#5c636c"; ctx.fillRect(L[k] - .15, L[k + 1] - .15, .3, .3); } break;
        case "snow": ctx.lineWidth = 1.4; ctx.strokeStyle = "#ffffff"; line(L); ctx.stroke(); ctx.lineWidth = .25; ctx.strokeStyle = "rgba(150,170,190,.5)"; line(edge(p, q, i => s * (R.pw[i] / 2 + tol - .35))); ctx.stroke(); break;
        case "rockwall": ctx.lineWidth = .9; ctx.strokeStyle = "#221d1d"; line(L); ctx.stroke(); for (let i = p; i <= q; i++) if (i % 2 === 0) { const k = (i - p) * 2; circ(L[k], L[k + 1], .45 + (i % 3) * .12, "#2e2828"); } break;
      }
    }
  }
}

/* ================= Effekte ================= */
let fts = [], rings = [], flocks = [], flash = 0, fdt = 0;
function floatText(x, y, txt, col) { if (fts.length < 14) fts.push({ x, y, txt, col: col || "#ffffff", life: 1 }); }
function ring(x, y, r1, col, w) { if (S.fx && rings.length < 12) rings.push({ x, y, r1, col, w: w || .5, life: 1 }); }
// schwebende Punkte (immer aufrecht zum Bildschirm)
function drawFloats(dt) {
  for (const f of fts) {
    f.life -= dt * .9;
    const a = Math.min(1, f.life * 2.5), rise = (1 - f.life) * 46, pop = f.life > .85 ? (f.life - .85) * 4 : 0;
    box(f.x, f.y, cam.a + PI / 2, () => {
      ctx.scale(1 / cam.s, 1 / cam.s); ctx.globalAlpha = Math.max(0, a);
      ctx.font = "800 " + Math.round(24 * (1 + pop)) + "px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.lineWidth = 5; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(20,26,36,.55)"; ctx.strokeText(f.txt, 0, -rise - 20);
      ctx.fillStyle = f.col; ctx.fillText(f.txt, 0, -rise - 20);
    });
  }
  ctx.globalAlpha = 1; fts = fts.filter(f => f.life > 0);
}
function drawRings(dt) {
  for (const q of rings) {
    q.life -= dt * 2.2; if (q.life <= 0) continue;
    const e = 1 - q.life * q.life;
    ctx.globalAlpha = q.life * .9; ctx.strokeStyle = q.col; ctx.lineWidth = q.w * (0.4 + q.life);
    ctx.beginPath(); ctx.arc(q.x, q.y, .8 + e * q.r1, 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1; rings = rings.filter(q => q.life > 0);
}
// Wolkenschatten ziehen langsam über die Landschaft
function drawClouds(view) {
  const G = 80, wx = time * 2.6, wy = time * 1.1;
  const gx0 = Math.floor((cam.x - view - wx) / G) - 1, gx1 = Math.floor((cam.x + view - wx) / G) + 1;
  const gy0 = Math.floor((cam.y - view - wy) / G) - 1, gy1 = Math.floor((cam.y + view - wy) / G) + 1;
  ctx.fillStyle = "rgba(20,30,60,.075)";
  for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
    const h = hh(gx, gy); if (h > .45) continue;
    const cx = (gx + hh(gx + 7, gy)) * G + wx, cy = (gy + hh(gx, gy + 7)) * G + wy, s = 9 + h * 26;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) { const a = k * 1.7 + h * 9, rr = s * (.55 + hh(gx * 3 + k, gy) * .4); ctx.moveTo(cx + Math.cos(a) * s * .5 + rr, cy + Math.sin(a) * s * .35); ctx.ellipse(cx + Math.cos(a) * s * .5, cy + Math.sin(a) * s * .35, rr, rr * .7, 0, 0, TAU); }
    ctx.fill();
  }
}
// Vogelschwärme fliegen über den Bildschirm
function drawFlocks(dt, B) {
  if (S.fx && flocks.length < 2 && ["wiese", "kueste", "herbst", "dorf", "wald"].includes(B.id) && Math.random() < dt * .035) {
    const fromL = Math.random() < .5, n = 4 + (Math.random() * 4 | 0);
    flocks.push({ x: fromL ? -60 : W + 60, y: H * (.1 + Math.random() * .5), vx: (fromL ? 1 : -1) * (55 + Math.random() * 35), vy: (Math.random() - .3) * 25, n, gull: B.id === "kueste", ph: Math.random() * 9 });
  }
  for (const f of flocks) {
    f.x += f.vx * dt; f.y += f.vy * dt;
    const dir = Math.sign(f.vx);
    for (let k = 0; k < f.n; k++) {
      const row = Math.ceil(k / 2), side = k % 2 ? 1 : -1, px = f.x - dir * row * 16, py = f.y + side * row * 12, fl = Math.sin(time * 9 + f.ph + k) * 4;
      ctx.strokeStyle = "rgba(0,0,0,.15)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px + 24 - 6, py + 30 + fl); ctx.lineTo(px + 24, py + 33); ctx.lineTo(px + 24 + 6, py + 30 + fl); ctx.stroke();
      ctx.strokeStyle = f.gull ? "#ffffff" : "#2b2f36"; ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath(); ctx.moveTo(px - 7, py - 2 + fl); ctx.lineTo(px, py + 2); ctx.lineTo(px + 7, py - 2 + fl); ctx.stroke();
    }
  }
  flocks = flocks.filter(f => f.x > -200 && f.x < W + 200);
}
// Leuchtender Rand beim Schub, weißer Blitz beim Crash
function drawScreenFx(dt, c) {
  if (S.fx && c.fire && st === "run") {
    const a = .22 + .08 * Math.sin(time * 14), hd = H * .22, g = ctx.createLinearGradient(0, H, 0, H - hd); g.addColorStop(0, "rgba(255,90,20," + a + ")"); g.addColorStop(1, "rgba(255,90,20,0)"); ctx.fillStyle = g; ctx.fillRect(0, H - hd, W, hd);
  }
  if (S.fx && c.boostT > 0 && st === "run") {
    const a = Math.min(1, c.boostT * 1.5) * (.28 + .08 * Math.sin(time * 20)), wd = Math.min(W, H) * .16;
    for (const [x0, x1] of [[0, wd], [W, W - wd]]) { const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, "rgba(77,171,247," + a + ")"); g.addColorStop(1, "rgba(77,171,247,0)"); ctx.fillStyle = g; ctx.fillRect(Math.min(x0, x1), 0, wd, H); }
  }
  if (flash > 0) { ctx.fillStyle = "rgba(255,255,255," + (flash * .55) + ")"; ctx.fillRect(0, 0, W, H); flash = Math.max(0, flash - dt * 2.5); }
}

/* ================= Anzeige ================= */
let lastM = 1, lastFx = "";
let hudAt = 0;
const NF = new Intl.NumberFormat("de-DE");
function hud() {
  const c = car, d = Math.round(c.ci * SP);
  const hn = performance.now();
  if (hn - hudAt > 90 || st !== "run") { // Zahlen ~10×/s: jede Änderung kostet ein Layout
    hudAt = hn;
    $("sc").textContent = NF.format(d + score);
    $("dist").textContent = NF.format(d) + " m";
    $("kmh").textContent = Math.round(Math.hypot(c.vx, c.vy) * 3.6);
  }
  const on = (c.drifting || c.chainT > 0) && c.dPts > 1 && st === "run";
  $("combo").classList.toggle("on", on);
  if (on) {
    const m = mult(); if (m > lastM && S.fx) { const el = $("cm"); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); } lastM = m;
    $("cm").textContent = "×" + m; $("cp").textContent = "DRIFT +" + Math.round(c.dPts).toLocaleString("de-DE");
    const tier = c.drifting && S.g.turbo > 0 ? turboTier(c.dT) : 0;
    $("combo").classList.toggle("fire", !!c.fire);
    $("cz").textContent = c.fire ? "ON FIRE · Punkte ×1,5" : c.zoneHit ? "DRIFT-ZONE ×2" : c.surf ? c.surf.name + "!" : tier ? "Turbo " + "●".repeat(tier) + "○".repeat(3 - tier) : "";
    $("cz").style.color = c.fire ? "#ff922b" : !c.zoneHit && !c.surf && tier ? TCOL[tier] : "";
    $("chainbar").style.width = (c.drifting ? 100 : c.chainT * 100) + "%";
  }
  // aktive Glücks-Effekte
  let fx = ""; if (st === "run") for (const k in LUCKY) if (c.fx[k] > 0) fx += (fx ? "   " : "") + LUCKY[k].ic + " " + Math.ceil(c.fx[k]);
  if (fx !== lastFx) { lastFx = fx; $("fx").textContent = fx; $("fx").classList.toggle("on", !!fx); }
  const inp = input(); $("pl").classList.toggle("on", inp < 0); $("pr").classList.toggle("on", inp > 0);
}

/* ================= Tag und Nacht ================= */
// Ein Tag dauert 4 km: Tag → Abend → Nacht → Morgen
const DAYLEN = 4000;
function nightAt(d) {
  const u = (d % DAYLEN) / DAYLEN;
  if (u < .45) return 0; if (u < .55) return (u - .45) / .1; if (u < .9) return 1; return 1 - (u - .9) / .1;
}
let N = 0, lights = [], cones = [], dayPhase = 0, forceN = null, drawMs = 0;
const lc = document.createElement("canvas"), lctx = lc.getContext("2d");
function addL(x, y, r, a, col, force) { if (lights.length < 110) lights.push([x, y, r, a, col, force]); }
const LAMPC = "255,200,110", LAVAC = "255,110,30";
function collectLights(c, C, i0, i1, eachDeco, TV) {
  lights = []; cones = [];
  for (const tn of TV) { const a = Math.max(i0, tn.s), b = Math.min(i1, tn.e); for (let i = a - a % 6; i <= b; i += 6) if (i >= tn.s) { const [x, y] = side(i, R.pw[i] / 2 - .6); addL(x, y, 5, .85, "255,175,80", 1); } }
  for (let k = Math.max(0, lowerBound(R.boxes, i0 - 5)); k < R.boxes.length && R.boxes[k].i <= i1 + 5; k++) { const b = R.boxes[k]; if (!b.got) addL(b.x, b.y, 3.6, .9, "255,210,80"); }
  const fx = Math.cos(c.a), fy = Math.sin(c.a);
  if (st !== "over") cones.push([c.x, c.y, c.a, C.len / 2, 24, 7, 1]);
  addL(c.x, c.y, 4.2, .55);
  addL(c.x - fx * C.len / 2, c.y - fy * C.len / 2, c.drifting || st === "crash" ? 2.8 : 1.6, .8, "255,40,30");
  if (S.neon[S.car]) addL(c.x, c.y, 5, .9, NEONC);
  for (const o of R.traffic) {
    if (o.gone || o.s < i0 - 10 || o.s > i1 + 12) continue;
    const K = TRAF[o.kind], ox = Math.cos(o.a), oy = Math.sin(o.a);
    cones.push([o.x, o.y, o.a, K.L / 2, 15, 5, .85]); addL(o.x, o.y, 3.5, .4);
    addL(o.x - ox * K.L / 2, o.y - oy * K.L / 2, 1.6, .7, "255,40,30");
    if (o.kind === "plow" && (time * 2.2) % 1 < .5) addL(o.x, o.y, 7, .8, "255,180,40");
  }
  for (let k = Math.max(0, lowerBound(R.pads, i0 - 5)); k < R.pads.length && R.pads[k].i <= i1 + 5; k++) { const p = R.pads[k]; if (!p.hit) addL(p.x, p.y, 6.5, .95, "80,190,255"); }
  for (let k = Math.max(0, lowerBound(R.stars, i0 - 5)); k < R.stars.length && R.stars[k].i <= i1 + 5; k++) { const s = R.stars[k]; if (!s.got) addL(s.x, s.y, 2.4, .75, "255,220,90"); }
  for (let k = Math.max(0, lowerBound(R.obs, i0 - 40)); k < R.obs.length && R.obs[k].i <= i1 + 40; k++) { const o = R.obs[k]; if (o.kind === "bake" && o.k % 2 === 0 && (time * 3 + o.k * .08) % 1 < .45) addL(o.x2, o.y2, 2.6, .9, "255,180,40"); }
  for (const rv of R.rivers) if (rv.k === "lava" && rv.i >= i0 - 30 && rv.i <= i1 + 30) for (let q = 0; q <= 4; q++) addL(rv.x1 + (rv.x2 - rv.x1) * q / 4, rv.y1 + (rv.y2 - rv.y1) * q / 4, rv.w * 1.3, .8, LAVAC);
  eachDeco(d => {
    switch (d.t) {
      case "lamp": addL(d.x, d.y, 7, 1, LAMPC); break;
      case "slamp": addL(d.x - Math.sin(d.a) * d.c * -1.5, d.y + Math.cos(d.a) * d.c * -1.5, 7, 1, LAMPC); break;
      case "home": if (d.v % 3) addL(d.x - Math.sin(d.a) * d.c * 9, d.y + Math.cos(d.a) * d.c * 9, 6, .6, LAMPC); break;
      case "bus": addL(d.x, d.y, 3.5, .6, "200,230,255"); break;
      case "post": if (d.c > 0 && Math.hypot(d.x - c.x, d.y - c.y) < 28) addL(d.x, d.y, .9, .9, "255,160,60"); break;
      case "house": if (d.c % 2 === 0) addL(d.x, d.y, 4.5, .6, LAMPC); break;
      case "camp": addL(d.x, d.y, 8, 1, "255,140,40"); break;
      case "cabin": case "church": case "stall": addL(d.x, d.y, 4, .55, LAMPC); break;
      case "lavapool": addL(d.x, d.y, 5 * d.s, .85, LAVAC); break;
      case "vent": addL(d.x, d.y, 2.5, .6, LAVAC); break;
      case "volcano": addL(d.x, d.y, 9 * d.s, 1, LAVAC); break;
      case "fountain": addL(d.x, d.y, 3, .5, "150,200,255"); break;
      case "lighthouse": addL(d.x, d.y, 4, 1, "255,240,180"); cones.push([d.x, d.y, time * .9 + d.c, 0, 34, 5, 1]); break;
      case "crowd": addL(d.x, d.y, 4, .45, LAMPC); break;
    }
  });
  let n = 0; for (const p of parts) if ((p.k === "flame" || p.k === "tspark" || p.k === "fire") && n++ < 30) addL(p.x, p.y, 1.4, .6, "255,150,60");
}
function renderNight(WM, TV, i0, i1) {
  const cw = cv.width >> 1, ch = cv.height >> 1;
  if (lc.width !== cw || lc.height !== ch) { lc.width = cw; lc.height = ch; }
  lctx.globalCompositeOperation = "source-over"; lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, cw, ch);
  if (N > .02) { lctx.fillStyle = "rgba(6,10,34," + (.66 * N) + ")"; lctx.fillRect(0, 0, cw, ch); }
  lctx.setTransform(WM.a / 2, WM.b / 2, WM.c / 2, WM.d / 2, WM.e / 2, WM.f / 2);
  // Tunnel innen dunkel (zu den Portalen hin heller)
  const TD = .72, FADE = 12;
  for (const tn of TV) {
    const poly = (p, q, fill) => { const a = Math.max(i0, p), b = Math.min(i1, q); if (b <= a) return; lctx.beginPath(); for (let k = a; k <= b; k++) { const [x, y] = side(k, -(edgeOf(k) + .4)); k === a ? lctx.moveTo(x, y) : lctx.lineTo(x, y); } for (let k = b; k >= a; k--) { const [x, y] = side(k, edgeOf(k) + .4); lctx.lineTo(x, y); } lctx.closePath(); lctx.fillStyle = fill; lctx.fill(); };
    const grad = (p, q) => { const g = lctx.createLinearGradient(R.px[p], R.py[p], R.px[q], R.py[q]); g.addColorStop(0, "rgba(4,6,16,.12)"); g.addColorStop(1, "rgba(4,6,16," + TD + ")"); return g; };
    poly(tn.s, tn.s + FADE, grad(tn.s, tn.s + FADE));
    poly(tn.s + FADE, tn.e - FADE, "rgba(4,6,16," + TD + ")");
    poly(tn.e - FADE, tn.e, grad(tn.e, tn.e - FADE));
  }
  lctx.globalCompositeOperation = "destination-out";
  for (const [x, y, r, a] of lights) { const g = lctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, "rgba(0,0,0," + a + ")"); g.addColorStop(1, "rgba(0,0,0,0)"); lctx.fillStyle = g; lctx.beginPath(); lctx.arc(x, y, r, 0, TAU); lctx.fill(); }
  for (const [x, y, a, s, len, hw, str] of cones) {
    lctx.save(); lctx.translate(x, y); lctx.rotate(a);
    const g = lctx.createLinearGradient(s, 0, s + len, 0); g.addColorStop(0, "rgba(0,0,0," + (.95 * str) + ")"); g.addColorStop(1, "rgba(0,0,0,0)");
    lctx.fillStyle = g; lctx.beginPath(); lctx.moveTo(s, -.9); lctx.lineTo(s + len, -hw); lctx.lineTo(s + len, hw); lctx.lineTo(s, .9); lctx.closePath(); lctx.fill(); lctx.restore();
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(lc, 0, 0, cv.width, cv.height); ctx.restore();
  // farbiger Schein (additiv)
  ctx.globalCompositeOperation = "lighter";
  for (const [x, y, r, a, col, force] of lights) if (col && (force || N > .02)) { const g = ctx.createRadialGradient(x, y, 0, x, y, r * .9); g.addColorStop(0, "rgba(" + col + "," + (.32 * a * (force ? .4 : N)) + ")"); g.addColorStop(1, "rgba(" + col + ",0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * .9, 0, TAU); ctx.fill(); }
  ctx.globalCompositeOperation = "source-over";
}
function dayBanner(d) {
  const u = (d % DAYLEN) / DAYLEN, ph = u < .45 ? 0 : u < .55 ? 1 : u < .9 ? 2 : 3;
  if (ph !== dayPhase) { dayPhase = ph; if (ph === 1) banner("Es wird Abend"); if (ph === 2) banner("Nachtfahrt"); if (ph === 3) banner("Guten Morgen!"); }
}


/* ================= Lackierung + Neon ================= */
const NEONC = "0,230,255";
const hexShade = (h, f) => { const [r, g, b] = hex(h), k = f < 0 ? 0 : 255, q = Math.abs(f), t = v => Math.round(v + (k - v) * q).toString(16).padStart(2, "0"); return "#" + t(r) + t(g) + t(b); };
const baseCol = id => BASE_PAINT[id];
// Hauptfarbe + Dachfarbe; beim Bulli ist die Lackierung die untere Farbe
function vehCols(id, paint) { const C = S.cars[id], p = paint || S.paint[id] || baseCol(id); return id === "bus" ? [C.col, p] : [p, p === baseCol(id) ? C.roof : hexShade(p, -.3)]; }
function drawNeon(c, C) {
  const pu = .75 + .25 * Math.sin(time * 4);
  box(c.x, c.y, c.a, () => { const g = ctx.createRadialGradient(0, 0, .5, 0, 0, C.len * .75); g.addColorStop(0, "rgba(" + NEONC + "," + (.55 * pu) + ")"); g.addColorStop(1, "rgba(" + NEONC + ",0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, C.len * .75, C.wid * .95, 0, 0, TAU); ctx.fill(); });
}

/* ================= Geister (Mitspieler, per Relay) ================= */
// Jede Probe: Position, Winkel, Drift, Feuer, Crash. Gezeichnet wird leicht vorausgerechnet und geglättet.
const ghosts = new Map();
function ghostSample(id, info, s) {
  let g = ghosts.get(id);
  const now = performance.now();
  if (!g || g.seed !== info.seed) { g = { seed: info.seed, prev: null, cur: null, x: s.x, y: s.y, a: s.a }; ghosts.set(id, g); }
  Object.assign(g, { name: info.name, car: S.cars[info.car] ? info.car : "kombi", paint: info.paint, neon: !!info.neon });
  g.prev = g.cur; g.cur = { ...s, t: now };
}
function ghostStep(dt) {
  const now = performance.now();
  for (const [id, g] of ghosts) {
    if (!g.cur) continue;
    if (now - g.cur.t > 6000) { ghosts.delete(id); continue; }
    let tx = g.cur.x, ty = g.cur.y, ta = g.cur.a;
    if (g.prev && !g.cur.c) { // ein Stück vorausrechnen, damit der Geist nicht hinterherhinkt
      const span = Math.max(40, g.cur.t - g.prev.t), u = Math.min(1.2, (now - g.cur.t) / span);
      tx += (g.cur.x - g.prev.x) * u; ty += (g.cur.y - g.prev.y) * u; ta += angDiff(g.prev.a, g.cur.a) * u;
    }
    const k = 1 - Math.exp(-14 * dt);
    if (Math.hypot(tx - g.x, ty - g.y) > 40) { g.x = tx; g.y = ty; g.a = ta; }
    else { g.x += (tx - g.x) * k; g.y += (ty - g.y) * k; g.a += angDiff(g.a, ta) * k; }
  }
}
function drawGhosts(view) {
  for (const g of ghosts.values()) {
    if (!g.cur || Math.abs(g.x - cam.x) > view || Math.abs(g.y - cam.y) > view) continue;
    const C = S.cars[g.car], [vc, vr] = vehCols(g.car, g.paint);
    ctx.globalAlpha = g.cur.c ? .3 : .55;
    if (g.neon) drawNeon(g, C);
    box(g.x, g.y, g.a, () => drawVehicle(g.car, C.len, C.wid, vc, vr, 0, !!g.cur.d, { boost: false }));
    ctx.globalAlpha = 1;
    if (g.cur.f && !g.cur.c && S.fx && Math.random() < .5) parts.push({ x: g.x - Math.cos(g.a) * C.len * .4, y: g.y - Math.sin(g.a) * C.len * .4, vx: (Math.random() - .5) * 4, vy: (Math.random() - .5) * 4, life: .4, r: .3, k: "flame" });
  }
}
function drawGhostNames(view) {
  for (const g of ghosts.values()) {
    if (!g.cur || Math.abs(g.x - cam.x) > view || Math.abs(g.y - cam.y) > view) continue;
    box(g.x, g.y, cam.a + PI / 2, () => {
      ctx.scale(1 / cam.s, 1 / cam.s); ctx.globalAlpha = g.cur.c ? .5 : .9;
      ctx.font = "700 13px system-ui, sans-serif"; ctx.textAlign = "center";
      const txt = (g.cur.c ? "💥 " : "") + g.name, w = ctx.measureText(txt).width + 14;
      ctx.fillStyle = "rgba(20,26,36,.6)"; rrect(-w / 2, -48, w, 20, 10); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.fillText(txt, 0, -33);
    });
    ctx.globalAlpha = 1;
  }
}

/* ================= Fahrzeug-Bild (Auswahl) ================= */
const ICONS = {};
function carIcon(id, paint) {
  const C = S.cars[id], key = id + vehCols(id, paint).join("");
  if (!ICONS[key]) {
    const k = 2, cvs = document.createElement("canvas"); cvs.width = 40 * k; cvs.height = 72 * k;
    const prev = ctx; ctx = cvs.getContext("2d");
    try { ctx.translate(20 * k, 36 * k); ctx.rotate(-PI / 2); ctx.scale(12.5 * k, 12.5 * k); const [vc, vr] = vehCols(id, paint); drawVehicle(id, C.len, C.wid, vc, vr, 0, false); } finally { ctx = prev; }
    ICONS[key] = cvs.toDataURL();
  }
  return ICONS[key];
}

/* ================= Schleife ================= */
let last = performance.now(), alive = true, lastCount = "";
function finish() {
  st = "over"; overAt = performance.now();
  const dist = Math.round(car.ci * SP);
  hooks.onOver && hooks.onOver({ dist, score: dist + score, coins: runCoins, why: crashWhy, kmh: crashKmh, training });
}
function countdown() {
  let txt = "";
  if (st === "ready") { const left = startAtMs - Date.now(); txt = left > 3000 ? "" : String(Math.max(1, Math.ceil(left / 1000))); }
  if (txt !== lastCount) { lastCount = txt; const el = $("count"); el.textContent = txt; el.classList.toggle("on", !!txt); if (txt) sfx("cone"); }
}
function loop(now) {
  if (!alive) return;
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
  if (st === "ready" && Date.now() >= startAtMs) { st = "run"; t = 0; popup("Los!"); sfx("bonus"); ptrs.clear(); }
  if ((st === "run" || st === "crash") && dt > 0) {
    const pd = st === "crash" ? dt * .35 : dt, n = Math.max(1, Math.ceil(pd * 120 - 1e-6)), h = pd / n;
    for (let k = 0; k < n; k++) { physics(h); if (st === "run") t += h; }
    if (st === "crash") { crashT -= dt; if (crashT <= 0) finish(); }
  }
  if (st !== "idle" && !root.hidden) { ghostStep(dt); const t0 = performance.now(); draw(st === "crash" ? dt * .35 : dt); drawMs += (performance.now() - t0 - drawMs) * .1; hud(); countdown(); }
  if (car) audioFrame();
}

/* ================= Eingabe ================= */
const isUi = e => e.target.closest("button, a, input, select, .card");
const sideOf = x => { const r = root.getBoundingClientRect(); return x < r.left + r.width / 2 ? -1 : 1; };
const onDown = e => {
  if (isUi(e)) return; e.preventDefault(); audioInit();
  if (st === "over") { if (performance.now() - overAt > 450 && hooks.onTap) hooks.onTap(); return; }
  ptrs.set(e.pointerId, sideOf(e.clientX));
};
const onMove = e => { if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, sideOf(e.clientX)); };
const onUp = e => ptrs.delete(e.pointerId);
const onBlur = () => { ptrs.clear(); keys.l = keys.r = false; };
const onKey = e => {
  if (!root.isConnected || root.closest("[hidden]")) return;
  if (e.target && e.target.closest && e.target.closest("input, textarea, select")) return;
  if (e.key === "ArrowLeft" || e.key === "a") { keys.l = true; e.preventDefault(); audioInit(); }
  if (e.key === "ArrowRight" || e.key === "d") { keys.r = true; e.preventDefault(); audioInit(); }
  if ((e.key === " " || e.key === "Enter") && st === "over" && performance.now() - overAt > 450 && hooks.onTap) { e.preventDefault(); hooks.onTap(); }
};
const onKeyUp = e => { if (e.key === "ArrowLeft" || e.key === "a") keys.l = false; if (e.key === "ArrowRight" || e.key === "d") keys.r = false; };
const onCtx = e => e.preventDefault();
root.addEventListener("pointerdown", onDown);
root.addEventListener("pointermove", onMove);
for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) root.addEventListener(ev, onUp);
root.addEventListener("contextmenu", onCtx);
addEventListener("blur", onBlur);
addEventListener("keydown", onKey);
addEventListener("keyup", onKeyUp);
function syncSnd() { $("snd").classList.toggle("muted", !S.sound); }
$("snd").addEventListener("click", () => { S.sound = !S.sound; syncSnd(); if (S.sound) audioInit(); hooks.onSound && hooks.onSound(S.sound); });
$("quit").addEventListener("click", () => hooks.onQuit && hooks.onQuit());
const ro = new ResizeObserver(() => resize()); ro.observe(cv);
syncSnd();
// Nur im Rennen mit voller Bildrate; im Menü fast aus, nach der Fahrt (Geister schauen) halb so oft
const stopLoop = frameLoop(loop, () => (root.hidden || st === "idle" ? 2 : st === "over" ? 30 : 60));

/* ================= Schnittstelle für client.ts ================= */
return {
  /** Neue Fahrt vorbereiten; los geht's zur lokalen Zeit startAt (Date.now()-Skala) */
  start(opts) {
    runSeed = opts.seed; training = !!opts.training; S.car = S.cars[opts.car] ? opts.car : "kombi";
    S.paint = { [S.car]: opts.paint }; S.neon = { [S.car]: !!opts.neon };
    if (!training) ghosts.clear();
    reset(); startAtMs = opts.startAt; st = Date.now() >= startAtMs ? "run" : "ready"; lastCount = "";
    last = performance.now(); ptrs.clear(); keys.l = keys.r = false; resize();
  },
  /** Fahrt ohne Meldung beenden (Server hat sie schon gewertet) */
  stop() { if (st === "run" || st === "ready") { st = "over"; overAt = performance.now(); } },
  /** Bild leeren (kein Rennen) */
  idle() { st = "idle"; ghosts.clear(); },
  stats() { const dist = car ? Math.round(car.ci * SP) : 0; return { st, dist, score: dist + score, coins: runCoins, training, seed: runSeed }; },
  sample() { return { x: +car.x.toFixed(2), y: +car.y.toFixed(2), a: +car.a.toFixed(3), d: car.drifting ? 1 : 0, f: car.fire ? 1 : 0, c: st === "crash" || st === "over" ? 1 : 0 }; },
  ghost(id, info, s) { ghostSample(id, info, s); },
  dropGhost(id) { ghosts.delete(id); },
  icon: carIcon,
  carInfo: id => ({ name: S.cars[id].name, tag: S.cars[id].tag }),
  setSound(v) { S.sound = !!v; syncSnd(); },
  setFx(v) { S.fx = !!v; },
  unlockAudio() { audioInit(); },
  sfx,
  /** nur für Tests */
  debug: { get drawMs() { return drawMs; }, get car() { return car; }, get R() { return R; }, get st() { return st; }, keys, setPractice(v) { S.practice = v; },
    /** Standbild an Streckenpunkt i (für Bild-Vergleiche), night = 0…1 oder null */
    pose(i, night, v) { extendRoad(i + 700); const a = R.pa[i], sp = v || 25; Object.assign(car, { x: R.px[i], y: R.py[i], a, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, ci: i }); cam.x = car.x; cam.y = car.y; cam.a = a; cam.s = 0; st = "over"; forceN = night == null ? null : night; } },
  destroy() {
    alive = false; stopLoop(); ro.disconnect();
    removeEventListener("blur", onBlur); removeEventListener("keydown", onKey); removeEventListener("keyup", onKeyUp);
    if (AU.a) AU.a.close().catch(() => {});
  },
};
}

const SVG_ON = '<svg class="on" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
const SVG_OFF = '<svg class="off" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="m17 9 5 6m0-6-5 6"/></svg>';
const SVG_FLAG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5" fill="currentColor"/></svg>';
const TEMPLATE = `<canvas class="querbeet-cv" data-q="cv"></canvas>
<div class="querbeet-hud">
  <div class="querbeet-pill"><div class="querbeet-sc" data-q="sc">0</div><div class="querbeet-sub" data-q="dist">0 m</div></div>
  <div class="querbeet-right">
    <div class="querbeet-pill"><span class="querbeet-kmh" data-q="kmh">0</span> <span class="querbeet-sub">km/h</span></div>
    <button class="querbeet-ib" data-q="snd" aria-label="Ton an oder aus">${SVG_ON}${SVG_OFF}</button>
    <button class="querbeet-ib" data-q="quit" aria-label="Fahrt aufgeben">${SVG_FLAG}</button>
  </div>
</div>
<div class="querbeet-combo querbeet-shout" data-q="combo"><div class="querbeet-m" data-q="cm">×1</div><div class="querbeet-p" data-q="cp">DRIFT</div><div class="querbeet-z" data-q="cz"></div><div class="querbeet-chain"><i data-q="chainbar"></i></div></div>
<div class="querbeet-pop querbeet-shout" data-q="pop"></div>
<div class="querbeet-fx" data-q="fx"></div>
<div class="querbeet-biome" data-q="biome"></div>
<div class="querbeet-count querbeet-shout" data-q="count"></div>
<div class="querbeet-pads"><div class="querbeet-pad" data-q="pl"><svg width="44" height="44" viewBox="0 0 24 24" fill="currentColor"><path d="M15 4 6 12l9 8z"/></svg></div><div class="querbeet-pad" data-q="pr"><svg width="44" height="44" viewBox="0 0 24 24" fill="currentColor"><path d="m9 4 9 8-9 8z"/></svg></div></div>
<div class="querbeet-standings" data-q="standings"></div>
<div class="querbeet-layer" data-q="layer"></div>`;
