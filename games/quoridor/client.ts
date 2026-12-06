/**
 * Quoridor – Client-UI.
 *
 * Ein einziges SVG: Wiese (9×9 Grasfelder mit Halmen, Klee und Blümchen), Holzrahmen,
 * Holzbalken als Wände (Maserung, Fase, Schlagschatten) und geschnitzte Figuren.
 *
 * - Jeder sieht das Brett aus seiner Richtung: die eigene Figur steht immer unten.
 *   Intern rechnen wir in Server-Koordinaten und drehen nur zum Zeichnen/Klicken.
 * - Vorschau: gültige Zielfelder (inkl. Sprünge) leuchten, beim Überfahren erscheint
 *   eine Geisterfigur. Im Wand-Modus folgt eine halbtransparente Holzwand der Maus –
 *   rot, wenn sie nicht erlaubt ist (gleiche Regeln wie der Server, rules.ts).
 * - Maus: Klick setzt, Rechtsklick / Taste R dreht. Touch: Tippen zeigt die Vorschau,
 *   nochmal Tippen auf dieselbe Stelle dreht, „Setzen“ bestätigt.
 * - Farben nur über Design-Variablen → Tag/Nacht funktioniert automatisch.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { N, SLOTS, pawnTargets, wallError, wallKey, wallSet, type Orientation, type Pos, type Target, type Wall } from "./rules";
import type { Move, SideId, View } from "./server";
import { Sfx } from "./client-sound";

// ------------------------------------------------------------------ Geometrie (SVG-Einheiten)

const C = 100; // Feld
const G = 30; // Rille
const F = 46; // Rahmen
const P = C + G; // Raster
const SIZE = N * C + (N - 1) * G + 2 * F;
const WALL_LEN = 2 * C + G - 6;
const WALL_TH = G + 12; // etwas breiter als die Rille → liegt sichtbar auf dem Gras

const PLAYER_COLORS = ["--fun-1", "--fun-5", "--fun-3", "--fun-6"];
const SIDE_ROT: Record<SideId, number> = { S: 0, E: 1, N: 2, W: 3 };
const GOAL_EDGE: Record<SideId, number> = { S: 0, E: 3, N: 2, W: 1 }; // 0=oben 1=rechts 2=unten 3=links

const SVGNS = "http://www.w3.org/2000/svg";

function s<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | null | undefined> = {},
  ...children: (SVGElement | null | undefined)[]
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  for (const c of children) if (c) el.append(c);
  return el;
}

// Drehung um 90° im Uhrzeigersinn (k-mal)
function rotCell(p: Pos, k: number): Pos {
  let { x, y } = p;
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) [x, y] = [N - 1 - y, x];
  return { x, y };
}
function rotWall(w: Wall, k: number): Wall {
  let { x, y, o } = w;
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) {
    [x, y] = [SLOTS - 1 - y, x];
    o = o === "h" ? "v" : "h";
  }
  return { x, y, o };
}

const cellX = (sx: number) => F + sx * P;
const cellCenter = (p: Pos) => ({ cx: cellX(p.x) + C / 2, cy: cellX(p.y) + C / 2 });

/** Kleiner deterministischer Hash für die Deko (damit sie nicht flackert). */
function hash(n: number): number {
  let t = (n + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ CSS

const CSS = `
.quoridor {
  --qd-wood: color-mix(in srgb, color-mix(in srgb, var(--fun-2) 82%, var(--fun-1)) 70%, black);
  --qd-wood-hi: color-mix(in srgb, var(--fun-3) 35%, var(--fun-2));
  --qd-wood-lo: color-mix(in srgb, color-mix(in srgb, var(--fun-2) 80%, var(--fun-1)) 38%, black);
  --qd-grain: color-mix(in srgb, var(--fun-2) 25%, black);
  --qd-grass: var(--ground);
  --qd-grass-sun: color-mix(in srgb, var(--ground) 78%, var(--fun-3));
  --qd-grass-deep: color-mix(in srgb, var(--ground) 55%, var(--ground-edge));
  --qd-blade: color-mix(in srgb, var(--ground-edge) 85%, black);
  --qd-blade-hi: color-mix(in srgb, var(--ground) 70%, white);
  --qd-soil: color-mix(in srgb, var(--ground-edge) 62%, color-mix(in srgb, var(--fun-2) 45%, black));
  display: flex; flex-direction: column; gap: var(--space-3);
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
.quoridor-status {
  display: flex; align-items: center; gap: var(--space-3);
  min-height: var(--tap); padding: var(--space-2) var(--space-4);
}
.quoridor-status-text { flex: 1; font-weight: 700; line-height: 1.25; }
.quoridor-status-text small { display: block; font-weight: 400; color: var(--muted); }
.quoridor-status.is-me { box-shadow: var(--shadow), 0 0 0 3px color-mix(in srgb, var(--pc, var(--accent)) 55%, transparent); }
.quoridor-turn-dot {
  flex: none; width: 1.1rem; height: 1.1rem; border-radius: 50%;
  background: var(--pc, var(--muted));
  box-shadow: inset 0 -3px 0 rgb(0 0 0 / .25), 0 0 0 3px color-mix(in srgb, var(--pc, var(--muted)) 35%, transparent);
}
.quoridor-status.is-me .quoridor-turn-dot { animation: quoridor-pulse 1.4s ease-in-out infinite; }
@keyframes quoridor-pulse { 50% { transform: scale(1.25); } }

.quoridor-board-wrap {
  width: min(100%, max(300px, calc(100dvh - 300px)));
  margin: 0 auto; position: relative;
}
.quoridor-board {
  display: block; width: 100%; height: auto; aspect-ratio: 1;
  touch-action: manipulation; cursor: pointer;
  filter: drop-shadow(0 10px 18px rgb(0 0 0 / .25));
}
.quoridor-board.mode-wall { cursor: crosshair; }
.quoridor-board.locked { cursor: default; }

/* Figuren */
.quoridor-pawn { transition: transform .42s cubic-bezier(.3, 1.35, .5, 1); }
.quoridor-pawn-body { transform-box: fill-box; transform-origin: 50% 100%; }
.quoridor-pawn.hop .quoridor-pawn-body { animation: quoridor-hop .42s ease-out; }
.quoridor-pawn.bigHop .quoridor-pawn-body { animation: quoridor-bighop .55s ease-out; }
.quoridor-pawn.winner .quoridor-pawn-body { animation: quoridor-cheer .8s ease-in-out infinite; }
@keyframes quoridor-hop { 40% { transform: translateY(-22px) scale(1.04, .97); } 80% { transform: scale(1.06, .92); } }
@keyframes quoridor-bighop { 45% { transform: translateY(-60px) scale(1.06); } 85% { transform: scale(1.08, .9); } }
@keyframes quoridor-cheer { 0%, 100% { transform: none; } 40% { transform: translateY(-26px); } 60% { transform: translateY(-26px) rotate(6deg); } }
.quoridor-ring { animation: quoridor-ring 1.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes quoridor-ring { 0%, 100% { opacity: .9; transform: scale(1); } 50% { opacity: .35; transform: scale(1.18); } }

/* Zielfelder */
.quoridor-target { transition: opacity .15s; }
.quoridor-target-dot { animation: quoridor-breathe 1.8s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes quoridor-breathe { 50% { transform: scale(.82); } }

/* Wände */
.quoridor-wall.drop { animation: quoridor-drop .45s cubic-bezier(.3, 1.4, .6, 1); transform-box: fill-box; transform-origin: center; }
.quoridor-wall.drop .quoridor-wall-shadow { animation: quoridor-shadow .45s ease-out; }
@keyframes quoridor-drop { 0% { transform: translateY(-40px) scale(1.12); opacity: 0; } 60% { opacity: 1; } }
@keyframes quoridor-shadow { 0% { opacity: 0; } }
.quoridor-preview { pointer-events: none; transition: opacity .1s; }
.quoridor-preview.bad .quoridor-wall-body { fill: var(--danger) !important; }
.quoridor-preview.bad .quoridor-wall-grain { opacity: 0; }
.quoridor-footprint { animation: quoridor-fade 2.5s ease-out forwards; }
@keyframes quoridor-fade { to { opacity: 0; } }

/* Steuerung */
.quoridor-controls { display: grid; grid-template-columns: 1fr 1fr auto; gap: var(--space-2); }
.quoridor-controls .btn { min-height: var(--tap); padding-inline: var(--space-3); }
.quoridor-controls .btn[aria-pressed="true"] {
  background: var(--accent); color: var(--on-accent); border-color: var(--accent);
}
.quoridor-confirm { grid-column: 1 / -1; }
.quoridor-hint { text-align: center; margin: 0; min-height: 1.2em; }
.quoridor-hint.bad { color: var(--danger); font-weight: 700; }

/* Spieler */
.quoridor-players { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.quoridor-player {
  display: grid; grid-template-columns: auto 1fr; align-items: center; gap: var(--space-1) var(--space-2);
  padding: var(--space-2) var(--space-3); border-radius: var(--radius);
  background: var(--glass); box-shadow: var(--shadow);
  border: 2px solid transparent; min-width: 0;
}
.quoridor-player.turn { border-color: var(--pc); }
.quoridor-player.out { opacity: .5; }
.quoridor-player-dot {
  width: .95rem; height: .95rem; border-radius: 50%; background: var(--pc);
  box-shadow: inset 0 -2px 0 rgb(0 0 0 / .25);
}
.quoridor-player-name { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.quoridor-player-meta { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); font-size: .8rem; color: var(--muted); }
.quoridor-sticks { display: flex; gap: 2px; flex-wrap: wrap; }
.quoridor-stick {
  width: 5px; height: 14px; border-radius: 2px;
  background: linear-gradient(90deg, var(--qd-wood-hi), var(--qd-wood) 60%, var(--qd-wood-lo));
}
.quoridor-stick.used { background: var(--border); opacity: .6; }

.quoridor-footer { display: flex; gap: var(--space-2); justify-content: space-between; align-items: center; flex-wrap: wrap; }

@media (prefers-reduced-motion: reduce) {
  .quoridor *, .quoridor *::before { animation: none !important; transition: none !important; }
}
`;

// ------------------------------------------------------------------ Grafik-Bausteine

function defs(): SVGDefsElement {
  const d = s("defs");
  const stop = (offset: string, style: string) => s("stop", { offset, style });

  // Gras – drei leicht verschiedene Verläufe (Licht von links oben)
  const grass = [
    ["var(--qd-grass-sun)", "var(--qd-grass)", "var(--qd-grass-deep)"],
    ["var(--qd-grass)", "var(--qd-grass)", "var(--qd-grass-deep)"],
    ["var(--qd-grass-sun)", "var(--qd-grass-sun)", "var(--qd-grass)"],
  ];
  grass.forEach(([a, b, c], i) =>
    d.append(
      s(
        "linearGradient",
        { id: `qd-grass-${i}`, x1: 0, y1: 0, x2: 1, y2: 1 },
        stop("0", `stop-color:${a}`),
        stop("0.55", `stop-color:${b}`),
        stop("1", `stop-color:${c}`),
      ),
    ),
  );

  // Grashalme als Muster (durchgehend über alle Felder)
  const blades = s("pattern", { id: "qd-blades", width: 46, height: 46, patternUnits: "userSpaceOnUse" });
  const bladeData: [number, number, number, number][] = [
    [6, 40, 3, -12],
    [10, 42, -2, -14],
    [24, 20, 2, -10],
    [28, 22, -3, -11],
    [38, 36, 2, -13],
    [16, 12, -2, -9],
    [40, 8, 3, -10],
    [32, 44, -1, -8],
  ];
  bladeData.forEach(([x, y, dx, dy], i) =>
    blades.append(
      s("path", {
        d: `M${x} ${y} q${dx} ${dy / 2} ${dx * 1.6} ${dy}`,
        fill: "none",
        style: `stroke:${i % 3 === 0 ? "var(--qd-blade-hi)" : "var(--qd-blade)"}`,
        "stroke-width": 2.2,
        "stroke-linecap": "round",
        opacity: i % 3 === 0 ? 0.55 : 0.4,
      }),
    ),
  );
  d.append(blades);

  // Holz: Verlauf quer zur Faser (Fase oben hell, unten dunkel)
  for (const o of ["h", "v"] as const) {
    d.append(
      s(
        "linearGradient",
        { id: `qd-wood-${o}`, x1: 0, y1: 0, x2: o === "h" ? 0 : 1, y2: o === "h" ? 1 : 0 },
        stop("0", "stop-color:var(--qd-wood-hi)"),
        stop("0.22", "stop-color:var(--qd-wood-hi)"),
        stop("0.3", "stop-color:var(--qd-wood)"),
        stop("0.78", "stop-color:var(--qd-wood)"),
        stop("0.86", "stop-color:var(--qd-wood-lo)"),
        stop("1", "stop-color:var(--qd-wood-lo)"),
      ),
    );
    // Maserung: gewellte Linien entlang der Faser
    const grain = s("pattern", {
      id: `qd-grain-${o}`,
      width: 120,
      height: 18,
      patternUnits: "userSpaceOnUse",
      patternTransform: o === "v" ? "rotate(90)" : null,
    });
    grain.append(
      s("path", {
        d: "M0 4 C20 2 40 7 60 4 S100 1 120 4 M0 11 C25 13 45 8 70 11 S105 14 120 11 M30 15 q12 -3 24 0",
        fill: "none",
        style: "stroke:var(--qd-grain)",
        "stroke-width": 1.4,
        opacity: 0.55,
      }),
      s("ellipse", { cx: 88, cy: 8, rx: 5, ry: 2.2, fill: "none", style: "stroke:var(--qd-grain)", "stroke-width": 1.2, opacity: 0.5 }),
    );
    d.append(grain);
  }

  // Rahmen-Holz
  d.append(
    s(
      "linearGradient",
      { id: "qd-frame", x1: 0, y1: 0, x2: 1, y2: 1 },
      stop("0", "stop-color:var(--qd-wood-hi)"),
      stop("0.5", "stop-color:var(--qd-wood)"),
      stop("1", "stop-color:var(--qd-wood-lo)"),
    ),
  );

  // Licht von links oben + leichte Vignette
  d.append(
    s(
      "radialGradient",
      { id: "qd-light", cx: 0.22, cy: 0.12, r: 0.95 },
      stop("0", "stop-color:white;stop-opacity:.22"),
      stop("0.45", "stop-color:white;stop-opacity:.04"),
      stop("0.8", "stop-color:black;stop-opacity:0"),
      stop("1", "stop-color:black;stop-opacity:.22"),
    ),
  );

  // Schatten-Weichzeichner
  d.append(s("filter", { id: "qd-blur", x: "-20%", y: "-50%", width: "140%", height: "200%" }, s("feGaussianBlur", { stdDeviation: 5 })));
  d.append(s("filter", { id: "qd-blur-s", x: "-50%", y: "-50%", width: "200%", height: "200%" }, s("feGaussianBlur", { stdDeviation: 3 })));

  // Figuren-Material je Spielerfarbe (gedrechseltes, lackiertes Holz)
  PLAYER_COLORS.forEach((c, i) => {
    d.append(
      s(
        "radialGradient",
        { id: `qd-pawn-${i}`, cx: 0.35, cy: 0.28, r: 0.85 },
        stop("0", `stop-color:color-mix(in srgb, var(${c}) 55%, white)`),
        stop("0.45", `stop-color:var(${c})`),
        stop("1", `stop-color:color-mix(in srgb, var(${c}) 55%, black)`),
      ),
    );
  });
  return d;
}

/** Eine Holzwand in Bildschirm-Koordinaten. */
function wallShape(w: Wall, cls: string): SVGGElement {
  const horiz = w.o === "h";
  const mid = (sx: number) => cellX(sx) + C + G / 2; // Mitte der Rille
  const x = horiz ? cellX(w.x) + 3 : mid(w.x) - WALL_TH / 2;
  const y = horiz ? mid(w.y) - WALL_TH / 2 : cellX(w.y) + 3;
  const width = horiz ? WALL_LEN : WALL_TH;
  const height = horiz ? WALL_TH : WALL_LEN;
  const g = s("g", { class: `quoridor-wall ${cls}` });
  // 3D: Grundkörper (dunkle Seitenfläche) + darauf die hellere Oberseite
  const lip = 7;
  g.append(
    s("rect", {
      class: "quoridor-wall-shadow",
      x: x + 9,
      y: y + 13,
      width,
      height,
      rx: 9,
      fill: "black",
      opacity: 0.45,
      filter: "url(#qd-blur)",
    }),
    s("rect", { x, y: y + lip, width, height, rx: 8, style: "fill:var(--qd-wood-lo)" }),
    s("rect", { class: "quoridor-wall-body", x, y, width, height, rx: 8, fill: `url(#qd-wood-${w.o})` }),
    s("rect", { class: "quoridor-wall-grain", x, y, width, height, rx: 8, fill: `url(#qd-grain-${w.o})` }),
    // Fase: helle Kante oben/links, dunkle Kontur
    s("rect", {
      x: x + 1,
      y: y + 1,
      width: width - 2,
      height: height - 2,
      rx: 7,
      fill: "none",
      style: "stroke:var(--qd-wood-lo)",
      "stroke-width": 2,
    }),
    s("rect", {
      x: horiz ? x + 9 : x + 4,
      y: horiz ? y + 4 : y + 9,
      width: horiz ? width - 18 : 4,
      height: horiz ? 4 : height - 18,
      rx: 2,
      fill: "white",
      opacity: 0.45,
    }),
  );
  return g;
}

/** Geschnitzte Spielfigur, Mittelpunkt (0,0) = Feldmitte. */
function pawnShape(colorIdx: number): SVGGElement {
  const fill = `url(#qd-pawn-${colorIdx})`;
  const c = PLAYER_COLORS[colorIdx];
  const dark = `color-mix(in srgb, var(${c}) 45%, black)`;
  const body = s(
    "g",
    { class: "quoridor-pawn-body" },
    s("ellipse", { cx: 0, cy: 26, rx: 31, ry: 12, style: `fill:${dark}` }),
    s("ellipse", { cx: 0, cy: 22, rx: 31, ry: 12, fill }),
    s("path", { d: "M-24 22 C-24 8 -12 4 -10 -8 L10 -8 C12 4 24 8 24 22 Z", fill }),
    s("ellipse", { cx: 0, cy: -8, rx: 15, ry: 5.5, style: `fill:${dark}`, opacity: 0.85 }),
    s("ellipse", { cx: 0, cy: -10, rx: 14, ry: 5, fill }),
    s("circle", { cx: 0, cy: -26, r: 17, fill }),
    // Schnitz-Rillen und Glanz
    s("path", { d: "M-19 12 Q0 18 19 12", fill: "none", style: `stroke:${dark}`, "stroke-width": 1.5, opacity: 0.6 }),
    s("ellipse", { cx: -6, cy: -32, rx: 6, ry: 4, fill: "white", opacity: 0.55, transform: "rotate(-30 -6 -32)" }),
    s("path", { d: "M-15 16 C-15 8 -8 4 -6 -4", fill: "none", stroke: "white", "stroke-width": 2.5, "stroke-linecap": "round", opacity: 0.25 }),
  );
  // Etwas größer als das Grundmaß – die Figur soll das Feld ausfüllen
  return s(
    "g",
    { class: "quoridor-pawn" },
    s(
      "g",
      { transform: "translate(0 -4) scale(1.22)" },
      s("ellipse", { cx: 8, cy: 30, rx: 30, ry: 11, fill: "black", opacity: 0.35, filter: "url(#qd-blur-s)" }),
      body,
    ),
  );
}

/** Wiese: Erde/Rillen, Felder, Halme, Deko, Rahmen mit Zielmarkierungen (statisch). */
function meadow(): SVGGElement {
  const g = s("g", { "aria-hidden": "true" });
  // Holzrahmen
  g.append(
    s("rect", { x: 0, y: 0, width: SIZE, height: SIZE, rx: 34, fill: "url(#qd-frame)" }),
    s("rect", { x: 0, y: 0, width: SIZE, height: SIZE, rx: 34, fill: "url(#qd-grain-h)", opacity: 0.6 }),
    s("rect", {
      x: 3,
      y: 3,
      width: SIZE - 6,
      height: SIZE - 6,
      rx: 31,
      fill: "none",
      stroke: "white",
      "stroke-opacity": 0.25,
      "stroke-width": 3,
    }),
  );
  // Erde in den Rillen
  const inner = F - 12;
  g.append(
    s("rect", {
      x: inner,
      y: inner,
      width: SIZE - 2 * inner,
      height: SIZE - 2 * inner,
      rx: 18,
      style: "fill:var(--qd-soil)",
    }),
  );
  // Felder
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const v = Math.floor(hash(i) * 3);
      const fx = cellX(x);
      const fy = cellX(y);
      g.append(
        s("rect", { x: fx, y: fy, width: C, height: C, rx: 14, fill: `url(#qd-grass-${v})` }),
        s("rect", { x: fx, y: fy, width: C, height: C, rx: 14, fill: "url(#qd-blades)" }),
        s("rect", {
          x: fx + 1.5,
          y: fy + 1.5,
          width: C - 3,
          height: C - 3,
          rx: 13,
          fill: "none",
          stroke: "white",
          "stroke-opacity": 0.18,
          "stroke-width": 3,
        }),
      );
      // Deko: Klee oder Gänseblümchen in einer Ecke (dezent, damit das Raster klar bleibt)
      const r = hash(i + 1000);
      const dx = fx + (hash(i + 2000) < 0.5 ? 20 : C - 20);
      const dy = fy + (hash(i + 3000) < 0.5 ? 20 : C - 20);
      if (r < 0.16) {
        const leaf = (a: number) =>
          s("circle", {
            cx: dx + Math.cos(a) * 5,
            cy: dy + Math.sin(a) * 5,
            r: 5.5,
            style: "fill:color-mix(in srgb, var(--ground-edge) 80%, black)",
            opacity: 0.6,
          });
        g.append(leaf(-Math.PI / 2), leaf(Math.PI / 6), leaf((5 * Math.PI) / 6));
      } else if (r < 0.27) {
        const fl = s("g", { opacity: 0.85 });
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          fl.append(s("circle", { cx: dx + Math.cos(a) * 5, cy: dy + Math.sin(a) * 5, r: 3.6, fill: "white" }));
        }
        fl.append(s("circle", { cx: dx, cy: dy, r: 3, style: "fill:var(--fun-3)" }));
        g.append(fl);
      }
    }
  }
  return g;
}

// ------------------------------------------------------------------ UI

interface Hover {
  /** Bildschirm-Punkt im SVG */
  px: number;
  py: number;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("quoridor", CSS);
  const sfx = new Sfx();

  let st: GameUIState<View> | null = null;
  let receivedAt = 0;
  let rot = 0;
  let mode: "pawn" | "wall" = "pawn";
  let orient: Orientation = "h"; // Bildschirm-Ausrichtung der Vorschau
  let hover: Hover | null = null;
  let pending: Wall | null = null; // Touch: gewählte Wand (Bildschirm-Koordinaten), wartet auf „Setzen“
  let lastPointer = "mouse";
  let lastSeq = -1;
  let busySeq = -1; // nach dem Senden bis zum nächsten Stand keine Doppelklicks
  const pawnEls = new Map<string, SVGGElement>();
  const wallEls = new Map<string, SVGGElement>();

  // ---------- DOM
  const svg = s("svg", {
    class: "quoridor-board",
    viewBox: `0 0 ${SIZE} ${SIZE}`,
    role: "img",
    "aria-label": "Quoridor-Spielbrett",
  });
  const layerMarks = s("g");
  const layerTargets = s("g");
  const layerWalls = s("g");
  const layerPreview = s("g");
  const layerPawns = s("g");
  svg.append(
    defs(),
    meadow(),
    s("g", {}, ...goalStrips()),
    layerMarks,
    layerTargets,
    layerWalls,
    layerPawns,
    layerPreview,
    s("rect", { x: 0, y: 0, width: SIZE, height: SIZE, rx: 34, fill: "url(#qd-light)", "pointer-events": "none" }),
  );
  let goalLayer = svg.children[2] as SVGGElement;

  const statusDot = h("span", { class: "quoridor-turn-dot" });
  const statusText = h("div", { class: "quoridor-status-text" });
  const skipBtn = h(
    "button",
    { class: "btn btn-small", type: "button", hidden: true, onclick: () => api.sendMove({ type: "skip" }) },
    "Überspringen",
  );
  const status = h("div", { class: "card quoridor-status" }, statusDot, statusText, skipBtn);

  const pawnBtn = h("button", { class: "btn", type: "button", onclick: () => setMode("pawn") }, "🚶 Ziehen");
  const wallBtn = h("button", { class: "btn", type: "button", onclick: () => setMode("wall") }, "🪵 Wand");
  const rotBtn = h(
    "button",
    { class: "btn", type: "button", "aria-label": "Wand drehen (Taste R)", title: "Drehen (R / Rechtsklick)", onclick: () => rotate() },
    "⟳",
  );
  const confirmBtn = h(
    "button",
    { class: "btn btn-primary quoridor-confirm", type: "button", hidden: true, onclick: () => pending && placeWall(pending) },
    "✓ Wand hier setzen",
  );
  const controls = h("div", { class: "quoridor-controls" }, pawnBtn, wallBtn, rotBtn, confirmBtn);
  const hint = h("p", { class: "quoridor-hint small muted", "aria-live": "polite" });
  const playersBox = h("div", { class: "quoridor-players" });
  const soundBtn = h("button", { class: "btn btn-ghost btn-small", type: "button", onclick: () => (sfx.toggle(), renderSound()) });
  const resignBtn = h(
    "button",
    {
      class: "btn btn-ghost btn-small",
      type: "button",
      onclick: () => confirm("Wirklich aufgeben?") && api.sendMove({ type: "resign" }),
    },
    "🏳️ Aufgeben",
  );
  const footer = h("div", { class: "quoridor-footer" }, soundBtn, resignBtn);
  const wrap = h("div", { class: "quoridor-board-wrap" }, svg);
  root.append(h("div", { class: "quoridor" }, status, wrap, controls, hint, playersBox, footer));

  function renderSound() {
    soundBtn.textContent = sfx.enabled ? "🔊 Ton an" : "🔇 Ton aus";
  }
  renderSound();

  // ---------- Helfer
  const view = () => st!.view;
  const isPlayer = () => !!st && view().role === "player" && !view().out.includes(st.you);
  const myTurn = () => !!st && st.phase === "playing" && !view().winner && view().turn === st.you && isPlayer();
  const colorIdx = (id: string) => Math.max(0, view().order.indexOf(id)) % PLAYER_COLORS.length;
  const pc = (id: string) => `var(${PLAYER_COLORS[colorIdx(id)]})`;
  const nameOf = (id: string) => st?.players.find((p) => p.id === id)?.name ?? "?";
  const toScreenCell = (p: Pos) => rotCell(p, rot);
  const toLogicWall = (w: Wall) => rotWall(w, 4 - rot);

  function myTargets(): Target[] {
    if (!myTurn()) return [];
    const v = view();
    const me = v.pawns[st!.you];
    if (!me) return [];
    const others = Object.entries(v.pawns)
      .filter(([id]) => id !== st!.you)
      .map(([, p]) => p);
    return pawnTargets(wallSet(v.walls), me, others);
  }

  function wallProblem(logic: Wall): string | null {
    const v = view();
    if (!myTurn()) return "Du bist nicht dran";
    if ((v.wallsLeft[st!.you] ?? 0) <= 0) return "Du hast keine Wände mehr";
    const runners = Object.entries(v.pawns).map(([id, pos]) => ({ pos, side: v.sides[id] }));
    return wallError(v.walls, runners, logic);
  }

  function svgPoint(e: MouseEvent): Hover | null {
    const m = svg.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { px: p.x, py: p.y };
  }

  function cellAt(pt: Hover): Pos | null {
    const sx = Math.floor((pt.px - F + G / 2) / P);
    const sy = Math.floor((pt.py - F + G / 2) / P);
    if (sx < 0 || sy < 0 || sx >= N || sy >= N) return null;
    return { x: sx, y: sy };
  }

  function slotAt(pt: Hover): Wall {
    const clamp = (v: number) => Math.min(SLOTS - 1, Math.max(0, v));
    return {
      x: clamp(Math.round((pt.px - F - C - G / 2) / P)),
      y: clamp(Math.round((pt.py - F - C - G / 2) / P)),
      o: orient,
    };
  }

  function setMode(m: "pawn" | "wall") {
    if (m === "wall" && st && (view().wallsLeft[st.you] ?? 0) <= 0) {
      api.toast("Du hast keine Wände mehr");
      m = "pawn";
    }
    mode = m;
    pending = null;
    sfx.unlock();
    renderControls();
    renderOverlay();
  }

  function rotate() {
    orient = orient === "h" ? "v" : "h";
    if (pending) pending = { ...pending, o: orient };
    sfx.unlock();
    renderControls();
    renderOverlay();
  }

  function placeWall(screen: Wall) {
    const logic = toLogicWall(screen);
    const err = wallProblem(logic);
    if (err) {
      api.toast(err);
      sfx.nope();
      return;
    }
    busySeq = view().lastMove?.seq ?? 0;
    pending = null;
    api.sendMove({ type: "wall", ...logic });
    renderOverlay();
  }

  // ---------- Eingabe
  svg.addEventListener("pointerdown", (e) => {
    lastPointer = e.pointerType || "mouse";
    sfx.unlock();
  });
  svg.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    hover = svgPoint(e);
    renderOverlay();
  });
  svg.addEventListener("pointerleave", () => {
    hover = null;
    renderOverlay();
  });
  svg.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (mode === "wall") rotate();
    else setMode("wall");
  });
  svg.addEventListener("click", (e) => {
    if (!st) return;
    const pt = svgPoint(e);
    if (!pt) return;
    if (!myTurn()) {
      if (isPlayer() && st.phase === "playing") api.toast(`${nameOf(view().turn ?? "")} ist dran`);
      return;
    }
    if (busySeq === (view().lastMove?.seq ?? 0)) return;
    if (mode === "pawn") {
      const cell = cellAt(pt);
      if (!cell) return;
      const logic = rotCell(cell, 4 - rot);
      const t = myTargets().find((t) => t.x === logic.x && t.y === logic.y);
      if (t) {
        busySeq = view().lastMove?.seq ?? 0;
        api.sendMove({ type: "pawn", x: t.x, y: t.y });
      } else {
        const me = view().pawns[st.you];
        if (!(me && me.x === logic.x && me.y === logic.y)) {
          sfx.nope();
          api.toast("Dorthin kannst du nicht ziehen");
        }
      }
      return;
    }
    // Wand-Modus
    const slot = slotAt(pt);
    if (lastPointer === "mouse") {
      placeWall(slot);
    } else if (pending && pending.x === slot.x && pending.y === slot.y) {
      rotate(); // gleiche Stelle nochmal antippen → drehen
    } else {
      pending = slot;
      renderOverlay();
    }
  });

  const onKey = (e: KeyboardEvent) => {
    if (!st || st.phase !== "playing") return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "r" || e.key === "R") {
      if (mode !== "wall") setMode("wall");
      else rotate();
    } else if (e.key === "w" || e.key === "W") setMode(mode === "wall" ? "pawn" : "wall");
    else if (e.key === "Escape") {
      pending = null;
      setMode("pawn");
    }
  };
  document.addEventListener("keydown", onKey);

  const tick = window.setInterval(() => renderStatus(), 1000);

  // ---------- Zeichnen
  function goalStrips(): SVGElement[] {
    if (!st) return [];
    const v = view();
    const out: SVGElement[] = [];
    for (const id of v.order) {
      if (v.out.includes(id)) continue;
      const edge = (GOAL_EDGE[v.sides[id]] + rot) % 4;
      const len = SIZE - 2 * F - 20;
      const th = 12;
      const off = (F - 12 - th) / 2;
      const x = edge === 1 ? SIZE - off - th : edge === 3 ? off : F + 10;
      const y = edge === 0 ? off : edge === 2 ? SIZE - off - th : F + 10;
      const horiz = edge === 0 || edge === 2;
      out.push(
        s("rect", {
          x,
          y,
          width: horiz ? len : th,
          height: horiz ? th : len,
          rx: th / 2,
          style: `fill:${pc(id)}`,
          opacity: 0.9,
          stroke: "white",
          "stroke-opacity": 0.5,
          "stroke-width": 2,
        }),
      );
    }
    return out;
  }

  function renderBoard(animate: boolean) {
    const v = view();
    // Ziel-Streifen am Rahmen
    const strips = s("g", {}, ...goalStrips());
    goalLayer.replaceWith(strips);
    goalLayer = strips;

    // Wände (nur neue hinzufügen → Fall-Animation für die neueste)
    const keys = new Set<string>();
    for (const w of v.walls) {
      const sw = rotWall(w, rot);
      const key = `${wallKey(w)}@${rot}`;
      keys.add(key);
      if (wallEls.has(key)) continue;
      const isNew =
        animate && v.lastMove?.kind === "wall" && v.lastMove.wall.x === w.x && v.lastMove.wall.y === w.y && v.lastMove.wall.o === w.o;
      const el = wallShape(sw, isNew ? "drop" : "");
      wallEls.set(key, el);
      layerWalls.append(el);
    }
    for (const [k, el] of wallEls) {
      if (!keys.has(k)) {
        el.remove();
        wallEls.delete(k);
      }
    }

    // Figuren (bleiben bestehen → CSS-Übergang animiert den Zug)
    const present = new Set(Object.keys(v.pawns));
    for (const [id, el] of pawnEls) {
      if (!present.has(id)) {
        el.remove();
        pawnEls.delete(id);
      }
    }
    // Wer weiter unten steht, wird später gezeichnet (Überlappung wirkt räumlich)
    const ids = [...present].sort((a, b) => toScreenCell(v.pawns[a]).y - toScreenCell(v.pawns[b]).y);
    for (const id of ids) {
      let el = pawnEls.get(id);
      if (!el) {
        el = pawnShape(colorIdx(id));
        pawnEls.set(id, el);
      }
      const { cx, cy } = cellCenter(toScreenCell(v.pawns[id]));
      el.style.transform = `translate(${cx}px, ${cy}px)`;
      el.classList.toggle("winner", v.winner === id);
      layerPawns.append(el); // (Neu-)Einhängen = Reihenfolge
    }
    if (animate && v.lastMove?.kind === "pawn") {
      const el = pawnEls.get(v.lastMove.by);
      if (el) {
        const cls = v.lastMove.jump ? "bigHop" : "hop";
        el.classList.remove("hop", "bigHop");
        void el.getBoundingClientRect();
        el.classList.add(cls);
      }
    }

    // Spuren: Fußabdruck am Startfeld des letzten Zugs, Ring unter der aktiven Figur
    layerMarks.replaceChildren();
    if (v.lastMove?.kind === "pawn" && animate) {
      const { cx, cy } = cellCenter(toScreenCell(v.lastMove.from));
      const f = s("g", { class: "quoridor-footprint", style: `fill:${pc(v.lastMove.by)}`, opacity: 0.5 });
      f.append(
        s("ellipse", { cx: cx - 9, cy: cy + 6, rx: 7, ry: 11 }),
        s("ellipse", { cx: cx + 9, cy: cy - 6, rx: 7, ry: 11 }),
      );
      layerMarks.append(f);
    }
    if (v.turn && v.pawns[v.turn] && !v.winner) {
      const { cx, cy } = cellCenter(toScreenCell(v.pawns[v.turn]));
      layerMarks.append(
        s("ellipse", {
          class: "quoridor-ring",
          cx,
          cy: cy + 22,
          rx: 44,
          ry: 20,
          fill: "none",
          style: `stroke:${pc(v.turn)}`,
          "stroke-width": 5,
        }),
      );
    }
  }

  /** Zielfelder + Wand-Vorschau (ändert sich bei jeder Mausbewegung). */
  function renderOverlay() {
    layerTargets.replaceChildren();
    layerPreview.replaceChildren();
    if (!st) return;
    const locked = !myTurn();
    svg.classList.toggle("locked", locked);
    svg.classList.toggle("mode-wall", mode === "wall" && !locked);
    hint.classList.remove("bad");
    if (locked) {
      hint.textContent = "";
      confirmBtn.hidden = true;
      return;
    }
    const v = view();
    if (mode === "pawn") {
      const hc = hover ? cellAt(hover) : null;
      const hl = hc ? rotCell(hc, 4 - rot) : null;
      const col = pc(st.you);
      let hovered: Target | null = null;
      for (const t of myTargets()) {
        const sc = toScreenCell(t);
        const { cx, cy } = cellCenter(sc);
        const isHover = !!hl && hl.x === t.x && hl.y === t.y;
        if (isHover) hovered = t;
        layerTargets.append(
          s(
            "g",
            { class: "quoridor-target" },
            s("rect", {
              x: cellX(sc.x) + 4,
              y: cellX(sc.y) + 4,
              width: C - 8,
              height: C - 8,
              rx: 12,
              fill: "white",
              opacity: isHover ? 0.35 : 0.14,
              style: `stroke:${col}`,
              "stroke-width": isHover ? 6 : 4,
              "stroke-dasharray": t.kind === "step" ? null : "10 8",
            }),
            isHover
              ? null
              : s("circle", { class: "quoridor-target-dot", cx, cy, r: 17, style: `fill:${col}`, opacity: 0.75, stroke: "white", "stroke-width": 3 }),
          ),
        );
      }
      if (hovered) {
        const ghost = pawnShape(colorIdx(st.you));
        const { cx, cy } = cellCenter(toScreenCell(hovered));
        ghost.setAttribute("transform", `translate(${cx} ${cy})`);
        ghost.setAttribute("opacity", "0.5");
        ghost.classList.add("quoridor-preview");
        layerPreview.append(ghost);
      }
      hint.textContent = hovered
        ? hovered.kind === "jump"
          ? "Sprung über die Figur!"
          : hovered.kind === "diag"
            ? "Schräg-Sprung neben die Figur"
            : "Hierhin ziehen"
        : "Tippe ein leuchtendes Feld an – oder wähle „Wand“.";
      confirmBtn.hidden = true;
      return;
    }
    // Wand-Modus
    const slot = pending ?? (hover && lastPointer === "mouse" ? slotAt(hover) : null);
    confirmBtn.hidden = lastPointer === "mouse" || !pending;
    if (!slot) {
      hint.textContent =
        lastPointer === "mouse"
          ? "Fahre über eine Rille. Klick setzt, Rechtsklick oder R dreht."
          : "Tippe auf eine Rille. Nochmal tippen dreht die Wand.";
      return;
    }
    const err = wallProblem(toLogicWall(slot));
    const g = wallShape(slot, `quoridor-preview${err ? " bad" : ""}`);
    g.setAttribute("opacity", err ? "0.75" : "0.6");
    layerPreview.append(g);
    if (err) {
      hint.textContent = `✕ ${err}`;
      hint.classList.add("bad");
    } else {
      hint.textContent = `Noch ${v.wallsLeft[st.you]} ${v.wallsLeft[st.you] === 1 ? "Wand" : "Wände"} übrig.`;
    }
    confirmBtn.disabled = !!err;
  }

  function renderControls() {
    if (!st) return;
    const v = view();
    const left = v.wallsLeft[st.you] ?? 0;
    const can = myTurn();
    controls.hidden = !isPlayer() || st.phase !== "playing";
    pawnBtn.setAttribute("aria-pressed", String(mode === "pawn"));
    wallBtn.setAttribute("aria-pressed", String(mode === "wall"));
    wallBtn.textContent = `🪵 Wand (${left})`;
    wallBtn.disabled = left <= 0 || !can;
    pawnBtn.disabled = !can;
    rotBtn.disabled = !can || mode !== "wall";
    rotBtn.textContent = orient === "h" ? "⟷" : "↕";
    rotBtn.setAttribute("aria-label", `Wand drehen, jetzt ${orient === "h" ? "waagerecht" : "senkrecht"} (Taste R)`);
    resignBtn.hidden = !isPlayer() || st.phase !== "playing";
  }

  function renderStatus() {
    if (!st) return;
    const v = view();
    const me = st.you;
    status.classList.remove("is-me");
    skipBtn.hidden = true;
    if (v.winner || st.phase === "finished") {
      status.style.setProperty("--pc", v.winner ? pc(v.winner) : "var(--muted)");
      replace(
        statusText,
        v.winner === me ? "🏆 Du hast es geschafft!" : v.winner ? `🏁 ${nameOf(v.winner)} hat gewonnen` : "Partie vorbei",
      );
      return;
    }
    const turn = v.turn ?? "";
    status.style.setProperty("--pc", pc(turn));
    if (turn === me) {
      status.classList.add("is-me");
      replace(statusText, "Du bist dran!", h("small", null, "Figur ziehen oder eine Wand setzen."));
    } else {
      const elapsed = v.turnElapsedMs + (performance.now() - receivedAt);
      const canSkip = isPlayer() && elapsed >= v.skipAfterMs;
      skipBtn.hidden = !canSkip;
      replace(
        statusText,
        `${nameOf(turn)} ist dran …`,
        h("small", null, canSkip ? `${nameOf(turn)} reagiert nicht – du kannst überspringen.` : isPlayer() ? "Warte auf den Zug." : "Du schaust zu."),
      );
    }
  }

  function renderPlayers() {
    if (!st) return;
    const v = view();
    replace(
      playersBox,
      v.order.map((id) => {
        const out = v.out.includes(id);
        const left = v.wallsLeft[id] ?? 0;
        const dist = v.distance[id];
        return h(
          "div",
          { class: `quoridor-player${v.turn === id ? " turn" : ""}${out ? " out" : ""}`, style: `--pc:${pc(id)}` },
          h("span", { class: "quoridor-player-dot" }),
          h("span", { class: "quoridor-player-name" }, nameOf(id), id === st!.you ? " (du)" : ""),
          h(
            "span",
            { class: "quoridor-player-meta" },
            h(
              "span",
              { class: "quoridor-sticks", title: `${left} Wände übrig`, "aria-label": `${left} Wände übrig` },
              Array.from({ length: v.wallsTotal }, (_, i) => h("i", { class: `quoridor-stick${i < left ? "" : " used"}` })),
            ),
            h("span", null, out ? "aufgegeben" : dist === undefined ? "" : dist === 0 ? "im Ziel" : `noch ${dist}`),
          ),
        );
      }),
    );
  }

  // ---------- Schnittstelle zum Rahmen
  return {
    update(next) {
      const first = st === null;
      const prevTurn = st?.view.turn;
      st = next;
      receivedAt = performance.now();
      const v = next.view;
      const newRot = v.sides[next.you] ? SIDE_ROT[v.sides[next.you]] : 0;
      if (newRot !== rot) {
        rot = newRot;
        layerWalls.replaceChildren();
        wallEls.clear();
      }
      const seq = v.lastMove?.seq ?? 0;
      const fresh = !first && seq !== lastSeq;
      lastSeq = seq;
      if (fresh) busySeq = -1;
      if ((v.wallsLeft[next.you] ?? 0) <= 0 && mode === "wall") mode = "pawn";
      if (!myTurn()) pending = null;

      renderBoard(fresh);
      renderControls();
      renderStatus();
      renderPlayers();
      renderOverlay();

      // Ton
      if (fresh && v.lastMove) {
        const lm = v.lastMove;
        if (v.winner) sfx.win();
        else if (lm.kind === "wall") sfx.wall();
        else if (lm.kind === "pawn") (lm.jump ? sfx.jump() : sfx.step());
      }
      if (!first && prevTurn !== v.turn && v.turn === next.you && !v.winner) {
        window.setTimeout(() => sfx.turn(), 350);
      }
    },
    destroy() {
      document.removeEventListener("keydown", onKey);
      window.clearInterval(tick);
      sfx.close();
    },
  };
});
