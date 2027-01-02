/**
 * Kraterkrawall – Spielfeld im Canvas: Kamera, Landschaft, Panzer (mit Hut + Fähnchen),
 * Kisten, Schuss-Animation (inkl. Zeitlupe bei K.O.), Partikel-Effekte.
 * Kennt keine Steuerung und kein Netzwerk – das macht client.ts.
 *
 * Farben kommen ausschließlich aus den Design-Variablen (styles.css).
 * Bei `prefers-reduced-motion` gibt es kein Wackeln und weniger Partikel.
 */
import type { LastShot, PublicCrate, View } from "./server";
import {
  COLS,
  COL_W,
  MAX_HP,
  PATH_DT,
  TANK_H,
  WEAPON_BY_ID,
  WORLD_H,
  WORLD_W,
  addDirt,
  clamp,
  digCrater,
  groundAt,
  muzzle,
  previewPath,
  slopeAt,
  tankCenterY,
  type ShotEvent,
  type WeaponId,
} from "./logic";
import type { FlagId, HatId, Style } from "./rules";
import { frameLoop, isIdle } from "../../client/power";

// ------------------------------------------------------------------ Farben

const cssVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "gray";

export function readPalette() {
  return {
    sky: cssVar("--sky"),
    bg: cssVar("--bg"),
    ground: cssVar("--ground"),
    groundEdge: cssVar("--ground-edge"),
    surface: cssVar("--surface"),
    glass: cssVar("--glass"),
    text: cssVar("--text"),
    muted: cssVar("--muted"),
    accent: cssVar("--accent"),
    success: cssVar("--success"),
    warning: cssVar("--warning"),
    danger: cssVar("--danger"),
    fun: [1, 2, 3, 4, 5, 6].map((i) => cssVar(`--fun-${i}`)),
    /** Dunkle Farbe zum Abdunkeln der Erde (nachts ist --text hell → dann --bg) */
    shade: document.documentElement.dataset.theme === "night" ? cssVar("--bg") : cssVar("--text"),
  };
}
export type Palette = ReturnType<typeof readPalette>;

// ------------------------------------------------------------------ Typen

interface Particle {
  kind: "spark" | "dirt" | "smoke" | "flash" | "ring" | "bit" | "star" | "flame" | "beam";
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  rot: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  big?: boolean;
}

interface AnimTank {
  x: number;
  hp: number;
  shield: number;
  alive: boolean;
}

interface Anim {
  shot: LastShot;
  t: number;
  terrain: number[];
  tanks: Map<string, AnimTank>;
  crates: PublicCrate[];
  applied: number;
  /** Vom Spieler weggeschoben → Kamera folgt nicht mehr */
  noFollow: boolean;
  lastBoom: { x: number; y: number } | null;
  /** Zeitpunkte (s), an denen ein Panzer zerstört wird → Zeitlupe */
  kills: { t: number; x: number; y: number }[];
}

interface TankFx {
  x: number;
  y: number;
  vy: number;
  recoil: number;
  smoke: number;
  flash: number;
  /** Jetpack-Flug */
  fly: { x0: number; y0: number; x1: number; y1: number; t: number } | null;
}

export interface HitInfo {
  id: string;
  dmg: number;
  absorbed: number;
  killed: boolean;
}

export interface BattleHooks {
  nameOf(id: string): string;
  colorOf(id: string): string;
  styleOf(id: string): Style | null;
  /** Während der Animation: ein Einschlag / Laser / Feuer passiert gerade */
  onEvent(ev: ShotEvent, hits: HitInfo[]): void;
  /** Animation fertig */
  onShotEnd(): void;
}

/** Ziel-Anzeige für den eigenen Zug */
export interface AimState {
  show: boolean;
  angle: number;
  power: number;
  weapon: WeaponId;
}

const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ Panzer malen (auch für die Vorschau)

/**
 * Panzer in lokalen Koordinaten malen: Ursprung = Mitte Unterkante, y nach unten,
 * Maßstab 1 = Weltgröße. Rohr malt der Aufrufer (es hängt am Weltwinkel).
 */
export function paintTank(
  g: CanvasRenderingContext2D,
  p: Palette,
  col: string,
  style: Style | null,
  alive: boolean,
  flagWave = 0,
): void {
  // Fähnchen (hinter dem Panzer)
  if (style && style.flag !== "keine" && alive) paintFlag(g, p, style.flag, col, flagWave);
  // Ketten
  g.fillStyle = p.text;
  g.globalAlpha = alive ? 0.85 : 0.6;
  g.beginPath();
  g.roundRect(-14, -6.5, 28, 6.5, 3.2);
  g.fill();
  g.globalAlpha = 1;
  g.fillStyle = p.muted;
  for (const wx of [-9, -3, 3, 9]) {
    g.beginPath();
    g.arc(wx, -3.2, 2, 0, TAU);
    g.fill();
  }
  // Wanne
  g.fillStyle = col;
  g.strokeStyle = p.text;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(-13, -6);
  g.lineTo(13, -6);
  g.lineTo(9.5, -11.5);
  g.lineTo(-9.5, -11.5);
  g.closePath();
  g.fill();
  g.globalAlpha = 0.35;
  g.stroke();
  // Glanzlicht
  g.globalAlpha = alive ? 0.35 : 0.1;
  g.fillStyle = p.surface;
  g.fillRect(-9, -11, 18, 1.6);
  g.globalAlpha = 1;
  // Kuppel
  g.fillStyle = col;
  g.beginPath();
  g.arc(0, -11.5, 6, Math.PI, 0);
  g.fill();
  g.globalAlpha = 0.35;
  g.stroke();
  g.globalAlpha = 1;
  if (style && style.hat !== "keiner" && alive) paintHat(g, p, style.hat, col);
}

function paintHat(g: CanvasRenderingContext2D, p: Palette, hat: HatId, col: string): void {
  const top = -17; // Oberkante der Kuppel
  g.lineWidth = 1;
  g.strokeStyle = p.text;
  switch (hat) {
    case "zylinder":
      g.fillStyle = p.text;
      g.fillRect(-6.5, top + 0.5, 13, 2);
      g.fillRect(-4.2, top - 8, 8.4, 9);
      g.fillStyle = col;
      g.fillRect(-4.2, top - 1.8, 8.4, 1.8);
      break;
    case "krone":
      g.fillStyle = p.fun[2];
      g.beginPath();
      g.moveTo(-5.5, top + 1.5);
      g.lineTo(-5.5, top - 4);
      g.lineTo(-2.8, top - 1.5);
      g.lineTo(0, top - 6);
      g.lineTo(2.8, top - 1.5);
      g.lineTo(5.5, top - 4);
      g.lineTo(5.5, top + 1.5);
      g.closePath();
      g.fill();
      g.globalAlpha = 0.4;
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = p.fun[0];
      g.beginPath();
      g.arc(0, top - 1, 1.1, 0, TAU);
      g.fill();
      break;
    case "party":
      g.fillStyle = p.fun[5];
      g.beginPath();
      g.moveTo(-4.5, top + 1.5);
      g.lineTo(0, top - 10);
      g.lineTo(4.5, top + 1.5);
      g.closePath();
      g.fill();
      g.fillStyle = p.fun[2];
      g.beginPath();
      g.arc(0, top - 10, 1.8, 0, TAU);
      g.fill();
      g.fillRect(-2.5, top - 3.5, 5, 1.4);
      break;
    case "cap":
      g.fillStyle = col;
      g.beginPath();
      g.arc(0, top + 1.5, 5, Math.PI, 0);
      g.fill();
      g.globalAlpha = 0.45;
      g.fillStyle = p.text;
      g.fill();
      g.globalAlpha = 1;
      g.fillStyle = p.text;
      g.fillRect(2, top + 0.5, 6, 1.6);
      break;
    case "wikinger":
      g.fillStyle = p.muted;
      g.beginPath();
      g.arc(0, top + 1.5, 5.2, Math.PI, 0);
      g.fill();
      g.fillStyle = p.surface;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(s * 4.5, top - 0.5);
        g.quadraticCurveTo(s * 9.5, top - 1.5, s * 8.5, top - 7);
        g.quadraticCurveTo(s * 7.5, top - 3, s * 3.8, top - 2.5);
        g.closePath();
        g.fill();
        g.globalAlpha = 0.35;
        g.stroke();
        g.globalAlpha = 1;
      }
      break;
    case "blume":
      g.strokeStyle = p.fun[3];
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(0, top + 1);
      g.lineTo(0, top - 5);
      g.stroke();
      g.fillStyle = p.fun[0];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        g.beginPath();
        g.arc(Math.cos(a) * 2.4, top - 7 + Math.sin(a) * 2.4, 1.7, 0, TAU);
        g.fill();
      }
      g.fillStyle = p.fun[2];
      g.beginPath();
      g.arc(0, top - 7, 1.5, 0, TAU);
      g.fill();
      break;
  }
}

function paintFlag(g: CanvasRenderingContext2D, p: Palette, flag: FlagId, col: string, wave: number): void {
  const px = -11;
  const top = -30;
  g.strokeStyle = p.text;
  g.lineWidth = 1.1;
  g.beginPath();
  g.moveTo(px, -10);
  g.lineTo(px, top);
  g.stroke();
  const w = 11;
  const h = 7;
  const bend = Math.sin(wave) * 1.3;
  const shape = () => {
    g.beginPath();
    g.moveTo(px, top);
    g.quadraticCurveTo(px - w / 2, top - 1 + bend, px - w, top + bend * 0.6);
    g.lineTo(px - w, top + h + bend * 0.6);
    g.quadraticCurveTo(px - w / 2, top + h - 1 + bend, px, top + h);
    g.closePath();
  };
  switch (flag) {
    case "wimpel":
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(px, top);
      g.quadraticCurveTo(px - 6, top + 2 + bend, px - 12, top + 3.5 + bend);
      g.quadraticCurveTo(px - 6, top + 5 + bend, px, top + 7);
      g.closePath();
      g.fill();
      break;
    case "pirat":
      g.fillStyle = p.text;
      shape();
      g.fill();
      g.fillStyle = p.surface;
      g.beginPath();
      g.arc(px - w / 2, top + h / 2 - 0.6 + bend * 0.8, 1.8, 0, TAU);
      g.fill();
      g.fillRect(px - w / 2 - 2.4, top + h / 2 + 1.4 + bend * 0.8, 4.8, 0.9);
      break;
    case "herz":
      g.fillStyle = p.surface;
      shape();
      g.fill();
      g.fillStyle = p.fun[0];
      g.beginPath();
      {
        const cx = px - w / 2;
        const cy = top + h / 2 + bend * 0.8;
        g.moveTo(cx, cy + 2.4);
        g.bezierCurveTo(cx - 3.6, cy, cx - 2, cy - 2.8, cx, cy - 1);
        g.bezierCurveTo(cx + 2, cy - 2.8, cx + 3.6, cy, cx, cy + 2.4);
      }
      g.fill();
      break;
    case "stern":
      g.fillStyle = p.fun[4];
      shape();
      g.fill();
      g.fillStyle = p.fun[2];
      g.beginPath();
      {
        const cx = px - w / 2;
        const cy = top + h / 2 + bend * 0.8;
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 1.2 : 2.8;
          const a = -Math.PI / 2 + (i / 10) * TAU;
          g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
      }
      g.fill();
      break;
    case "karo":
      g.fillStyle = p.surface;
      shape();
      g.fill();
      g.save();
      shape();
      g.clip();
      g.fillStyle = p.text;
      for (let ix = 0; ix < 4; ix++)
        for (let iy = 0; iy < 3; iy++) if ((ix + iy) % 2 === 0) g.fillRect(px - w + ix * 2.8, top - 2 + iy * 3.2 + bend * 0.6, 2.8, 3.2);
      g.restore();
      break;
  }
}

// ------------------------------------------------------------------ Spielfeld

export class Battlefield {
  readonly g: CanvasRenderingContext2D;
  pal: Palette;
  cw = 0;
  ch = 0;
  private dpr = 1;

  /** Kamera: zoom 1 = ganze Weltbreite sichtbar */
  cam = { zoom: 1, cx: WORLD_W / 2, cy: WORLD_H / 2 };
  private target = { zoom: 1, cx: WORLD_W / 2, cy: WORLD_H / 2 };
  /** Bis dahin bewegt sich die Kamera nicht von selbst (Spieler hat geschoben) */
  private manualUntil = 0;
  private homeZoomValue = 1;

  view: View | null = null;
  you = "";
  current: string | null = null;
  aim: AimState = { show: false, angle: 45, power: 60, weapon: "erbse" };
  /** Gummiband beim Zielen (Bildschirm-Koordinaten) */
  drag: { x0: number; y0: number; x1: number; y1: number } | null = null;
  anim: Anim | null = null;
  /** Eigenes Fahren läuft lokal vorweg (flüssig), bis der Server nachzieht */
  localDrive: { id: string; x: number } | null = null;
  /** Flugbahn des eigenen letzten Schusses (blass angezeigt) */
  ghost: number[] | null = null;
  /** Reichweite (Jetpack), x von…bis */
  range: [number, number] | null = null;
  /** Kisten, die noch nicht gezeigt werden (fallen erst nach dem Schuss) */
  hiddenCrates = new Set<number>();
  private crateDrop = new Map<number, { h: number; vy: number }>();

  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private shake = 0;
  private fx = new Map<string, TankFx>();
  /** Spalten ohne Gras (frische Krater) */
  private bare = new Uint8Array(COLS);
  private clouds: { x: number; y: number; s: number }[] = [];
  private streaks: { x: number; y: number; k: number }[] = [];
  private bgSeed = 1;
  private stopLoop: () => void;
  /** Panzer/Kamera in Bewegung (aus dem letzten Schritt) */
  private moving = false;
  private last = performance.now();
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private stopped = false;
  private slowmo = 0;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private hooks: BattleHooks,
  ) {
    this.g = canvas.getContext("2d")!;
    this.pal = readPalette();
    for (let i = 0; i < 7; i++) this.clouds.push({ x: rnd(0, WORLD_W * 1.4), y: rnd(430, 640), s: rnd(0.6, 1.3) });
    for (let i = 0; i < 22; i++) this.streaks.push({ x: Math.random(), y: Math.random(), k: rnd(0.5, 1.2) });
    this.stopLoop = frameLoop((now) => this.loop(now), () => (this.busy() ? 60 : isIdle() ? 6 : 20));
  }

  destroy(): void {
    this.stopped = true;
    this.stopLoop();
  }

  // ---------------------------------------------------------------- Kamera

  scale(zoom = this.cam.zoom): number {
    return (this.cw / WORLD_W) * zoom;
  }

  toScreen(x: number, y: number): [number, number] {
    const s = this.scale();
    return [(x - this.cam.cx) * s + this.cw / 2, this.ch / 2 - (y - this.cam.cy) * s];
  }

  toWorld(sx: number, sy: number): [number, number] {
    const s = this.scale();
    return [(sx - this.cw / 2) / s + this.cam.cx, (this.ch / 2 - sy) / s + this.cam.cy];
  }

  homeZoom(): number {
    return this.homeZoomValue;
  }

  private clampCam(c: { zoom: number; cx: number; cy: number }): void {
    c.zoom = clamp(c.zoom, 1, 5);
    const s = this.scale(c.zoom);
    const vw = this.cw / s;
    const vh = this.ch / s;
    c.cx = clamp(c.cx, vw / 2, WORLD_W - vw / 2);
    const top = Math.max(WORLD_H + 160, vh - 10);
    c.cy = clamp(c.cy, vh / 2 - 10, top - vh / 2);
  }

  resize(w: number, h: number): void {
    if (!w || !h) return;
    const first = !this.cw;
    this.cw = w;
    this.ch = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    // Hochformat: ganze Breite wäre winzig → etwa 640 Einheiten Höhe zeigen (max. 1,7×)
    this.homeZoomValue = clamp(h / 600 / (w / WORLD_W), 1, 1.7);
    if (first) {
      this.cam.zoom = this.target.zoom = this.homeZoomValue;
      this.cam.cy = this.target.cy = 0;
    }
    this.clampCam(this.cam);
    this.clampCam(this.target);
  }

  /** Spieler hat die Kamera bewegt: sofort übernehmen, Automatik kurz aussetzen */
  setManual(zoom: number, cx: number, cy: number): void {
    this.cam.zoom = zoom;
    this.cam.cx = cx;
    this.cam.cy = cy;
    this.clampCam(this.cam);
    Object.assign(this.target, this.cam);
    this.manualUntil = performance.now() + 6000;
    if (this.anim) this.anim.noFollow = true;
  }

  zoomAt(factor: number, sx: number, sy: number): void {
    const [wx, wy] = this.toWorld(sx, sy);
    const zoom = clamp(this.cam.zoom * factor, 1, 5);
    const s = this.scale(zoom);
    this.setManual(zoom, wx - (sx - this.cw / 2) / s, wy - (this.ch / 2 - sy) / s);
  }

  /** Sanft hinfahren (z. B. zum Panzer, der dran ist) */
  focus(x: number, y: number, zoom = Math.max(this.target.zoom, this.homeZoomValue), force = false): void {
    if (!force && performance.now() < this.manualUntil) return;
    const s = this.scale(zoom);
    const vh = this.ch / s;
    this.target.zoom = zoom;
    this.target.cx = x;
    this.target.cy = y + vh * 0.12;
    this.clampCam(this.target);
  }

  fitAll(): void {
    this.manualUntil = 0;
    this.target.zoom = 1;
    this.target.cx = WORLD_W / 2;
    this.target.cy = 0;
    this.clampCam(this.target);
    this.manualUntil = performance.now() + 6000;
  }

  // ---------------------------------------------------------------- Zustand

  /** Neuer Stand vom Server. */
  setView(view: View, you: string): void {
    const firstView = !this.view || this.view.phase !== "play";
    if (this.view && this.view.terrain !== view.terrain && view.phase === "play" && this.view.phase !== "play") {
      this.bare.fill(0);
    }
    this.view = view;
    this.you = you;
    this.bgSeed = view.terrain.length ? Math.round(view.terrain[0] * 7 + view.terrain[COLS - 1] * 13) : 1;
    for (const t of view.tanks) {
      if (!this.fx.has(t.id)) this.fx.set(t.id, { x: t.x, y: t.y, vy: 0, recoil: 0, smoke: 0, flash: 0, fly: null });
    }
    if (firstView && view.phase === "play") {
      this.bare.fill(0);
      for (const t of view.tanks) {
        const f = this.fx.get(t.id)!;
        f.x = t.x;
        f.y = t.y;
      }
      const cur = view.tanks[view.turn];
      if (cur) {
        this.focus(cur.x, cur.y, this.homeZoomValue, true);
        Object.assign(this.cam, this.target);
      }
    }
  }

  /** Schuss abspielen – `before` = Stand vor dem Schuss (Gelände, Panzer, Kisten). */
  playShot(shot: LastShot, before: View): void {
    // K.O.-Zeitpunkte vorab ermitteln (für die Zeitlupe)
    const hp = new Map(before.tanks.map((t) => [t.id, { hp: t.hp, shield: t.shield, alive: t.alive, x: t.x, y: t.y }]));
    const kills: Anim["kills"] = [];
    for (const ev of shot.events) {
      for (const hit of ev.hits) {
        const t = hp.get(hit.id);
        if (!t || !t.alive) continue;
        const abs = Math.min(t.shield, hit.dmg);
        t.shield -= abs;
        t.hp = Math.max(0, t.hp - (hit.dmg - abs));
        if (t.hp === 0) {
          t.alive = false;
          kills.push({ t: ev.t, x: t.x, y: t.y });
        }
      }
    }
    this.anim = {
      shot,
      t: 0,
      terrain: [...before.terrain],
      tanks: new Map(before.tanks.map((t) => [t.id, { x: t.x, hp: t.hp, shield: t.shield, alive: t.alive }])),
      crates: before.crates.map((c) => ({ ...c })),
      applied: 0,
      noFollow: performance.now() < this.manualUntil,
      lastBoom: null,
      kills,
    };
    const shooter = before.tanks.find((t) => t.id === shot.by);
    const f = this.fx.get(shot.by);
    if (shooter && f) {
      f.recoil = 1;
      f.flash = 1;
      const tr = shot.tracks[0];
      const m = tr ? { x: tr.pts[0], y: tr.pts[1] } : muzzle(shooter, shooter.angle);
      this.burst(m.x, m.y, 8, "smoke", [this.pal.muted], 40, 0.6);
      this.burst(m.x, m.y, 10, "spark", [this.pal.fun[2], this.pal.fun[1]], 160, 0.25);
    }
  }

  /** Effekt-Helfer */
  fxTeleport(id: string, fromX: number, fromY: number): void {
    const t = this.view?.tanks.find((x) => x.id === id);
    const f = this.fx.get(id);
    this.burst(fromX, fromY + 8, 26, "star", this.pal.fun, 120, 0.8);
    if (t && f) {
      f.x = t.x;
      f.y = t.y;
      f.vy = 0;
      f.fly = null;
      this.burst(t.x, t.y + 8, 26, "star", this.pal.fun, 120, 0.8);
    }
  }

  fxJetpack(id: string, x0: number, y0: number, x1: number, y1: number): void {
    const f = this.fx.get(id);
    if (!f) return;
    f.fly = { x0, y0, x1, y1, t: 0 };
    f.x = x0;
    f.y = y0;
  }

  fxHeal(id: string): void {
    const t = this.view?.tanks.find((x) => x.id === id);
    if (!t) return;
    this.burst(t.x, t.y + 10, 14, "star", [this.pal.success, this.pal.fun[3]], 50, 1);
    this.text(t.x, t.y + TANK_H + 26, "+", this.pal.success);
  }

  fxShield(id: string): void {
    const t = this.view?.tanks.find((x) => x.id === id);
    if (t) this.burst(t.x, t.y + 10, 18, "ring", [this.pal.fun[4]], 0, 0.6);
  }

  fxDouble(id: string): void {
    const t = this.view?.tanks.find((x) => x.id === id);
    if (t) this.text(t.x, t.y + TANK_H + 26, "✌️ 2×", this.pal.accent);
  }

  fxPickup(x: number, y: number, text: string): void {
    this.burst(x, y + 8, 18, "star", [this.pal.fun[2], this.pal.fun[3], this.pal.surface], 90, 0.9);
    this.texts.push({ x, y: y + 34, text, color: this.pal.text, age: 0, big: true });
  }

  /** Kiste fällt am Fallschirm vom Himmel */
  dropCrate(id: number): void {
    this.hiddenCrates.delete(id);
    this.crateDrop.set(id, { h: this.reduced ? 0 : 320, vy: 0 });
  }

  // ---------------------------------------------------------------- Partikel

  private burst(x: number, y: number, n: number, kind: Particle["kind"], colors: string[], speed: number, life: number) {
    const count = this.reduced ? Math.ceil(n / 3) : n;
    for (let i = 0; i < count && this.particles.length < 600; i++) {
      const a = kind === "dirt" ? rnd(0.15, Math.PI - 0.15) : rnd(0, TAU);
      const v = speed * rnd(0.35, 1);
      const l = life * rnd(0.7, 1.2);
      this.particles.push({
        kind,
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v + (kind === "smoke" ? 20 : 0),
        life: l,
        max: l,
        size:
          kind === "smoke" ? rnd(6, 12)
          : kind === "dirt" ? rnd(2, 4.5)
          : kind === "ring" ? 4
          : kind === "flame" ? rnd(3, 6)
          : rnd(1.5, 3),
        color: colors[Math.floor(Math.random() * colors.length)],
        rot: rnd(0, TAU),
      });
    }
  }

  private text(x: number, y: number, text: string, color: string): void {
    this.texts.push({ x, y, text, color, age: 0 });
  }

  private explode(x: number, y: number, r: number, dirt: boolean): void {
    const p = this.pal;
    const earth = p.fun[1];
    if (dirt) {
      this.burst(x, y, 24 + r / 2, "dirt", [earth, p.groundEdge], 120 + r * 2, 1.2);
      this.burst(x, y, 6, "smoke", [p.muted], 30, 0.8);
    } else {
      this.particles.push({ kind: "flash", x, y, vx: 0, vy: 0, life: 0.18, max: 0.18, size: r * 1.3, color: p.surface, rot: 0 });
      this.particles.push({ kind: "ring", x, y, vx: 0, vy: 0, life: 0.45, max: 0.45, size: r, color: p.fun[2], rot: 0 });
      this.burst(x, y, 6 + r / 8, "smoke", [p.fun[2], p.fun[1], p.fun[0]], 40 + r, 0.45); // Feuerball
      this.burst(x, y, 16 + r / 2, "spark", [p.fun[2], p.fun[1], p.fun[0]], 180 + r * 3, 0.55);
      this.burst(x, y, 10 + r / 2, "dirt", [earth, p.groundEdge, p.ground], 140 + r * 2.5, 1.4);
      this.burst(x, y + r * 0.3, 5 + r / 8, "smoke", [p.muted], 35, 1.6);
      if (r >= 100) {
        // Atompilz: heller Blitz, Säule und Hut aus Rauch
        this.particles.push({ kind: "flash", x, y, vx: 0, vy: 0, life: 0.6, max: 0.6, size: r * 2.4, color: p.fun[2], rot: 0 });
        this.particles.push({ kind: "ring", x, y, vx: 0, vy: 0, life: 1.1, max: 1.1, size: r * 1.6, color: p.surface, rot: 0 });
        const n = this.reduced ? 10 : 34;
        for (let i = 0; i < n; i++) {
          const k = i / n;
          const l = rnd(2.2, 3.4);
          this.particles.push({
            kind: "smoke",
            x: x + rnd(-10, 10) + (k > 0.6 ? rnd(-45, 45) : 0),
            y: y + 10,
            vx: k > 0.6 ? rnd(-35, 35) : rnd(-6, 6),
            vy: 40 + k * 110,
            life: l,
            max: l,
            size: k > 0.6 ? rnd(16, 26) : rnd(10, 15),
            color: [p.fun[1], p.fun[2], p.muted, p.fun[0]][i % 4],
            rot: 0,
          });
        }
      }
    }
    if (!this.reduced) this.shake = Math.min(r >= 100 ? 26 : 14, Math.max(this.shake, r / 4));
  }

  // ---------------------------------------------------------------- Schleife

  /** Passiert gerade etwas, das flüssig aussehen muss? Sonst reichen wenige Bilder (Wolken, Wind). */
  private busy(): boolean {
    if (!this.view || this.view.phase !== "play") return false;
    return (
      !!this.anim ||
      this.moving ||
      !!this.localDrive ||
      this.texts.length > 0 ||
      this.crateDrop.size > 0 ||
      this.shake > 0 ||
      this.particles.some((p) => p.kind !== "smoke") // Rauch über Wracks zählt nicht
    );
  }

  private loop(now: number): void {
    if (this.stopped) return;
    // In Ruhe (nur Wolken/Wind) wird seltener gezeichnet → dort größere Schritte zulassen
    const dt = Math.min(this.busy() ? 0.05 : 0.25, (now - this.last) / 1000);
    this.last = now;
    if (document.hidden || !this.view || !this.cw || this.view.phase !== "play") return;
    this.step(dt, now);
    this.draw(now);
  }

  private terrainNow(): number[] {
    return this.anim ? this.anim.terrain : this.view!.terrain;
  }

  private step(realDt: number, now: number): void {
    const view = this.view!;
    const anim = this.anim;

    // --- Zeitlupe kurz vor und nach einem K.O.
    let ts = 1;
    if (anim) {
      const k = anim.kills.find((k) => anim.t >= k.t - 0.35 && anim.t <= k.t + 0.55);
      if (k) {
        ts = 0.3;
        if (this.slowmo === 0 && !anim.noFollow) {
          this.target.cx = k.x;
          this.target.cy = k.y + 40;
          this.target.zoom = Math.min(5, Math.max(this.cam.zoom, this.homeZoomValue) * 1.35);
          this.clampCam(this.target);
        }
        this.slowmo = 1;
      } else this.slowmo = 0;
    }
    const dt = realDt * ts;

    // --- Schuss-Zeitachse
    if (anim) {
      anim.t += dt;
      const evs = anim.shot.events;
      while (anim.applied < evs.length && evs[anim.applied].t <= anim.t) {
        const ev = evs[anim.applied++];
        const p = this.pal;
        if (ev.type === "boom") {
          const before = anim.terrain.slice();
          if (ev.dirt) addDirt(anim.terrain, ev.x, ev.y, ev.r);
          else {
            digCrater(anim.terrain, ev.x, ev.y, ev.r);
            for (let i = 0; i < COLS; i++) if (anim.terrain[i] < before[i] - 0.5) this.bare[i] = 1;
            // Kisten in der Explosion fliegen weg
            for (const c of anim.crates) {
              if (Math.hypot(c.x - ev.x, c.y + 6 - ev.y) <= ev.r + 8) {
                this.burst(c.x, c.y + 6, 12, "bit", [p.fun[1], p.text], 160, 1.2);
                c.id = -1;
              }
            }
            anim.crates = anim.crates.filter((c) => c.id !== -1);
          }
          this.explode(ev.x, ev.y, ev.r, ev.dirt);
          anim.lastBoom = { x: ev.x, y: ev.y };
        } else if (ev.type === "fire") {
          digCrater(anim.terrain, ev.x, ev.y, 5);
          const i = Math.round(ev.x / COL_W - 0.5);
          if (i >= 0 && i < COLS) this.bare[i] = 1;
          for (let n = 0; n < (this.reduced ? 3 : 9); n++) {
            const l = rnd(0.6, 1.4);
            this.particles.push({
              kind: "flame",
              x: ev.x + rnd(-5, 5),
              y: ev.y + 2,
              vx: rnd(-8, 8),
              vy: rnd(20, 55),
              life: l,
              max: l,
              size: rnd(3, 6),
              color: [p.fun[0], p.fun[1], p.fun[2]][n % 3],
              rot: 0,
            });
          }
          this.burst(ev.x, ev.y + 6, 2, "smoke", [p.muted], 20, 1.4);
        } else if (ev.type === "bounce") {
          this.burst(ev.x, ev.y, 8, "dirt", [p.fun[1], p.groundEdge], 90, 0.7);
          this.particles.push({ kind: "ring", x: ev.x, y: ev.y, vx: 0, vy: 0, life: 0.3, max: 0.3, size: 10, color: p.surface, rot: 0 });
        } else {
          this.particles.push({ kind: "beam", x: ev.x1, y: ev.y1, vx: ev.x2, vy: ev.y2, life: 0.6, max: 0.6, size: 1, color: p.fun[0], rot: 0 });
        }
        const infos: HitInfo[] = [];
        for (const hit of ev.hits) {
          const tk = anim.tanks.get(hit.id);
          if (!tk || !tk.alive) continue;
          const absorbed = Math.min(tk.shield, hit.dmg);
          tk.shield -= absorbed;
          tk.hp = Math.max(0, tk.hp - (hit.dmg - absorbed));
          const killed = tk.hp === 0;
          if (killed) tk.alive = false;
          infos.push({ id: hit.id, dmg: hit.dmg - absorbed, absorbed, killed });
          const gy = groundAt(anim.terrain, tk.x);
          this.text(tk.x, gy + TANK_H + 30, absorbed >= hit.dmg ? "🛡️" : `−${hit.dmg - absorbed}`, p.danger);
          if (ev.type === "laser") this.burst(tk.x, gy + 8, 12, "spark", [p.fun[0], p.surface], 120, 0.4);
          if (killed) {
            this.explode(tk.x, gy + 6, 45, false);
            this.burst(tk.x, gy + 8, 10, "bit", [this.hooks.colorOf(hit.id), p.text], 220, 1.6);
            this.texts.push({ x: tk.x, y: gy + TANK_H + 56, text: "K.O.!", color: p.danger, age: 0, big: true });
          }
        }
        this.hooks.onEvent(ev, infos);
      }

      // Spuren im Flug
      if (!this.reduced) {
        const w = anim.shot.weapon;
        for (const pr of this.projectiles(anim)) {
          if (w === "konfetti" && Math.random() < 0.3) this.burst(pr.x, pr.y, 1, "bit", this.pal.fun, 30, 0.8);
          if ((w === "rakete" || w === "napalm") && Math.random() < 0.8) {
            const l = rnd(0.25, 0.5);
            this.particles.push({
              kind: "flame",
              x: pr.x - pr.dx * 6,
              y: pr.y - pr.dy * 6,
              vx: -pr.dx * 40 + rnd(-15, 15),
              vy: -pr.dy * 40 + rnd(-15, 15),
              life: l,
              max: l,
              size: rnd(2, 4),
              color: [this.pal.fun[1], this.pal.fun[2], this.pal.fun[0]][Math.floor(Math.random() * 3)],
              rot: 0,
            });
            if (Math.random() < 0.3) this.burst(pr.x - pr.dx * 8, pr.y - pr.dy * 8, 1, "smoke", [this.pal.muted], 10, 0.9);
          }
        }
      }

      // Kamera folgt dem Geschoss
      if (!anim.noFollow && ts === 1) {
        const ps = this.projectiles(anim);
        if (ps.length) {
          const mx = ps.reduce((a, p) => a + p.x, 0) / ps.length;
          const my = ps.reduce((a, p) => a + p.y, 0) / ps.length;
          this.target.cx = mx;
          this.target.cy = my;
          this.clampCam(this.target);
        } else if (anim.lastBoom) {
          this.target.cx = anim.lastBoom.x;
          this.target.cy = anim.lastBoom.y + 60;
          this.clampCam(this.target);
        }
      }

      if (anim.t >= anim.shot.duration) {
        this.anim = null;
        this.slowmo = 0;
        this.hooks.onShotEnd();
        const cur = view.tanks[view.turn];
        if (cur && cur.alive) this.focus(cur.x, cur.y, Math.max(this.homeZoomValue, Math.min(this.target.zoom, 2.2)));
      }
    }

    // --- Kamera weich nachziehen
    const k = 1 - Math.exp(-realDt * (this.anim && !this.anim.noFollow ? 5 : 4));
    this.moving =
      Math.abs(this.target.zoom - this.cam.zoom) > 0.002 ||
      Math.hypot(this.target.cx - this.cam.cx, this.target.cy - this.cam.cy) * this.scale() > 0.3;
    this.cam.zoom += (this.target.zoom - this.cam.zoom) * k;
    this.cam.cx += (this.target.cx - this.cam.cx) * k;
    this.cam.cy += (this.target.cy - this.cam.cy) * k;
    this.clampCam(this.cam);

    // --- Panzer: Fahren gleiten (klebt am Boden), Jetpack fliegen, Fallen mit Schwerkraft
    const terrain = this.terrainNow();
    for (const t of view.tanks) {
      const f = this.fx.get(t.id);
      if (!f) continue;
      if (f.fly) {
        this.moving = true;
        const fl = f.fly;
        fl.t = Math.min(1, fl.t + dt / 0.95);
        const e = fl.t < 0.5 ? 2 * fl.t * fl.t : 1 - Math.pow(-2 * fl.t + 2, 2) / 2;
        const arc = Math.sin(fl.t * Math.PI) * (70 + Math.abs(fl.x1 - fl.x0) * 0.25);
        f.x = fl.x0 + (fl.x1 - fl.x0) * e;
        f.y = fl.y0 + (fl.y1 - fl.y0) * e + arc;
        if (!this.reduced && Math.random() < 0.9) {
          const l = rnd(0.2, 0.45);
          this.particles.push({ kind: "flame", x: f.x + rnd(-4, 4), y: f.y - 2, vx: rnd(-10, 10), vy: -rnd(60, 110), life: l, max: l, size: rnd(2, 4), color: [this.pal.fun[1], this.pal.fun[2]][Math.floor(Math.random() * 2)], rot: 0 });
        }
        if (fl.t >= 1) {
          f.fly = null;
          f.vy = 0;
          this.burst(f.x, groundAt(terrain, f.x), 8, "dirt", [this.pal.fun[1]], 60, 0.6);
        }
        continue;
      }
      const local = this.localDrive && this.localDrive.id === t.id ? this.localDrive.x : null;
      const tx = local ?? this.anim?.tanks.get(t.id)?.x ?? t.x;
      if (local !== null) f.x = local;
      else {
        // Gleiten: schnell bei großem Abstand, weich beim Nachziehen kleiner Schritte
        const dx = tx - f.x;
        if (Math.abs(dx) > 0.3) this.moving = true;
        const speed = clamp(Math.abs(dx) * 6, 30, 120);
        f.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
      }
      const gy = groundAt(terrain, f.x);
      if (f.y > gy + 3) {
        this.moving = true;
        f.vy -= 700 * dt;
        f.y = Math.max(gy, f.y + f.vy * dt);
        if (f.y === gy) {
          if (f.vy < -150) this.burst(f.x, gy, 6, "dirt", [this.pal.fun[1]], 60, 0.6);
          f.vy = 0;
        }
      } else {
        f.y = gy;
        f.vy = 0;
      }
      f.recoil = Math.max(0, f.recoil - dt * 4);
      f.flash = Math.max(0, f.flash - dt * 8);
      // Wracks qualmen
      const alive = this.anim?.tanks.get(t.id)?.alive ?? t.alive;
      if (!alive) {
        f.smoke -= dt;
        if (f.smoke <= 0) {
          f.smoke = this.reduced ? 1.2 : 0.35;
          this.burst(f.x, f.y + 10, 1, "smoke", [this.pal.muted], 12, 2.2);
        }
      }
    }

    // --- Kisten fallen am Fallschirm
    for (const [id, d] of this.crateDrop) {
      d.h = Math.max(0, d.h - 120 * dt);
      if (d.h === 0) {
        this.crateDrop.delete(id);
        const c = view.crates.find((x) => x.id === id);
        if (c) this.burst(c.x, c.y, 6, "dirt", [this.pal.fun[1]], 50, 0.5);
      }
    }

    // --- Partikel
    for (const p of this.particles) {
      p.life -= dt;
      switch (p.kind) {
        case "spark":
          p.vy -= 300 * dt;
          p.vx *= 0.98;
          break;
        case "dirt": {
          p.vy -= 520 * dt;
          p.rot += dt * 8;
          const gy = groundAt(terrain, p.x);
          if (p.y < gy && p.vy < 0) {
            p.y = gy;
            p.vy *= -0.25;
            p.vx *= 0.5;
          }
          break;
        }
        case "smoke":
          p.vy += (18 - p.vy) * dt * (p.size > 14 ? 0.25 : 1);
          p.vx += ((view.wind || 0) * 4 - p.vx) * dt * 0.5;
          p.size += dt * 10;
          break;
        case "flame":
          p.vy += 30 * dt;
          p.vx *= 0.95;
          p.size *= 1 - dt * 0.6;
          break;
        case "bit":
        case "star":
          p.vy -= (p.kind === "bit" ? 160 : 40) * dt;
          p.vx *= 0.97;
          p.rot += dt * 6;
          break;
      }
      if (p.kind !== "beam") {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) t.age += dt;
    this.texts = this.texts.filter((t) => t.age < (t.big ? 2 : 1.4));
    this.shake = Math.max(0, this.shake - dt * 30);

    // --- Wolken & Wind
    const w = view.wind || 0;
    for (const c of this.clouds) {
      c.x += (5 + w * 4) * dt * c.s;
      if (c.x > WORLD_W * 1.4) c.x -= WORLD_W * 1.6;
      if (c.x < -WORLD_W * 0.2) c.x += WORLD_W * 1.6;
    }
    if (w !== 0) {
      for (const st of this.streaks) {
        st.x += (w / 10) * dt * 0.9 * st.k;
        if (st.x > 1.1) st.x -= 1.2;
        if (st.x < -0.1) st.x += 1.2;
      }
    }
    void now;
  }

  /** Aktuelle Positionen aller fliegenden Geschosse (mit Flugrichtung dx/dy) */
  private projectiles(anim: Anim) {
    const out: { x: number; y: number; i: number; tr: LastShot["tracks"][number]; dx: number; dy: number }[] = [];
    for (const tr of anim.shot.tracks) {
      const n = tr.pts.length / 2;
      const f = (anim.t - tr.t0) / PATH_DT;
      if (f < 0 || f > n - 1) continue;
      const i = Math.floor(f);
      const k = f - i;
      const j = Math.min(i + 1, n - 1);
      const ax = tr.pts[i * 2];
      const ay = tr.pts[i * 2 + 1];
      const bx = tr.pts[j * 2];
      const by = tr.pts[j * 2 + 1];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      out.push({ x: ax * (1 - k) + bx * k, y: ay * (1 - k) + by * k, i, tr, dx: (bx - ax) / len, dy: (by - ay) / len });
    }
    return out;
  }

  // ---------------------------------------------------------------- Zeichnen

  private draw(now: number): void {
    const g = this.g;
    const p = this.pal;
    const view = this.view!;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Himmel (Bildschirm-fest)
    const sky = g.createLinearGradient(0, 0, 0, this.ch);
    sky.addColorStop(0, p.sky);
    sky.addColorStop(1, p.bg);
    g.fillStyle = sky;
    g.fillRect(0, 0, this.cw, this.ch);

    // Wackeln bei Explosionen
    if (this.shake > 0.2) g.translate(rnd(-this.shake, this.shake), rnd(-this.shake, this.shake));

    this.drawSun();
    this.drawClouds();
    this.drawHills(0.35, 0.22, 230, 70, p.groundEdge);
    this.drawHills(0.6, 0.38, 170, 55, p.ground);

    const terrain = this.terrainNow();
    this.drawTerrain(terrain);
    this.drawRange(terrain);
    this.drawCrates(now);

    // Panzer
    for (const t of view.tanks) {
      const a = this.anim?.tanks.get(t.id);
      const f = this.fx.get(t.id);
      if (!f) continue;
      const alive = a ? a.alive : t.alive;
      const ang = t.id === this.you && this.aim.show ? this.aim.angle : t.angle;
      const active = !this.anim && t.id === this.current;
      this.drawTank(t.id, f, ang, a ? a.hp : t.hp, a ? a.shield : t.shield, alive, active, t.double, now, terrain);
    }

    this.drawGhost();
    this.drawAim(terrain);
    if (this.anim) this.drawProjectiles(this.anim, now);
    this.drawParticles();
    this.drawTexts();
    this.drawWind();
    if (this.slowmo) {
      // Zeitlupe: leichte Abdunklung am Rand
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const v = g.createRadialGradient(this.cw / 2, this.ch / 2, Math.min(this.cw, this.ch) * 0.3, this.cw / 2, this.ch / 2, Math.max(this.cw, this.ch) * 0.75);
      v.addColorStop(0, "transparent");
      v.addColorStop(1, p.text);
      g.globalAlpha = 0.25;
      g.fillStyle = v;
      g.fillRect(0, 0, this.cw, this.ch);
      g.globalAlpha = 1;
    }

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private drawSun(): void {
    const g = this.g;
    const s = this.scale();
    const x = this.cw * 0.82 - (this.cam.cx - WORLD_W / 2) * s * 0.08;
    const y = this.ch * 0.16 + (this.cam.cy - 300) * s * 0.05;
    const r = Math.max(18, 26 * Math.min(s, 1.2));
    g.globalAlpha = 0.25;
    g.fillStyle = this.pal.fun[2];
    g.beginPath();
    g.arc(x, y, r * 1.8, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }

  private drawClouds(): void {
    const g = this.g;
    const s = this.scale();
    g.fillStyle = this.pal.surface;
    g.globalAlpha = 0.85;
    for (const c of this.clouds) {
      // Parallaxe: Wolken bewegen sich langsamer als das Gelände
      const sx = (c.x - this.cam.cx * 0.4 - WORLD_W * 0.3) * s + this.cw / 2;
      const sy = this.ch / 2 - (c.y - this.cam.cy * 0.6 - 120) * s;
      const r = 22 * c.s * Math.max(s, 0.6);
      g.beginPath();
      g.ellipse(sx, sy, r * 1.6, r * 0.7, 0, 0, TAU);
      g.ellipse(sx - r * 0.8, sy + r * 0.15, r * 0.9, r * 0.55, 0, 0, TAU);
      g.ellipse(sx + r * 0.9, sy + r * 0.1, r, r * 0.6, 0, 0, TAU);
      g.ellipse(sx + r * 0.1, sy - r * 0.35, r * 0.9, r * 0.6, 0, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  /** Hügel im Hintergrund (Parallaxe `par`, deterministisch aus dem Gelände abgeleitet) */
  private drawHills(par: number, alpha: number, base: number, amp: number, color: string): void {
    const g = this.g;
    const s = this.scale();
    const seed = this.bgSeed * par;
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, this.ch);
    for (let sx = 0; sx <= this.cw + 8; sx += 8) {
      const lx = (sx - this.cw / 2) / s + this.cam.cx * par;
      const h =
        base +
        amp * Math.sin(lx / 140 + seed) +
        amp * 0.45 * Math.sin(lx / 53 + seed * 2.3) +
        amp * 0.2 * Math.sin(lx / 23 + seed * 0.7);
      const sy = this.ch / 2 - (h - this.cam.cy * (0.5 + par * 0.5) - 300 * (1 - (0.5 + par * 0.5))) * s;
      g.lineTo(sx, sy);
    }
    g.lineTo(this.cw, this.ch);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
  }

  private drawTerrain(terrain: number[]): void {
    const g = this.g;
    const p = this.pal;
    const s = this.scale();
    const [wl] = this.toWorld(0, 0);
    const [wr] = this.toWorld(this.cw, 0);
    const i0 = clamp(Math.floor(wl / COL_W) - 2, 0, COLS - 1);
    const i1 = clamp(Math.ceil(wr / COL_W) + 2, 0, COLS - 1);
    const pts: [number, number][] = [];
    for (let i = i0; i <= i1; i++) pts.push(this.toScreen((i + 0.5) * COL_W, terrain[i]));
    const [, bottom] = this.toScreen(0, -40);

    const path = new Path2D();
    path.moveTo(pts[0][0], Math.max(bottom, this.ch));
    for (const [x, y] of pts) path.lineTo(x, y);
    path.lineTo(pts[pts.length - 1][0], Math.max(bottom, this.ch));
    path.closePath();

    // Erde: Orange abgedunkelt → Braun, nach unten dunkler
    g.fillStyle = p.fun[1];
    g.fill(path);
    g.save();
    g.clip(path);
    g.globalAlpha = 0.45;
    g.fillStyle = p.shade;
    g.fillRect(0, 0, this.cw, this.ch);
    // Erdschichten: Gelände-Linie nach unten versetzt
    g.globalAlpha = 0.14;
    g.strokeStyle = p.shade;
    g.lineWidth = Math.max(2, 5 * s);
    for (const off of [22, 52, 95]) {
      g.beginPath();
      pts.forEach(([x, y], k) => (k ? g.lineTo(x, y + off * s) : g.moveTo(x, y + off * s)));
      g.stroke();
    }
    // Steinchen
    g.globalAlpha = 0.18;
    g.fillStyle = p.shade;
    for (let i = i0; i <= i1; i += 7) {
      const hsh = Math.sin(i * 12.9898) * 43758.5453;
      const r = hsh - Math.floor(hsh);
      const [x, y] = this.toScreen((i + 0.5) * COL_W, terrain[i] - 15 - r * 70);
      g.beginPath();
      g.arc(x, y, (1.5 + r * 2.5) * Math.max(s, 0.5), 0, TAU);
      g.fill();
    }
    g.restore();
    g.globalAlpha = 1;

    // Grasnarbe (nicht in frischen Kratern und nicht an steilen Wänden)
    const gw = Math.max(4, 9 * s);
    g.lineJoin = "round";
    g.lineCap = "round";
    const steep = (i: number) => i > 0 && Math.abs(terrain[i] - terrain[i - 1]) > 6;
    const drawRuns = (width: number, color: string, dy: number) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      let open = false;
      for (let i = i0; i <= i1; i++) {
        const [x, y] = pts[i - i0];
        if (this.bare[i] || steep(i)) {
          open = false;
          continue;
        }
        if (!open) g.moveTo(x, y + dy);
        else g.lineTo(x, y + dy);
        open = true;
      }
      g.stroke();
    };
    drawRuns(gw + 2, p.groundEdge, gw * 0.35);
    drawRuns(gw, p.ground, gw * 0.25);
    // Kraterränder: dünne dunkle Kante
    g.strokeStyle = p.text;
    g.globalAlpha = 0.25;
    g.lineWidth = 1.5;
    g.beginPath();
    let open = false;
    for (let i = i0; i <= i1; i++) {
      const [x, y] = pts[i - i0];
      if (!this.bare[i]) {
        open = false;
        continue;
      }
      if (!open) g.moveTo(x, y);
      else g.lineTo(x, y);
      open = true;
    }
    g.stroke();
    g.globalAlpha = 1;
  }

  /** Jetpack-Reichweite als Band über dem Boden */
  private drawRange(terrain: number[]): void {
    if (!this.range) return;
    const g = this.g;
    const [lo, hi] = this.range;
    g.strokeStyle = this.pal.accent;
    g.lineWidth = 6;
    g.lineCap = "round";
    g.globalAlpha = 0.45;
    g.beginPath();
    for (let x = Math.max(0, lo); x <= Math.min(WORLD_W, hi); x += 4) {
      const [sx, sy] = this.toScreen(x, groundAt(terrain, x) + 4);
      if (x === Math.max(0, lo)) g.moveTo(sx, sy);
      else g.lineTo(sx, sy);
    }
    g.stroke();
    g.globalAlpha = 1;
  }

  private drawCrates(now: number): void {
    const g = this.g;
    const p = this.pal;
    const view = this.view!;
    const tv = Math.max(this.scale(), 0.85);
    const list = this.anim ? this.anim.crates : view.crates;
    const terrain = this.terrainNow();
    for (const c of list) {
      if (this.hiddenCrates.has(c.id)) continue;
      const drop = this.crateDrop.get(c.id);
      const h = drop?.h ?? 0;
      const gy = groundAt(terrain, c.x);
      const sway = h > 0 ? Math.sin(now / 300 + c.id) * 0.18 : 0;
      const [sx, sy] = this.toScreen(c.x, gy + h);
      g.save();
      g.translate(sx, sy);
      g.rotate(h > 0 ? sway : -Math.atan(slopeAt(terrain, c.x) * 0.6) * 0.6);
      g.scale(tv, tv);
      if (h > 0) {
        // Fallschirm
        g.strokeStyle = p.text;
        g.globalAlpha = 0.5;
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(-6, -12);
        g.lineTo(-13, -30);
        g.moveTo(6, -12);
        g.lineTo(13, -30);
        g.stroke();
        g.globalAlpha = 1;
        g.fillStyle = p.fun[0];
        g.beginPath();
        g.arc(0, -30, 14, Math.PI, 0);
        g.closePath();
        g.fill();
        g.fillStyle = p.surface;
        g.beginPath();
        g.moveTo(-4.5, -30);
        g.lineTo(0, -43.5);
        g.lineTo(4.5, -30);
        g.closePath();
        g.fill();
      }
      // Kiste
      g.fillStyle = p.fun[1];
      g.strokeStyle = p.text;
      g.lineWidth = 1.2;
      g.beginPath();
      g.roundRect(-7, -13, 14, 13, 2);
      g.fill();
      g.globalAlpha = 0.5;
      g.stroke();
      g.globalAlpha = 0.35;
      g.fillStyle = p.text;
      g.fillRect(-7, -7.5, 14, 2);
      g.globalAlpha = 1;
      g.fillStyle = p.surface;
      g.font = "900 8px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("?", 0, -9.5);
      g.textBaseline = "alphabetic";
      g.restore();
      // Leuchten, damit man sie auf dem Handy sieht
      if (h === 0) {
        g.globalAlpha = 0.18 + 0.1 * Math.sin(now / 300 + c.id);
        g.fillStyle = p.fun[2];
        g.beginPath();
        g.arc(sx, sy - 7 * tv, 14 * tv, 0, TAU);
        g.fill();
        g.globalAlpha = 1;
      }
    }
  }

  private drawTank(
    id: string,
    f: TankFx,
    ang: number,
    hp: number,
    shield: number,
    alive: boolean,
    active: boolean,
    double: boolean,
    now: number,
    terrain: number[],
  ): void {
    const g = this.g;
    const p = this.pal;
    const s = this.scale();
    const tv = Math.max(s, 0.85); // Mindestgröße, damit Panzer auf dem Handy erkennbar sind
    const [sx, sy] = this.toScreen(f.x, f.y);
    if (sx < -60 || sx > this.cw + 60) return;
    // Neigung: klebt am Boden – an Wänden fast senkrecht (in der Luft gerade)
    const onGround = !f.fly && Math.abs(f.y - groundAt(terrain, f.x)) < 2;
    const tilt = onGround ? clamp(slopeAt(terrain, f.x), -1.35, 1.35) : 0;
    const col = alive ? this.hooks.colorOf(id) : p.muted;
    const r = -tilt; // Canvas dreht im Uhrzeigersinn

    // Turm-Mittelpunkt (gedreht mit dem Panzer)
    const tx = sx + 12 * tv * Math.sin(r);
    const ty = sy - 12 * tv * Math.cos(r);

    // Rohr (Weltwinkel, mit Rückstoß; Wracks lassen es hängen)
    const a = alive ? (ang * Math.PI) / 180 : ((ang > 90 ? 200 : -20) * Math.PI) / 180;
    const len = (15 - f.recoil * 5) * tv;
    g.strokeStyle = p.text;
    g.lineCap = "round";
    g.lineWidth = 5 * tv;
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(tx + Math.cos(a) * len, ty - Math.sin(a) * len);
    g.stroke();
    g.strokeStyle = col;
    g.lineWidth = 3 * tv;
    g.stroke();
    if (f.flash > 0) {
      g.globalAlpha = f.flash;
      g.fillStyle = p.fun[2];
      g.beginPath();
      g.arc(tx + Math.cos(a) * (len + 5 * tv), ty - Math.sin(a) * (len + 5 * tv), 7 * tv, 0, TAU);
      g.fill();
      g.globalAlpha = 1;
    }

    g.save();
    g.translate(sx, sy);
    g.rotate(r);
    g.scale(tv, tv);
    paintTank(g, p, col, this.hooks.styleOf(id), alive, now / 220 + f.x * 0.05);
    g.restore();

    if (!alive) return;

    // Schild-Blase
    if (shield > 0) {
      g.globalAlpha = 0.16 + 0.05 * Math.sin(now / 250);
      g.fillStyle = p.fun[4];
      g.beginPath();
      g.arc(tx, ty + 2 * tv, 23 * tv, 0, TAU);
      g.fill();
      g.globalAlpha = 0.8;
      g.strokeStyle = p.fun[4];
      g.lineWidth = 2;
      g.stroke();
      g.globalAlpha = 1;
    }

    // Name + Lebensbalken (bleibt waagerecht über dem Panzer)
    const label = (id === this.you ? "Du" : this.hooks.nameOf(id)) + (double ? " ✌️" : "");
    const ly = Math.min(sy, ty) - 36 * tv - 6;
    g.font = `${id === this.you ? 800 : 700} 11px system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const tw = Math.max(34, g.measureText(label).width + 12);
    g.fillStyle = p.glass;
    g.beginPath();
    g.roundRect(sx - tw / 2, ly - 9, tw, 18, 9);
    g.fill();
    g.strokeStyle = col;
    g.lineWidth = 1.5;
    g.globalAlpha = 0.8;
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = id === this.you ? col : p.text;
    g.fillText(label, sx, ly + 0.5);
    const bw = tw - 8;
    g.fillStyle = p.text;
    g.globalAlpha = 0.2;
    g.fillRect(sx - bw / 2, ly + 11, bw, 4);
    g.globalAlpha = 1;
    g.fillStyle = hp > 50 ? p.success : hp > 25 ? p.warning : p.danger;
    g.fillRect(sx - bw / 2, ly + 11, (bw * hp) / MAX_HP, 4);

    // Wer ist dran: hüpfender Pfeil
    if (active) {
      const bob = Math.sin(now / 180) * 3;
      const ay = ly - 16 + bob;
      g.fillStyle = col;
      g.strokeStyle = p.text;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(sx, ay + 7);
      g.lineTo(sx - 7, ay - 3);
      g.lineTo(sx + 7, ay - 3);
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.textBaseline = "alphabetic";
  }

  /** Blasse Bahn des eigenen letzten Schusses */
  private drawGhost(): void {
    if (!this.ghost || !this.aim.show || this.anim) return;
    const g = this.g;
    const pts = this.ghost;
    g.strokeStyle = this.pal.text;
    g.globalAlpha = 0.22;
    g.lineWidth = 2;
    g.setLineDash([5, 7]);
    g.beginPath();
    for (let i = 0; i < pts.length / 2; i++) {
      const [x, y] = this.toScreen(pts[i * 2], pts[i * 2 + 1]);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    g.setLineDash([]);
    // Einschlag markieren
    if (pts.length >= 2) {
      const [x, y] = this.toScreen(pts[pts.length - 2], pts[pts.length - 1]);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x - 5, y - 5);
      g.lineTo(x + 5, y + 5);
      g.moveTo(x + 5, y - 5);
      g.lineTo(x - 5, y + 5);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  private drawAim(terrain: number[]): void {
    const g = this.g;
    const p = this.pal;
    if (!this.aim.show || this.anim) return;
    const me = this.view!.tanks.find((t) => t.id === this.you);
    const f = this.fx.get(this.you);
    if (!me || !f) return;
    const pos = { x: f.x, y: f.y };
    const start = muzzle(pos, this.aim.angle);

    // Gummiband vom Finger
    if (this.drag) {
      const { x0, y0, x1, y1 } = this.drag;
      g.strokeStyle = p.text;
      g.globalAlpha = 0.35;
      g.lineWidth = 3;
      g.setLineDash([2, 6]);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 0.6;
      g.fillStyle = p.surface;
      g.beginPath();
      g.arc(x0, y0, 7, 0, TAU);
      g.fill();
      g.fillStyle = this.hooks.colorOf(this.you);
      g.beginPath();
      g.arc(x1, y1, 10, 0, TAU);
      g.fill();
      g.globalAlpha = 1;
    }

    if (this.aim.weapon === "laser") {
      const a = (this.aim.angle * Math.PI) / 180;
      const [sx, sy] = this.toScreen(start.x, start.y);
      const [ex, ey] = this.toScreen(start.x + Math.cos(a) * 1200, start.y + Math.sin(a) * 1200);
      g.strokeStyle = p.danger;
      g.globalAlpha = 0.5;
      g.lineWidth = 2;
      g.setLineDash([8, 6]);
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(ex, ey);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      return;
    }

    // Gepunktete Zielhilfe (Anfang der Flugbahn, ohne Wind)
    const pts = previewPath(terrain, start, this.aim.angle, this.aim.power, this.aim.weapon);
    const n = pts.length / 2;
    for (let i = 1; i < n; i++) {
      const [x, y] = this.toScreen(pts[i * 2], pts[i * 2 + 1]);
      const k = 1 - i / n;
      g.globalAlpha = 0.25 + 0.65 * k;
      g.fillStyle = p.surface;
      g.beginPath();
      g.arc(x, y, 3.6, 0, TAU);
      g.fill();
      g.fillStyle = p.text;
      g.beginPath();
      g.arc(x, y, 2.2, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  private drawProjectiles(anim: Anim, now: number): void {
    const g = this.g;
    const p = this.pal;
    const w = anim.shot.weapon;
    for (const pr of this.projectiles(anim)) {
      // Schweif
      const from = Math.max(0, pr.i - 10);
      g.lineCap = "round";
      for (let q = from; q < pr.i; q++) {
        const [ax, ay] = this.toScreen(pr.tr.pts[q * 2], pr.tr.pts[q * 2 + 1]);
        const [bx, by] =
          q + 1 <= pr.i ? this.toScreen(pr.tr.pts[q * 2 + 2], pr.tr.pts[q * 2 + 3]) : this.toScreen(pr.x, pr.y);
        g.globalAlpha = ((q - from + 1) / (pr.i - from + 1)) * 0.55;
        g.strokeStyle = w === "rakete" || w === "napalm" ? p.muted : p.fun[1];
        g.lineWidth = 3 + ((q - from) / 10) * 4;
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(bx, by);
        g.stroke();
      }
      g.globalAlpha = 1;
      const [sx, sy] = this.toScreen(pr.x, pr.y);
      if (sy < -4) {
        // Über dem Bildrand: Markierung
        g.fillStyle = p.danger;
        g.beginPath();
        g.moveTo(sx, 6);
        g.lineTo(sx - 7, 18);
        g.lineTo(sx + 7, 18);
        g.closePath();
        g.fill();
        continue;
      }
      const r = Math.max(5, 6 * Math.min(this.scale(), 1.6));
      const rot = Math.atan2(-pr.dy, pr.dx); // Bildschirm-Winkel der Flugrichtung
      g.save();
      g.translate(sx, sy);
      switch (w) {
        case "rakete":
        case "bagger": {
          g.rotate(rot);
          g.fillStyle = w === "rakete" ? p.surface : p.muted;
          g.strokeStyle = p.text;
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(r * 1.8, 0);
          g.lineTo(r * 0.6, -r * 0.6);
          g.lineTo(-r * 1.4, -r * 0.6);
          g.lineTo(-r * 1.4, r * 0.6);
          g.lineTo(r * 0.6, r * 0.6);
          g.closePath();
          g.fill();
          g.stroke();
          g.fillStyle = w === "rakete" ? p.fun[0] : p.fun[2];
          if (w === "rakete") {
            g.beginPath();
            g.moveTo(-r * 1.4, -r * 0.6);
            g.lineTo(-r * 2, -r * 1.1);
            g.lineTo(-r * 0.8, -r * 0.6);
            g.moveTo(-r * 1.4, r * 0.6);
            g.lineTo(-r * 2, r * 1.1);
            g.lineTo(-r * 0.8, r * 0.6);
            g.fill();
          } else {
            // Bohrkopf mit Rillen
            for (let k = 0; k < 3; k++) g.fillRect(-r * 0.6 + k * r * 0.55, -r * 0.6, r * 0.18, r * 1.2);
          }
          break;
        }
        case "huepfball": {
          g.rotate(now / 80);
          g.fillStyle = p.fun[1];
          g.beginPath();
          g.arc(0, 0, r * 1.15, 0, TAU);
          g.fill();
          g.strokeStyle = p.text;
          g.lineWidth = 1.2;
          g.stroke();
          g.beginPath();
          g.moveTo(-r * 1.15, 0);
          g.lineTo(r * 1.15, 0);
          g.moveTo(0, -r * 1.15);
          g.lineTo(0, r * 1.15);
          g.stroke();
          break;
        }
        case "atombombe": {
          g.rotate(rot);
          g.fillStyle = p.fun[3];
          g.strokeStyle = p.text;
          g.lineWidth = 1.5;
          g.beginPath();
          g.ellipse(0, 0, r * 2, r * 1.2, 0, 0, TAU);
          g.fill();
          g.stroke();
          g.fillStyle = p.text;
          g.beginPath();
          g.moveTo(-r * 1.8, 0);
          g.lineTo(-r * 2.8, -r * 1.2);
          g.lineTo(-r * 2.8, r * 1.2);
          g.closePath();
          g.fill();
          g.fillStyle = p.fun[2];
          g.beginPath();
          g.arc(r * 0.2, 0, r * 0.55, 0, TAU);
          g.fill();
          break;
        }
        default: {
          g.globalAlpha = 0.35;
          g.fillStyle = w === "napalm" ? p.fun[0] : p.fun[2];
          g.beginPath();
          g.arc(0, 0, r * 2.2, 0, TAU);
          g.fill();
          g.globalAlpha = 1;
          g.fillStyle = w === "konfetti" ? p.fun[5] : w === "napalm" ? p.fun[0] : p.text;
          g.beginPath();
          g.arc(0, 0, r, 0, TAU);
          g.fill();
          g.fillStyle = p.surface;
          g.beginPath();
          g.arc(-r * 0.35, -r * 0.35, r * 0.35, 0, TAU);
          g.fill();
        }
      }
      g.restore();
    }
  }

  private drawParticles(): void {
    const g = this.g;
    const s = this.scale();
    for (const pt of this.particles) {
      const k = Math.max(0, pt.life / pt.max);
      const [x, y] = this.toScreen(pt.x, pt.y);
      switch (pt.kind) {
        case "beam": {
          // Laserstrahl (vx/vy = Endpunkt)
          const [ex, ey] = this.toScreen(pt.vx, pt.vy);
          g.globalAlpha = k;
          g.lineCap = "round";
          g.strokeStyle = pt.color;
          g.lineWidth = 10 * k + 2;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(ex, ey);
          g.stroke();
          g.strokeStyle = this.pal.surface;
          g.lineWidth = 3 * k + 1;
          g.stroke();
          break;
        }
        case "flash":
          g.globalAlpha = k * 0.9;
          g.fillStyle = pt.color;
          g.beginPath();
          g.arc(x, y, pt.size * s * (1.2 - k * 0.4), 0, TAU);
          g.fill();
          break;
        case "ring":
          g.globalAlpha = k;
          g.strokeStyle = pt.color;
          g.lineWidth = 3;
          g.beginPath();
          g.arc(x, y, Math.max(4, pt.size * s * (1.6 - k)), 0, TAU);
          g.stroke();
          break;
        case "spark":
          g.globalAlpha = k;
          g.strokeStyle = pt.color;
          g.lineWidth = pt.size;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x - pt.vx * s * 0.03, y + pt.vy * s * 0.03);
          g.stroke();
          break;
        case "flame":
          g.globalAlpha = Math.min(1, k * 1.5) * 0.9;
          g.fillStyle = pt.color;
          g.beginPath();
          g.arc(x, y, Math.max(1, pt.size * Math.max(s, 0.7) * (0.5 + k * 0.5)), 0, TAU);
          g.fill();
          break;
        case "dirt":
        case "bit":
        case "star": {
          g.globalAlpha = Math.min(1, k * 2);
          g.fillStyle = pt.color;
          const sz = pt.size * Math.max(s, 0.7);
          g.save();
          g.translate(x, y);
          g.rotate(pt.rot);
          if (pt.kind === "star") {
            g.beginPath();
            for (let i = 0; i < 4; i++) {
              const a = (i / 4) * TAU;
              g.lineTo(Math.cos(a) * sz * 1.6, Math.sin(a) * sz * 1.6);
              g.lineTo(Math.cos(a + TAU / 8) * sz * 0.5, Math.sin(a + TAU / 8) * sz * 0.5);
            }
            g.fill();
          } else g.fillRect(-sz / 2, -sz / 2, sz, pt.kind === "bit" ? sz * 0.6 : sz);
          g.restore();
          break;
        }
        case "smoke":
          g.globalAlpha = k * 0.45;
          g.fillStyle = pt.color;
          g.beginPath();
          g.arc(x, y, pt.size * Math.max(s, 0.6), 0, TAU);
          g.fill();
          break;
      }
    }
    g.globalAlpha = 1;
  }

  private drawTexts(): void {
    const g = this.g;
    g.textAlign = "center";
    g.lineJoin = "round";
    for (const t of this.texts) {
      const life = t.big ? 2 : 1.4;
      const [x, y] = this.toScreen(t.x, t.y);
      const k = t.age / life;
      const pop = t.age < 0.15 ? 0.6 + (t.age / 0.15) * 0.6 : 1.2 - Math.min(0.2, (t.age - 0.15) * 0.4);
      g.font = t.big ? "900 15px system-ui, sans-serif" : "900 17px system-ui, sans-serif";
      g.save();
      g.translate(x, y - k * (t.big ? 24 : 34));
      g.scale(pop, pop);
      g.globalAlpha = 1 - k * k;
      g.strokeStyle = this.pal.surface;
      g.lineWidth = 4;
      g.strokeText(t.text, 0, 0);
      g.fillStyle = t.color;
      g.fillText(t.text, 0, 0);
      g.restore();
    }
    g.globalAlpha = 1;
  }

  private drawWind(): void {
    const w = this.view?.wind ?? 0;
    if (!w) return;
    const g = this.g;
    g.strokeStyle = this.pal.surface;
    g.lineCap = "round";
    g.lineWidth = 1.5;
    const len = 8 + Math.abs(w) * 3;
    for (const st of this.streaks) {
      const x = st.x * this.cw;
      const y = st.y * this.ch * 0.7;
      g.globalAlpha = 0.25 + 0.25 * st.k;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - Math.sign(w) * len * st.k, y);
      g.stroke();
    }
    g.globalAlpha = 1;
  }
}

/** Waffenname für Anzeigen */
export const weaponName = (id: WeaponId) => WEAPON_BY_ID[id].name;
export { tankCenterY };
