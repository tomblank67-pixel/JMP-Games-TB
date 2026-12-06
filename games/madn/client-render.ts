/**
 * „Mensch ärgere dich nicht“ – Brett als SVG im 2.5D-Look (Browser).
 *
 * Aufbau (von hinten nach vorne):
 *   Wiese mit Bäumen und Blumen → Wassergraben mit Brücken → Insel (mit Kante) →
 *   Sandweg (Laufweg) und farbige Zielgassen → Brunnen in der Mitte →
 *   Burghöfe (Häuser) mit Türmchen und Fahne → Steinfelder → Mystery-Würfel → Figuren → Effekte
 *
 * Die Brett-Koordinaten (board.ts) werden so gedreht, dass DEIN Arm unten liegt, und in y
 * gestaucht (Faktor K) – das ergibt die leichte Draufsicht. Figuren stehen aufrecht darauf
 * und werden nach y sortiert, damit vordere Figuren hintere verdecken.
 *
 * Farben nur über CSS-Variablen (Tag-/Nachtmodus passt sich automatisch an).
 */
import { layout, spotPoint, type Layout, type Pt } from "./board";
import { fieldOf, trackLen, type Arms, type Hop, type Spot } from "./rules";

/** SVG-Einheiten pro Feldabstand */
export const S = 40;
/** Stauchung in y (Draufsicht) */
const K = 0.8;
const FIELD_R = 0.42 * S;
const NS = "http://www.w3.org/2000/svg";

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const col = (c: number) => (c ? `var(--fun-${c})` : "var(--muted)");
const mix = (c: number, pct: number, other: string) => `color-mix(in srgb, ${col(c)} ${pct}%, ${other})`;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...kids: SVGElement[]) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

/** Kleiner deterministischer Zufall (für Deko – auf allen Handys gleich) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Animation über `ms` Millisekunden; `fn(t)` mit t = 0 … 1 */
export function tween(ms: number, fn: (t: number) => void): Promise<void> {
  if (reducedMotion() || ms <= 0) {
    fn(1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      fn(t);
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, reducedMotion() ? Math.min(ms, 150) : ms));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export interface SeatLook {
  arm: number;
  color: number;
}

interface PieceEl {
  g: SVGGElement;
  hopper: SVGGElement;
  shadow: SVGEllipseElement;
  shield: SVGGElement;
  x: number;
  y: number;
}

export class BoardView {
  readonly svg: SVGSVGElement;
  private readonly lay: Layout;
  private readonly rot: number;
  private readonly hints: SVGGElement;
  private readonly blocksLayer: SVGGElement;
  private readonly piecesLayer: SVGGElement;
  private readonly fxLayer: SVGGElement;
  private readonly castles = new Map<number, SVGGElement>();
  private readonly pieces = new Map<string, PieceEl>();
  private readonly blocks = new Map<number, SVGGElement>();

  constructor(
    readonly arms: Arms,
    viewArm: number,
    private readonly looks: SeatLook[],
  ) {
    this.lay = layout(arms);
    this.rot = (-viewArm * 2 * Math.PI) / arms;
    const R = this.lay.radius + 0.5; // Insel
    const RM = R + 0.42; // Wassergraben außen
    const hw = (RM + 0.12) * S;
    const top = -(RM + 0.2) * S * K - 22;
    const bottom = (RM + 0.2) * S * K + 14;
    this.svg = el("svg", {
      class: "madn-svg",
      viewBox: `${-hw} ${top} ${2 * hw} ${bottom - top}`,
      role: "img",
      "aria-label": "Spielbrett",
    });
    this.svg.append(this.defs());
    this.scenery(R, RM, hw, top, bottom);
    this.hints = el("g", { class: "madn-hints" });
    this.blocksLayer = el("g");
    this.piecesLayer = el("g");
    this.fxLayer = el("g", { class: "madn-fxl" });
    this.svg.append(this.hints, this.blocksLayer, this.piecesLayer, this.fxLayer);
    looks.forEach((look, si) => {
      for (let pi = 0; pi < 4; pi++) {
        const p = this.makePawn(look.color);
        this.pieces.set(`${si}.${pi}`, p);
        this.piecesLayer.append(p.g);
      }
    });
  }

  // ---------------------------------------------------------------- Koordinaten

  /** Brett-Koordinate → SVG (gedreht + gestaucht) */
  private proj(p: Pt): Pt {
    const c = Math.cos(this.rot);
    const s = Math.sin(this.rot);
    return { x: (p.x * c - p.y * s) * S, y: (p.x * s + p.y * c) * S * K };
  }

  pt(spot: Spot): Pt {
    return this.proj(spotPoint(this.lay, spot));
  }

  /** SVG-Koordinate eines Bildschirm-Punktes */
  toSvg(clientX: number, clientY: number): Pt | null {
    const m = this.svg.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  // ---------------------------------------------------------------- statische Szene

  private defs(): SVGDefsElement {
    const defs = el("defs");
    for (let c = 1; c <= 6; c++) {
      defs.append(
        el(
          "radialGradient",
          { id: `madn-pg${c}`, cx: "0.36", cy: "0.3", r: "0.85" },
          el("stop", { offset: "0", style: `stop-color:${mix(c, 40, "white")}` }),
          el("stop", { offset: "0.45", style: `stop-color:${col(c)}` }),
          el("stop", { offset: "1", style: `stop-color:${mix(c, 55, "black")}` }),
        ),
      );
    }
    defs.append(
      el(
        "radialGradient",
        { id: "madn-island", cx: "0.5", cy: "0.42", r: "0.6" },
        el("stop", { offset: "0", style: "stop-color:var(--hill-1)" }),
        el("stop", { offset: "1", style: "stop-color:var(--ground)" }),
      ),
      el(
        "linearGradient",
        { id: "madn-cube", x1: "0", y1: "0", x2: "0", y2: "1" },
        el("stop", { offset: "0", style: "stop-color:var(--fun-3)" }),
        el("stop", { offset: "1", style: "stop-color:var(--fun-2)" }),
      ),
      el(
        "radialGradient",
        { id: "madn-water", cx: "0.5", cy: "0.5", r: "0.5" },
        el("stop", { offset: "0.8", style: "stop-color:color-mix(in srgb, var(--fun-5) 55%, var(--sky))" }),
        el("stop", { offset: "1", style: "stop-color:color-mix(in srgb, var(--fun-5) 85%, var(--ground-edge))" }),
      ),
    );
    return defs;
  }

  private scenery(R: number, RM: number, hw: number, top: number, bottom: number): void {
    const g = el("g", { class: "madn-scene" });
    const rand = rng(this.arms * 7919 + 17);
    const active = new Map(this.looks.map((l) => [l.arm, l.color]));

    // Wiese
    g.append(el("rect", { x: -hw, y: top, width: 2 * hw, height: bottom - top, fill: "var(--hill-2)" }));
    for (let i = 0; i < 70; i++) {
      const x = (rand() * 2 - 1) * hw;
      const y = top + rand() * (bottom - top);
      g.append(el("path", { d: `M${x} ${y}q2 -7 4 0m-1 0q3 -5 6 -1`, class: "madn-tuft" }));
    }

    // Wassergraben (mit Uferkante) und Wellen
    g.append(el("ellipse", { cx: 0, cy: 6, rx: RM * S, ry: RM * S * K, fill: "var(--ground-edge)" }));
    g.append(el("ellipse", { cx: 0, cy: 0, rx: RM * S, ry: RM * S * K, fill: "url(#madn-water)" }));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rand() * 0.2;
      const r = (R + 0.27) * S;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * K + 6;
      g.append(el("path", { d: `M${x - 7} ${y}q3.5 -3 7 0t7 0`, class: "madn-wave", style: `animation-delay:${(-rand() * 3).toFixed(2)}s` }));
    }

    // Brücken vorne und hinten
    for (const dir of [1, -1]) {
      const y0 = dir * (R - 0.1) * S * K;
      const y1 = dir * (RM + 0.05) * S * K;
      const b = el("g", { class: "madn-bridge" });
      const ya = Math.min(y0, y1);
      const h = Math.abs(y1 - y0);
      b.append(el("rect", { x: -16, y: ya, width: 32, height: h, rx: 3, fill: "color-mix(in srgb, var(--fun-2) 45%, var(--ground-edge))" }));
      for (let yy = ya + 3; yy < ya + h - 2; yy += 6) b.append(el("line", { x1: -16, x2: 16, y1: yy, y2: yy, class: "madn-plank" }));
      b.append(el("line", { x1: -17, x2: -17, y1: ya, y2: ya + h, class: "madn-rail" }), el("line", { x1: 17, x2: 17, y1: ya, y2: ya + h, class: "madn-rail" }));
      g.append(b);
    }

    // Insel mit Erdkante
    g.append(el("ellipse", { cx: 0, cy: 12, rx: R * S, ry: R * S * K, fill: "color-mix(in srgb, var(--ground-edge) 75%, var(--fun-2))" }));
    g.append(el("ellipse", { cx: 0, cy: 6, rx: R * S, ry: R * S * K, fill: "var(--ground-edge)" }));
    g.append(el("ellipse", { cx: 0, cy: 0, rx: R * S, ry: R * S * K, fill: "url(#madn-island)" }));

    // Sandweg (Laufweg) mit Schattenkante
    const L = trackLen(this.arms);
    const trackPts = this.lay.track.map((p) => this.proj(p));
    const d = trackPts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("") + "Z";
    g.append(el("path", { d, class: "madn-road-edge", transform: "translate(0 4)" }));
    g.append(el("path", { d, class: "madn-road" }));

    // Zielgassen in Spielerfarbe
    for (let arm = 0; arm < this.arms; arm++) {
      const c = active.get(arm) ?? 0;
      const entry = this.pt(`t${fieldOf(arm, L - 1, this.arms)}`);
      const inner = this.proj(this.lay.goal[arm][3]);
      g.append(
        el("line", {
          x1: entry.x, y1: entry.y, x2: inner.x, y2: inner.y,
          class: "madn-lane",
          style: `stroke:${c ? mix(c, 35, "var(--bg)") : "color-mix(in srgb, var(--muted) 25%, var(--bg))"}`,
        }),
      );
    }

    // Blumen und Büsche auf der Insel (nur auf freien Stellen)
    const occupied = [...this.lay.track, ...this.lay.goal.flat(), ...this.lay.house.flat()];
    const deco: { p: Pt; kind: number }[] = [];
    for (let tries = 0; tries < 500 && deco.length < 46; tries++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * (R - 0.35);
      const p = { x: Math.cos(a) * r, y: Math.sin(a) * r };
      if (Math.hypot(p.x, p.y) < 0.9) continue;
      if (occupied.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 0.62)) continue;
      if (this.lay.houseCenter.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 1.45)) continue;
      if (deco.some((o) => Math.hypot(o.p.x - p.x, o.p.y - p.y) < 0.4)) continue;
      deco.push({ p: this.proj(p), kind: Math.floor(rand() * 10) });
    }
    deco.sort((a, b) => a.p.y - b.p.y);
    for (const { p, kind } of deco) {
      g.append(kind < 7 ? flower(p.x, p.y, 1 + (kind % 6), rand) : bush(p.x, p.y, 0.7 + rand() * 0.3));
    }

    // Brunnen in der Mitte
    g.append(
      el("ellipse", { cx: 0, cy: 5, rx: 22, ry: 22 * K, fill: "var(--border)" }),
      el("ellipse", { cx: 0, cy: 0, rx: 22, ry: 22 * K, fill: "var(--surface)", stroke: "var(--border)", "stroke-width": 2 }),
      el("ellipse", { cx: 0, cy: 0, rx: 16, ry: 16 * K, fill: "url(#madn-water)" }),
      el("ellipse", { cx: 0, cy: 0, rx: 9, ry: 9 * K, class: "madn-ripple" }),
      el("ellipse", { cx: 0, cy: 0, rx: 9, ry: 9 * K, class: "madn-ripple", style: "animation-delay:-1.2s" }),
      el("path", { d: "M0 0v-16", class: "madn-jet" }),
      el("circle", { cx: 0, cy: -17, r: 3.2, fill: "color-mix(in srgb, var(--fun-5) 50%, var(--surface))" }),
    );

    // Burghöfe (Häuser) – unbenutzte grau
    const houseOrder = this.lay.houseCenter.map((c, arm) => ({ arm, y: this.proj(c).y })).sort((a, b) => a.y - b.y);
    for (const { arm } of houseOrder) {
      const castle = this.castle(arm, active.get(arm) ?? 0);
      this.castles.set(arm, castle);
      g.append(castle);
    }

    // Felder (Steine), Startfelder in Spielerfarbe, Zielfelder getönt
    const fields: { p: Pt; svg: SVGElement }[] = [];
    this.lay.track.forEach((p, f) => {
      const startArm = f % 10 === 0 ? f / 10 : -1;
      const c = startArm >= 0 ? (active.get(startArm) ?? 0) : -1;
      fields.push({ p: this.proj(p), svg: stone(this.proj(p), c) });
    });
    this.lay.goal.forEach((slots, arm) =>
      slots.forEach((p) => fields.push({ p: this.proj(p), svg: goalStone(this.proj(p), active.get(arm) ?? 0) })),
    );
    fields.sort((a, b) => a.p.y - b.p.y).forEach((f) => g.append(f.svg));

    // Bäume auf der Wiese (außerhalb des Grabens)
    const trees: Pt[] = [];
    for (let tries = 0; tries < 600 && trees.length < 18; tries++) {
      const x = (rand() * 2 - 1) * (hw - 12);
      const y = top + 30 + rand() * (bottom - top - 34);
      const nx = x / ((RM + 0.12) * S);
      const ny = y / ((RM + 0.12) * S * K);
      if (nx * nx + ny * ny < 1.08) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.y - y) < 26)) continue;
      trees.push({ x, y });
    }
    trees.sort((a, b) => a.y - b.y).forEach((t) => g.append(rand() < 0.35 ? pine(t.x, t.y, 0.75 + rand() * 0.3) : tree(t.x, t.y, 0.7 + rand() * 0.35)));

    this.svg.append(g);
  }

  private castle(arm: number, c: number): SVGGElement {
    const center = this.proj(this.lay.houseCenter[arm]);
    const R = 1.13 * S;
    const ry = R * K;
    const H = 10;
    const wallTop = c ? mix(c, 30, "var(--surface)") : "color-mix(in srgb, var(--muted) 30%, var(--surface))";
    const wallDark = c ? mix(c, 50, "var(--ground-edge)") : "color-mix(in srgb, var(--muted) 60%, var(--ground-edge))";
    const yard = c ? mix(c, 22, "var(--hill-1)") : "color-mix(in srgb, var(--muted) 25%, var(--hill-1))";
    const g = el("g", { class: `madn-castle${c ? "" : " off"}`, transform: `translate(${center.x.toFixed(1)} ${center.y.toFixed(1)})` });
    g.append(
      el("ellipse", { cx: 0, cy: H + 3, rx: R + 3, ry: ry + 2, fill: "rgb(0 0 0 / 0.16)" }),
      el("path", { d: `M${-R} 0v${H}a${R} ${ry} 0 0 0 ${2 * R} 0v${-H}z`, fill: wallDark }),
      el("ellipse", { cx: 0, cy: 0, rx: R, ry, fill: wallTop, stroke: wallDark, "stroke-width": 1.5 }),
      el("ellipse", { cx: 0, cy: 1, rx: R - 6, ry: (R - 6) * K, fill: yard, stroke: wallDark, "stroke-width": 1 }),
      el("ellipse", { cx: 0, cy: 0, rx: R + 4, ry: ry + 4, class: "madn-castle-glow", style: `stroke:${col(c)}` }),
    );
    // Zinnen rundherum
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = Math.cos(a) * (R - 2);
      const y = Math.sin(a) * (ry - 2);
      g.append(el("rect", { x: x - 2.5, y: y - 4.5, width: 5, height: 5, rx: 1, fill: wallTop, stroke: wallDark, "stroke-width": 1 }));
    }
    // Hausplätze (Mulden)
    for (const p of this.lay.house[arm]) {
      const q = this.proj(p);
      g.append(
        el("ellipse", {
          cx: (q.x - center.x).toFixed(1), cy: (q.y - center.y + 1).toFixed(1), rx: 0.33 * S, ry: 0.33 * S * K,
          fill: c ? mix(c, 30, "var(--ground-edge)") : "color-mix(in srgb, var(--muted) 30%, var(--ground-edge))",
          stroke: wallDark, "stroke-width": 1,
        }),
      );
    }
    // Türmchen links und rechts, rechts mit Fahne
    for (const side of [-1, 1]) {
      const x = side * R;
      const tw = 7;
      const th = 18;
      const t = el("g");
      t.append(
        el("path", { d: `M${x - tw} ${-th + 4}v${th + H - 4}a${tw} 3 0 0 0 ${2 * tw} 0v${-(th + H - 4)}z`, fill: wallDark }),
        el("rect", { x: x - tw, y: -th + 2, width: tw, height: th + H - 2, fill: wallTop, opacity: 0.55 }),
        el("path", { d: `M${x - tw - 2} ${-th + 4}L${x} ${-th - 14}L${x + tw + 2} ${-th + 4}z`, fill: col(c), stroke: wallDark, "stroke-width": 1 }),
      );
      if (side === 1 && c) {
        t.append(
          el("line", { x1: x, y1: -th - 14, x2: x, y2: -th - 28, stroke: wallDark, "stroke-width": 1.5 }),
          el("path", { d: `M${x} ${-th - 28}l12 3.5l-12 3.5z`, fill: col(c), class: "madn-flag" }),
        );
      }
      g.append(t);
    }
    return g;
  }

  // ---------------------------------------------------------------- Figuren

  private makePawn(c: number): PieceEl {
    const dark = mix(c, 50, "black");
    const fill = `url(#madn-pg${c})`;
    const body = el(
      "g",
      { class: "madn-bob", stroke: dark, "stroke-width": 1 },
      el("ellipse", { cx: 0, cy: -2, rx: 12, ry: 5, fill: mix(c, 60, "black") }),
      el("rect", { x: -12, y: -6, width: 24, height: 4, fill: mix(c, 70, "black"), stroke: "none" }),
      el("ellipse", { cx: 0, cy: -6, rx: 12, ry: 5, fill }),
      el("path", { d: "M-8.5 -7C-6 -12 -4.2 -16 -4.2 -21.5L4.2 -21.5C4.2 -16 6 -12 8.5 -7Z", fill }),
      el("ellipse", { cx: 0, cy: -21.5, rx: 6.5, ry: 2.4, fill }),
      el("circle", { cx: 0, cy: -29, r: 7.6, fill }),
      el("ellipse", { cx: -2.6, cy: -31.6, rx: 2.6, ry: 1.7, fill: "rgb(255 255 255 / 0.75)", stroke: "none" }),
    );
    const shield = el(
      "g",
      { class: "madn-shield" },
      el("ellipse", { cx: 0, cy: -17, rx: 17, ry: 23, class: "madn-bubble" }),
      el("text", { x: 11, y: -34, class: "madn-emoji", "font-size": 12 }),
    );
    shield.lastElementChild!.textContent = "🛡️";
    shield.style.display = "none";
    const hopper = el("g", {}, body, shield);
    const shadow = el("ellipse", { cx: 0, cy: 0, rx: 13, ry: 5.5, fill: "rgb(0 0 0 / 0.28)" });
    const g = el("g", { class: "madn-piece" }, shadow, hopper);
    return { g, hopper, shadow, shield, x: 0, y: 0 };
  }

  private setPos(p: PieceEl, x: number, y: number, lift = 0, extra = ""): void {
    p.x = x;
    p.y = y;
    p.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    p.hopper.setAttribute("transform", lift || extra ? `translate(0 ${(-lift).toFixed(1)})${extra}` : "");
    const s = Math.max(0.45, 1 - lift / 120);
    p.shadow.setAttribute("rx", (13 * s).toFixed(1));
    p.shadow.setAttribute("ry", (5.5 * s).toFixed(1));
  }

  /** Figur sofort an einen Ort setzen */
  place(key: string, spot: Spot): void {
    const p = this.pieces.get(key);
    if (!p) return;
    const q = this.pt(spot);
    this.setPos(p, q.x, q.y);
    p.g.style.opacity = "";
  }

  /** Figuren von hinten nach vorne sortieren (vordere verdecken hintere) */
  sortPieces(): void {
    [...this.pieces.values()].sort((a, b) => a.y - b.y).forEach((p) => this.piecesLayer.append(p.g));
  }

  setShield(key: string, on: boolean): void {
    const p = this.pieces.get(key);
    if (p) p.shield.style.display = on ? "" : "none";
  }

  setCanMove(keys: Set<string>): void {
    for (const [k, p] of this.pieces) p.g.classList.toggle("madn-can", keys.has(k));
  }

  piecePos(key: string): Pt | null {
    const p = this.pieces.get(key);
    return p ? { x: p.x, y: p.y } : null;
  }

  setActiveArm(arm: number | null): void {
    for (const [a, g] of this.castles) g.classList.toggle("active", a === arm);
  }

  /** Mögliche Ziele andeuten: leuchtender Ring unter der Figur + gestrichelter Zielkreis */
  setHints(list: { from: Spot; to: Spot; color: number; capture: boolean }[]): void {
    this.hints.replaceChildren();
    for (const h of list) {
      const a = this.pt(h.from);
      const b = this.pt(h.to);
      this.hints.append(
        el("ellipse", { cx: a.x, cy: a.y, rx: FIELD_R + 4, ry: (FIELD_R + 4) * K, class: "madn-glow" }),
        el("ellipse", {
          cx: b.x, cy: b.y, rx: FIELD_R - 1, ry: (FIELD_R - 1) * K,
          class: `madn-target${h.capture ? " cap" : ""}`, style: `stroke:${col(h.color)}`,
        }),
      );
    }
  }

  // ---------------------------------------------------------------- Mystery-Würfel

  private makeBlock(field: number): SVGGElement {
    const q = this.pt(`t${field}`);
    const cube = el(
      "g",
      { class: "madn-float" },
      el("circle", { cx: 0, cy: -26, r: 17, class: "madn-halo" }),
      el("rect", { x: -11, y: -38, width: 22, height: 22, rx: 4, fill: "url(#madn-cube)", stroke: "var(--fun-2)", "stroke-width": 1.5 }),
      el("path", { d: "M-9 -36h18l-3 4h-12z", fill: "rgb(255 255 255 / 0.45)" }),
      el("text", { x: 0, y: -21.5, class: "madn-q" }),
    );
    cube.lastElementChild!.textContent = "?";
    return el(
      "g",
      { class: "madn-block", transform: `translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})` },
      el("ellipse", { cx: 0, cy: 0, rx: 10, ry: 4, fill: "rgb(0 0 0 / 0.22)" }),
      cube,
    );
  }

  setBlocks(fields: number[]): void {
    for (const [f, g] of this.blocks) {
      if (!fields.includes(f)) {
        g.remove();
        this.blocks.delete(f);
      }
    }
    for (const f of fields) {
      if (this.blocks.has(f)) continue;
      const g = this.makeBlock(f);
      this.blocks.set(f, g);
      this.blocksLayer.append(g);
    }
  }

  async spawnBlock(field: number): Promise<void> {
    if (this.blocks.has(field)) return;
    const g = this.makeBlock(field);
    g.classList.add("madn-drop");
    this.blocks.set(field, g);
    this.blocksLayer.append(g);
    this.sparkle(this.pt(`t${field}`), "✨", 0);
    await wait(450);
    g.classList.remove("madn-drop");
  }

  /** Mystery-Würfel platzt auf */
  async popBlock(spot: Spot): Promise<void> {
    const field = Number(spot.slice(1));
    const g = this.blocks.get(field);
    const q = this.pt(spot);
    if (g) {
      this.blocks.delete(field);
      g.classList.add("madn-burst");
      setTimeout(() => g.remove(), 600);
    }
    ["✨", "⭐", "💫", "✨"].forEach((e, i) => this.sparkle(q, e, i));
    await wait(200);
  }

  // ---------------------------------------------------------------- Effekte

  /** Emoji, das aufsteigt und verblasst */
  sparkle(at: Pt, emoji: string, i = 0, size = 16): void {
    const angle = (i / 4) * Math.PI * 2 + 0.4;
    const t = el("text", {
      x: at.x, y: at.y - 24, class: "madn-spark", "font-size": size,
      style: `--dx:${(Math.cos(angle) * 26).toFixed(0)}px;--dy:${(-18 - Math.abs(Math.sin(angle)) * 22).toFixed(0)}px`,
    });
    t.textContent = emoji;
    this.fxLayer.append(t);
    setTimeout(() => t.remove(), 1100);
  }

  /** Schriftzug über dem Brett, z. B. „+5 🚀“ */
  label(at: Pt, text: string): void {
    const t = el("text", { x: at.x, y: at.y - 46, class: "madn-label" });
    t.textContent = text;
    this.fxLayer.append(t);
    setTimeout(() => t.remove(), 1300);
  }

  private ring(at: Pt, cls: string, ms: number): void {
    const r = el("ellipse", { cx: at.x, cy: at.y, rx: FIELD_R + 6, ry: (FIELD_R + 6) * K, class: cls });
    this.fxLayer.append(r);
    setTimeout(() => r.remove(), ms);
  }

  /** Figur hüpft Feld für Feld (style: hop / turbo / slide) */
  async walk(key: string, path: Spot[], style: "hop" | "turbo" | "slide", onStep?: (i: number) => void, stepMs = 230): Promise<void> {
    const p = this.pieces.get(key);
    if (!p || path.length < 2) return;
    this.piecesLayer.append(p.g);
    const H = style === "slide" ? 0 : style === "turbo" ? 16 : 22;
    for (let i = 1; i < path.length; i++) {
      const a = this.pt(path[i - 1]);
      const b = this.pt(path[i]);
      const tilt = style === "slide" ? ` rotate(${(i % 2 ? 14 : -14).toFixed(0)})` : "";
      await tween(stepMs, (t) => {
        const e = style === "slide" ? t : ease(t);
        this.setPos(p, a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e, Math.sin(Math.PI * t) * H, tilt);
      });
      onStep?.(i);
      if (style === "turbo" && i < path.length - 1) this.sparkle(b, "💨", i, 12);
    }
    const end = this.pt(path[path.length - 1]);
    // kleines Landen (Stauchen)
    await tween(110, (t) => {
      const s = 1 - Math.sin(Math.PI * t) * 0.12;
      this.setPos(p, end.x, end.y, 0, ` scale(${(2 - s).toFixed(3)} ${s.toFixed(3)})`);
    });
    this.setPos(p, end.x, end.y);
  }

  /** Rausgeworfen: Figur fliegt im hohen Bogen und dreht sich zurück in den Burghof */
  async fling(key: string, from: Spot, to: Spot, ms: number): Promise<void> {
    const p = this.pieces.get(key);
    if (!p) return;
    const a = this.pt(from);
    const b = this.pt(to);
    this.piecesLayer.append(p.g);
    this.sparkle(a, "💥", 0, 22);
    this.sparkle(a, "⭐", 1);
    this.sparkle(a, "⭐", 3);
    this.label(a, ["Autsch!", "Tschüss!", "Ätsch!", "Raus!"][Math.floor(Math.random() * 4)]);
    const spin = (Math.random() < 0.5 ? -1 : 1) * 720;
    await tween(ms, (t) => {
      const e = ease(t);
      this.setPos(p, a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e, Math.sin(Math.PI * t) * 130, ` rotate(${(spin * t).toFixed(0)} 0 -16)`);
    });
    this.setPos(p, b.x, b.y);
    this.sparkle(b, "💫", 2, 14);
  }

  /** Teleport: im Portal verschwinden, woanders wieder auftauchen */
  async teleport(hops: Hop[], ms: number): Promise<void> {
    const half = ms / 2;
    const items = hops.map((h) => ({ h, p: this.pieces.get(`${h.seat}.${h.piece}`), a: this.pt(h.from), b: this.pt(h.to) }));
    for (const it of items) this.ring(it.a, "madn-portal", ms);
    await tween(half, (t) => {
      for (const it of items) if (it.p) this.setPos(it.p, it.a.x, it.a.y, t * 10, ` rotate(${(t * 360).toFixed(0)} 0 -16) scale(${(1 - t).toFixed(3)})`);
    });
    for (const it of items) this.ring(it.b, "madn-portal", half + 200);
    await tween(half, (t) => {
      for (const it of items) if (it.p) this.setPos(it.p, it.b.x, it.b.y, (1 - t) * 10, ` rotate(${((1 - t) * -360).toFixed(0)} 0 -16) scale(${t.toFixed(3)})`);
    });
    for (const it of items) if (it.p) this.setPos(it.p, it.b.x, it.b.y);
    this.sortPieces();
  }

  /** Wirbelsturm: alle rücken gleichzeitig schwankend ein Feld */
  async storm(hops: Hop[], ms: number): Promise<void> {
    const items = hops.map((h) => ({ p: this.pieces.get(`${h.seat}.${h.piece}`), a: this.pt(h.from), b: this.pt(h.to) }));
    this.svg.classList.add("madn-shake");
    await tween(ms, (t) => {
      const e = ease(t);
      for (const it of items) {
        if (!it.p) continue;
        this.setPos(it.p, it.a.x + (it.b.x - it.a.x) * e, it.a.y + (it.b.y - it.a.y) * e, Math.sin(Math.PI * t) * 14, ` rotate(${(Math.sin(t * Math.PI * 4) * 25).toFixed(0)} 0 -16)`);
      }
    });
    this.svg.classList.remove("madn-shake");
    for (const it of items) if (it.p) this.setPos(it.p, it.b.x, it.b.y);
    this.sortPieces();
  }

  /** Schutzschild erscheint */
  async shieldUp(key: string): Promise<void> {
    const p = this.pieces.get(key);
    if (!p) return;
    this.setShield(key, true);
    this.ring({ x: p.x, y: p.y }, "madn-shieldring", 700);
    await wait(500);
  }

  /** Figur kurz hüpfen lassen (z. B. Sieg) */
  async cheer(keys: string[]): Promise<void> {
    const items = keys.map((k) => this.pieces.get(k)).filter((p): p is PieceEl => !!p);
    await tween(900, (t) => {
      for (const p of items) this.setPos(p, p.x, p.y, Math.abs(Math.sin(t * Math.PI * 3)) * 18);
    });
  }

  /** Nächste mögliche Figur zu einem Tipp (großzügiger Radius, weil die Figuren klein sind) */
  nearest(clientX: number, clientY: number, cands: { key: string; to: Spot }[]): string | null {
    const q = this.toSvg(clientX, clientY);
    if (!q) return null;
    let best: string | null = null;
    let bestD = 1.25 * S;
    for (const c of cands) {
      const p = this.pieces.get(c.key);
      if (!p) continue;
      const dPiece = Math.hypot(q.x - p.x, q.y - (p.y - 16));
      const t = this.pt(c.to);
      const dTarget = Math.hypot(q.x - t.x, q.y - t.y) + 4;
      const d = Math.min(dPiece, dTarget);
      if (d < bestD) {
        bestD = d;
        best = c.key;
      }
    }
    return best;
  }
}

// ------------------------------------------------------------------ Deko-Bausteine

function stone(p: Pt, c: number): SVGGElement {
  const g = el("g");
  g.append(
    el("ellipse", { cx: p.x, cy: p.y + 5, rx: FIELD_R, ry: FIELD_R * K, fill: "color-mix(in srgb, var(--border) 55%, var(--ground-edge))" }),
    el("ellipse", {
      cx: p.x, cy: p.y, rx: FIELD_R, ry: FIELD_R * K,
      fill: c > 0 ? col(c) : c === 0 ? "color-mix(in srgb, var(--muted) 35%, var(--surface))" : "var(--surface)",
      stroke: c > 0 ? mix(c, 60, "black") : "var(--border)", "stroke-width": 1.5,
    }),
  );
  if (c >= 0) {
    // Startfeld: heller Innenring
    g.append(el("ellipse", { cx: p.x, cy: p.y, rx: FIELD_R * 0.55, ry: FIELD_R * 0.55 * K, fill: "none", stroke: "var(--surface)", "stroke-width": 2.5, opacity: 0.8 }));
  } else {
    g.append(el("ellipse", { cx: p.x - 4, cy: p.y - 3, rx: FIELD_R * 0.45, ry: FIELD_R * 0.2, fill: "rgb(255 255 255 / 0.35)" }));
  }
  return g;
}

function goalStone(p: Pt, c: number): SVGGElement {
  const g = el("g");
  const face = c ? mix(c, 45, "var(--surface)") : "color-mix(in srgb, var(--muted) 20%, var(--surface))";
  g.append(
    el("ellipse", { cx: p.x, cy: p.y + 5, rx: FIELD_R, ry: FIELD_R * K, fill: c ? mix(c, 55, "var(--ground-edge)") : "var(--border)" }),
    el("ellipse", { cx: p.x, cy: p.y, rx: FIELD_R, ry: FIELD_R * K, fill: face, stroke: c ? col(c) : "var(--border)", "stroke-width": 2 }),
    el("path", {
      d: `M${p.x} ${p.y - 6}l1.8 3.8l4.2 .4l-3.1 2.8l.9 4.1l-3.8-2.1l-3.8 2.1l.9-4.1l-3.1-2.8l4.2-.4z`,
      fill: c ? col(c) : "var(--border)", opacity: 0.75,
    }),
  );
  return g;
}

function flower(x: number, y: number, c: number, rand: () => number): SVGGElement {
  const g = el("g", { class: "madn-flower" });
  g.append(el("path", { d: `M${x} ${y}v-5`, stroke: "var(--ground-edge)", "stroke-width": 1.2 }));
  const s = 0.8 + rand() * 0.5;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.append(el("circle", { cx: x + Math.cos(a) * 2.4 * s, cy: y - 6 + Math.sin(a) * 2 * s, r: 1.9 * s, fill: col(c) }));
  }
  g.append(el("circle", { cx: x, cy: y - 6, r: 1.4 * s, fill: c === 3 ? "var(--fun-2)" : "var(--fun-3)" }));
  return g;
}

function bush(x: number, y: number, s: number): SVGGElement {
  return el(
    "g",
    {},
    el("ellipse", { cx: x, cy: y + 1, rx: 11 * s, ry: 4 * s, fill: "rgb(0 0 0 / 0.15)" }),
    el("circle", { cx: x - 6 * s, cy: y - 4 * s, r: 6 * s, fill: "var(--hill-3)" }),
    el("circle", { cx: x + 6 * s, cy: y - 4 * s, r: 6 * s, fill: "var(--hill-3)" }),
    el("circle", { cx: x, cy: y - 8 * s, r: 7.5 * s, fill: "var(--ground)" }),
    el("circle", { cx: x - 2 * s, cy: y - 11 * s, r: 2.8 * s, fill: "var(--hill-1)" }),
    el("circle", { cx: x + 4 * s, cy: y - 6 * s, r: 1.4 * s, fill: "var(--fun-1)" }),
  );
}

function tree(x: number, y: number, s: number): SVGGElement {
  return el(
    "g",
    { class: "madn-tree" },
    el("ellipse", { cx: x, cy: y, rx: 15 * s, ry: 5 * s, fill: "rgb(0 0 0 / 0.18)" }),
    el("rect", { x: x - 3 * s, y: y - 16 * s, width: 6 * s, height: 16 * s, rx: 2, fill: "color-mix(in srgb, var(--fun-2) 40%, var(--ground-edge))" }),
    el("circle", { cx: x - 8 * s, cy: y - 22 * s, r: 10 * s, fill: "var(--ground-edge)" }),
    el("circle", { cx: x + 8 * s, cy: y - 22 * s, r: 10 * s, fill: "var(--ground-edge)" }),
    el("circle", { cx: x, cy: y - 31 * s, r: 12 * s, fill: "var(--hill-3)" }),
    el("circle", { cx: x - 4 * s, cy: y - 35 * s, r: 5 * s, fill: "var(--hill-1)", opacity: 0.8 }),
  );
}

function pine(x: number, y: number, s: number): SVGGElement {
  return el(
    "g",
    { class: "madn-tree" },
    el("ellipse", { cx: x, cy: y, rx: 12 * s, ry: 4 * s, fill: "rgb(0 0 0 / 0.18)" }),
    el("rect", { x: x - 2.5 * s, y: y - 10 * s, width: 5 * s, height: 10 * s, fill: "color-mix(in srgb, var(--fun-2) 40%, var(--ground-edge))" }),
    el("path", { d: `M${x - 14 * s} ${y - 8 * s}L${x} ${y - 30 * s}L${x + 14 * s} ${y - 8 * s}z`, fill: "var(--ground-edge)" }),
    el("path", { d: `M${x - 11 * s} ${y - 20 * s}L${x} ${y - 42 * s}L${x + 11 * s} ${y - 20 * s}z`, fill: "var(--hill-3)" }),
    el("path", { d: `M${x - 3 * s} ${y - 32 * s}L${x} ${y - 40 * s}L${x + 1 * s} ${y - 30 * s}z`, fill: "var(--hill-1)", opacity: 0.7 }),
  );
}
