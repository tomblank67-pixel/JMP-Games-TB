/**
 * Vier-Eck-Pong – Zeichnen auf dem Canvas: Spielfeld, Banden, Schläger, Ball mit Schweif,
 * Funken, Wackeln bei Toren, Countdown. Farben nur aus den CSS-Variablen.
 */
import { BALL_R, CORNER, PAD_INSET, PAD_LEN, PAD_THICK, SIZE, WALL, sidePoint, type World } from "./logic";
import { SIDES, type Side } from "./rules";

/** Farbe pro Seite (CSS-Variable) */
export const SIDE_VAR: Record<Side, string> = {
  bottom: "--fun-5",
  top: "--fun-1",
  left: "--fun-4",
  right: "--fun-6",
};

/** Reihenfolge im Uhrzeigersinn – für Drehung der Ansicht */
const CW: Side[] = ["top", "right", "bottom", "left"];

/** Auf welcher Bildschirm-Seite erscheint `side`, wenn das Feld um k×90° gedreht ist? */
export function screenSide(side: Side, k: number): Side {
  return CW[(CW.indexOf(side) + k) % 4];
}

/** Drehung so, dass `side` unten erscheint */
export function rotationFor(side: Side): number {
  return (CW.indexOf("bottom") - CW.indexOf(side) + 4) % 4;
}

/** Vektor um k×90° im Uhrzeigersinn drehen (y nach unten) */
export function rot(x: number, y: number, k: number): [number, number] {
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) [x, y] = [-y, x];
  return [x, y];
}

export interface SideInfo {
  /** pad = Schläger, wall = Bande, out = ausgeschieden (wird Bande) */
  state: "pad" | "wall" | "out";
  label: string;
  /** z. B. "❤❤❤" oder "4" */
  score: string;
  you: boolean;
}

export interface Frame {
  world: World;
  sides: Record<Side, SideInfo>;
  /** Drehung der Ansicht in Vierteln (Uhrzeigersinn) */
  k: number;
  /** Countdown-Zahl oder null */
  countdown: number | null;
  /** Großer Text in der Mitte (z. B. „Pause“) */
  banner: string | null;
  /** Ball zeichnen? */
  showBall: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  r: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Beliebige CSS-Farbe → rgba() mit Transparenz */
const norm = document.createElement("canvas").getContext("2d")!;
export function alpha(color: string, a: number): string {
  norm.fillStyle = "#000";
  norm.fillStyle = color;
  const c = String(norm.fillStyle);
  if (c.startsWith("#") && c.length === 7) {
    const n = parseInt(c.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) {
    const [r, g, b] = m[1].split(",").map((v) => v.trim());
    return `rgba(${r},${g},${b},${a})`;
  }
  return c;
}

/** Rand für den Leuchtschein (Feld-Einheiten) */
const GLOW_PAD = 70;

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private px = 300;
  private dpr = 1;
  private colors: Record<string, string> = {};
  private trail: { x: number; y: number }[] = [];
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private flash: Partial<Record<Side, number>> = {};
  private padPulse: Partial<Record<Side, number>> = {};
  private shakeAmp = 0;
  private last = 0;
  /** Fertig gezeichnetes Spielfeld (ohne Schläger/Ball) – ändert sich nur selten */
  private field: HTMLCanvasElement | null = null;
  private fieldKey = "";
  private colorRev = 0;
  /** Fertige Leucht-Bilder (shadowBlur pro Bild ist sehr teuer) */
  private glows = new Map<string, HTMLCanvasElement>();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    this.readColors();
  }

  readColors(): void {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string) => cs.getPropertyValue(n).trim() || "gray";
    for (const n of [
      "--bg",
      "--surface",
      "--surface-2",
      "--border",
      "--text",
      "--muted",
      "--fun-1",
      "--fun-2",
      "--fun-3",
      "--fun-4",
      "--fun-5",
      "--fun-6",
      "--tint-base",
      "--heading-glow",
      "--font",
    ]) {
      this.colors[n] = v(n);
    }
    this.colorRev++;
    this.glows.clear();
  }

  color(side: Side): string {
    return this.colors[SIDE_VAR[side]];
  }

  /** Laufen noch Effekte (Funken, Texte, Wackeln …)? */
  get busy(): boolean {
    return (
      this.particles.length > 0 ||
      this.texts.length > 0 ||
      this.shakeAmp > 0 ||
      SIDES.some((s) => (this.flash[s] ?? 0) > 0 || (this.padPulse[s] ?? 0) > 0)
    );
  }

  resize(cssPx: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.max(120, Math.floor(cssPx));
    if (dpr === this.dpr && px === this.px && this.canvas.width === Math.round(px * dpr)) return;
    this.dpr = dpr;
    this.px = px;
    this.canvas.width = Math.round(this.px * this.dpr);
    this.canvas.height = Math.round(this.px * this.dpr);
  }

  // ---------------------------------------------------------------- Effekte

  hit(side: Side, x: number, y: number): void {
    this.padPulse[side] = 1;
    this.burst(x, y, this.color(side), 14);
  }

  wall(x: number, y: number): void {
    this.burst(x, y, this.colors["--muted"], 5);
  }

  goal(side: Side, x: number, y: number, text: string): void {
    this.flash[side] = 1;
    this.shakeAmp = reduced() ? 0 : 14;
    this.burst(x, y, this.color(side), 30);
    const p = sidePoint(side, 150, Math.max(CORNER + 60, Math.min(SIZE - CORNER - 60, side === "bottom" || side === "top" ? x : y)));
    this.texts.push({ x: p.x, y: p.y, text, color: this.color(side), life: 1.4 });
  }

  private burst(x: number, y: number, color: string, n: number): void {
    if (reduced()) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 120 + Math.random() * 380;
      const max = 0.35 + Math.random() * 0.45;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: max, max, color, r: 3 + Math.random() * 5 });
    }
    if (this.particles.length > 300) this.particles.splice(0, this.particles.length - 300);
  }

  /** Neuer Ballwechsel: Schweif löschen */
  resetTrail(): void {
    this.trail = [];
  }

  // ---------------------------------------------------------------- Zeichnen

  draw(f: Frame, now: number): void {
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    const c = this.ctx;
    const scale = (this.px * this.dpr) / SIZE;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Wackeln
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 40);
    const sx = (Math.random() - 0.5) * this.shakeAmp;
    const sy = (Math.random() - 0.5) * this.shakeAmp;

    c.setTransform(scale, 0, 0, scale, sx * scale, sy * scale);
    c.translate(SIZE / 2, SIZE / 2);
    c.rotate((f.k * Math.PI) / 2);
    c.translate(-SIZE / 2, -SIZE / 2);

    if (SIDES.some((s) => (this.flash[s] ?? 0) > 0)) this.drawField(this.ctx, f, dt); // Tor: Seite blitzt auf
    else c.drawImage(this.cachedField(f), 0, 0, SIZE, SIZE);
    this.drawPads(f, dt);
    if (f.showBall) this.drawBall(f.world);
    else this.trail = [];
    this.drawParticles(dt);

    // Texte unrotiert (Bildschirmkoordinaten in Feld-Einheiten)
    c.setTransform(scale, 0, 0, scale, sx * scale, sy * scale);
    this.drawLabels(f);
    this.drawFloats(f, dt);
    if (f.countdown !== null) this.bigText(String(f.countdown), 260, true);
    else if (f.banner) this.bigText(f.banner, 110, false);
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number, c = this.ctx): void {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
  }

  private cachedField(f: Frame): HTMLCanvasElement {
    const size = this.canvas.width;
    const key = [size, this.colorRev, ...SIDES.map((s) => f.sides[s].state)].join();
    if (!this.field || key !== this.fieldKey) {
      this.field ??= document.createElement("canvas");
      this.field.width = this.field.height = size;
      const g = this.field.getContext("2d")!;
      g.scale(size / SIZE, size / SIZE);
      this.drawField(g, f, 0);
      this.fieldKey = key;
    }
    return this.field;
  }

  /** Weicher Leuchtrand um ein abgerundetes Rechteck (w×h, Feld-Einheiten), einmal gezeichnet und gemerkt */
  private glow(w: number, h: number, r: number, color: string, blur: number): HTMLCanvasElement {
    const k = (this.px * this.dpr) / SIZE;
    const key = [w, h, color, k].join();
    let cv = this.glows.get(key);
    if (!cv) {
      cv = document.createElement("canvas");
      cv.width = Math.ceil((w + GLOW_PAD * 2) * k);
      cv.height = Math.ceil((h + GLOW_PAD * 2) * k);
      const g = cv.getContext("2d")!;
      g.scale(cv.width / (w + GLOW_PAD * 2), cv.height / (h + GLOW_PAD * 2));
      g.shadowColor = color;
      g.shadowBlur = blur;
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(GLOW_PAD, GLOW_PAD, w, h, r);
      g.fill();
      if (this.glows.size > 24) this.glows.clear();
      this.glows.set(key, cv);
    }
    return cv;
  }

  private drawField(c: CanvasRenderingContext2D, f: Frame, dt: number): void {
    const col = this.colors;
    // Grund
    this.roundRect(0, 0, SIZE, SIZE, 46, c);
    c.fillStyle = col["--bg"];
    c.fill();
    c.save();
    c.clip();

    // Seiten-Zonen in Spielerfarbe (Verlauf zur Mitte)
    for (const side of SIDES) {
      const info = f.sides[side];
      const p0 = sidePoint(side, 0, SIZE / 2);
      const p1 = sidePoint(side, 330, SIZE / 2);
      const g = c.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
      const base = info.state === "pad" ? this.color(side) : col["--muted"];
      const fl = this.flash[side] ?? 0;
      const a = info.state === "pad" ? 0.2 + fl * 0.45 : 0.08;
      g.addColorStop(0, alpha(base, a));
      g.addColorStop(1, alpha(base, 0));
      c.fillStyle = g;
      // Dreieck von der Kante zur Mitte
      const a1 = sidePoint(side, 0, 0);
      const a2 = sidePoint(side, 0, SIZE);
      c.beginPath();
      c.moveTo(a1.x, a1.y);
      c.lineTo(a2.x, a2.y);
      c.lineTo(SIZE / 2, SIZE / 2);
      c.closePath();
      c.fill();
      if (fl > 0) this.flash[side] = Math.max(0, fl - dt * 1.6);
    }

    // Diagonalen + Mittelkreis
    c.strokeStyle = alpha(col["--border"], 0.9);
    c.lineWidth = 4;
    c.setLineDash([18, 18]);
    c.beginPath();
    c.moveTo(CORNER, CORNER);
    c.lineTo(SIZE - CORNER, SIZE - CORNER);
    c.moveTo(SIZE - CORNER, CORNER);
    c.lineTo(CORNER, SIZE - CORNER);
    c.stroke();
    c.setLineDash([]);
    c.lineWidth = 6;
    c.beginPath();
    c.arc(SIZE / 2, SIZE / 2, 95, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = col["--border"];
    c.beginPath();
    c.arc(SIZE / 2, SIZE / 2, 10, 0, Math.PI * 2);
    c.fill();

    // Grundlinien bzw. Banden
    for (const side of SIDES) {
      const info = f.sides[side];
      if (info.state === "pad") {
        // gestrichelte Grundlinie (hier fällt der Ball raus)
        const a1 = sidePoint(side, 6, CORNER);
        const a2 = sidePoint(side, 6, SIZE - CORNER);
        c.strokeStyle = alpha(this.color(side), 0.75);
        c.lineWidth = 6;
        c.setLineDash([22, 14]);
        c.beginPath();
        c.moveTo(a1.x, a1.y);
        c.lineTo(a2.x, a2.y);
        c.stroke();
        c.setLineDash([]);
      } else {
        this.drawWall(c, side, info.state === "out");
      }
    }
    c.restore();

    // Eckblöcke
    for (const [x, y] of [
      [0, 0],
      [SIZE - CORNER, 0],
      [0, SIZE - CORNER],
      [SIZE - CORNER, SIZE - CORNER],
    ]) {
      this.roundRect(x + 4, y + 4, CORNER - 8, CORNER - 8, 22, c);
      c.fillStyle = col["--surface-2"];
      c.fill();
      c.lineWidth = 5;
      c.strokeStyle = col["--border"];
      c.stroke();
      // kleiner Glanzpunkt
      c.fillStyle = alpha(col["--tint-base"], 0.6);
      c.beginPath();
      c.arc(x + CORNER / 2, y + CORNER / 2, 12, 0, Math.PI * 2);
      c.fill();
    }

    // Rahmen
    this.roundRect(2, 2, SIZE - 4, SIZE - 4, 44, c);
    c.lineWidth = 4;
    c.strokeStyle = col["--border"];
    c.stroke();
  }

  private drawWall(c: CanvasRenderingContext2D, side: Side, out: boolean): void {
    const col = this.colors;
    const a = sidePoint(side, 0, 0);
    const b = sidePoint(side, WALL + 8, SIZE);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x);
    const h = Math.abs(a.y - b.y);
    c.fillStyle = out ? alpha(this.color(side), 0.55) : col["--muted"];
    c.fillRect(x, y, w, h);
    // Streifen
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.strokeStyle = alpha(col["--tint-base"], 0.35);
    c.lineWidth = 9;
    for (let i = -SIZE; i < SIZE * 2; i += 34) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i + SIZE, SIZE);
      c.stroke();
    }
    c.restore();
  }

  private drawPads(f: Frame, dt: number): void {
    const c = this.ctx;
    for (const side of SIDES) {
      const info = f.sides[side];
      if (info.state !== "pad") continue;
      const pulse = this.padPulse[side] ?? 0;
      if (pulse > 0) this.padPulse[side] = Math.max(0, pulse - dt * 4);
      const len = PAD_LEN * (1 + pulse * 0.08);
      const thick = PAD_THICK * (1 + pulse * 0.3);
      const center = sidePoint(side, PAD_INSET, f.world.pads[side]);
      const horiz = side === "bottom" || side === "top";
      const w = horiz ? len : thick;
      const h = horiz ? thick : len;
      const color = this.color(side);
      // Schein in Ruhegröße; beim Treffer wird er mit dem Schläger größer
      const gw = horiz ? PAD_LEN : PAD_THICK;
      const gh = horiz ? PAD_THICK : PAD_LEN;
      const gs = 1 + pulse * 0.25;
      const pw = gw + GLOW_PAD * 2 * gs;
      const ph = gh + GLOW_PAD * 2 * gs;
      c.drawImage(this.glow(gw, gh, PAD_THICK / 2, alpha(color, 0.7), 18), center.x - pw / 2, center.y - ph / 2, pw, ph);
      this.roundRect(center.x - w / 2, center.y - h / 2, w, h, thick / 2);
      c.fillStyle = color;
      c.fill();
      // Glanzlinie
      c.fillStyle = alpha(this.colors["--tint-base"], 0.45);
      if (horiz) this.roundRect(center.x - w / 2 + 12, center.y - h / 2 + 3, w - 24, 4, 2);
      else this.roundRect(center.x - w / 2 + 3, center.y - h / 2 + 12, 4, h - 24, 2);
      c.fill();
      // „Du“-Markierung: kleiner Punkt hinter dem Schläger
      if (info.you) {
        const m = sidePoint(side, 16, f.world.pads[side]);
        c.fillStyle = color;
        c.beginPath();
        c.arc(m.x, m.y, 7, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  private drawBall(w: World): void {
    const c = this.ctx;
    const b = w.ball;
    this.trail.push({ x: b.x, y: b.y });
    if (this.trail.length > 14) this.trail.shift();
    const touch = w.lastTouch ? this.color(w.lastTouch) : this.colors["--fun-2"];
    // Schweif in der Farbe des letzten Schlägers
    if (!reduced()) {
      this.trail.forEach((p, i) => {
        const t = (i + 1) / this.trail.length;
        c.fillStyle = alpha(touch, t * 0.35);
        c.beginPath();
        c.arc(p.x, p.y, BALL_R * (0.35 + t * 0.6), 0, Math.PI * 2);
        c.fill();
      });
    }
    const d = (BALL_R + GLOW_PAD) * 2;
    c.drawImage(this.glow(BALL_R * 2, BALL_R * 2, BALL_R, alpha(touch, 0.8), 24), b.x - d / 2, b.y - d / 2, d, d);
    c.fillStyle = this.colors["--fun-3"];
    c.beginPath();
    c.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = touch;
    c.stroke();
    c.fillStyle = alpha(this.colors["--tint-base"], 0.85);
    c.beginPath();
    c.arc(b.x - 4, b.y - 4, 4, 0, Math.PI * 2);
    c.fill();
  }

  private drawParticles(dt: number): void {
    const c = this.ctx;
    this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      c.globalAlpha = Math.max(0, p.life / p.max);
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  /** Welt-Punkt → Bildschirm-Punkt (gedreht, in Feld-Einheiten) */
  private toScreen(x: number, y: number, k: number): { x: number; y: number } {
    const [rx, ry] = rot(x - SIZE / 2, y - SIZE / 2, k);
    return { x: rx + SIZE / 2, y: ry + SIZE / 2 };
  }

  private drawLabels(f: Frame): void {
    const c = this.ctx;
    const font = this.colors["--font"];
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const side of SIDES) {
      const info = f.sides[side];
      if (info.state === "wall") continue;
      const sp = sidePoint(side, 150, SIZE / 2);
      const p = this.toScreen(sp.x, sp.y, f.k);
      c.font = `700 34px ${font}`;
      c.fillStyle = alpha(info.state === "out" ? this.colors["--muted"] : this.color(side), 0.9);
      c.fillText(info.label, p.x, p.y - 20);
      c.font = `600 30px ${font}`;
      c.fillStyle = alpha(this.colors["--text"], info.state === "out" ? 0.4 : 0.7);
      c.fillText(info.score, p.x, p.y + 20);
    }
  }

  private drawFloats(f: Frame, dt: number): void {
    const c = this.ctx;
    this.texts = this.texts.filter((t) => (t.life -= dt) > 0);
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const t of this.texts) {
      const p = this.toScreen(t.x, t.y, f.k);
      const a = Math.min(1, t.life / 0.5);
      c.font = `800 ${56 + (1.4 - t.life) * 20}px ${this.colors["--font"]}`;
      c.lineWidth = 10;
      c.strokeStyle = alpha(this.colors["--heading-glow"], a);
      c.strokeText(t.text, p.x, p.y - (1.4 - t.life) * 60);
      c.fillStyle = alpha(t.color, a);
      c.fillText(t.text, p.x, p.y - (1.4 - t.life) * 60);
    }
  }

  private bigText(text: string, size: number, pop: boolean): void {
    const c = this.ctx;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `900 ${size}px ${this.colors["--font"]}`;
    c.lineWidth = size / 8;
    c.strokeStyle = this.colors["--heading-glow"];
    c.strokeText(text, SIZE / 2, SIZE / 2);
    c.fillStyle = pop ? this.colors["--fun-2"] : this.colors["--text"];
    c.fillText(text, SIZE / 2, SIZE / 2);
  }
}
