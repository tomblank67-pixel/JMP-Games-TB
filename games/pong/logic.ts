/**
 * „Vier-Eck-Pong“ – reine Physik (Ball, Schläger, Banden, Ecken, Bots).
 *
 * Läuft im Browser des Hosts (Echtzeit-Simulation) und bei Mitspielern zur Vorhersage.
 * Rein: kein DOM, keine Zeit, Zufall nur über einen übergebenen `rng`.
 *
 * Koordinaten: quadratisches Feld 0…SIZE, y wächst nach unten.
 * Jede Seite hat eine Tiefe d (Abstand vom Rand ins Feld hinein) und eine Achse u
 * (x bei Oben/Unten, y bei Links/Rechts), entlang der sich der Schläger bewegt.
 */
import { SIDES, type BotLevel, type Side, type Speed } from "./rules";

export const SIZE = 1000;
/** Kantenlänge der Eckblöcke */
export const CORNER = 110;
export const PAD_LEN = 160;
export const PAD_THICK = 18;
/** Abstand der Schläger-Mitte vom Rand */
export const PAD_INSET = 46;
/** Vorderkante des Schlägers (Tiefe) */
export const PAD_FACE = PAD_INSET + PAD_THICK / 2;
export const BALL_R = 13;
/** Dicke einer geschlossenen Bande */
export const WALL = 14;
/** Schläger-Tempo (Einheiten/s) */
export const PAD_SPEED = 950;
export const PAD_MIN = CORNER + PAD_LEN / 2;
export const PAD_MAX = SIZE - CORNER - PAD_LEN / 2;
/** Größter Abprallwinkel (Treffer am Schlägerrand) */
export const MAX_ANGLE = (60 * Math.PI) / 180;
/** Tempo-Zuwachs pro Schlägertreffer */
export const SPEED_GAIN = 1.05;
export const BALL_SPEED: Record<Speed, { start: number; max: number }> = {
  slow: { start: 360, max: 800 },
  normal: { start: 460, max: 1000 },
  fast: { start: 580, max: 1220 },
};
/** Ohne Schlägerberührung so lange (s) → Ball wird neu eingeworfen (Schutz gegen Endlos-Banden) */
export const STUCK_SECONDS = 14;

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface World {
  ball: Ball;
  /** Schläger-Mitte entlang der Achse */
  pads: Record<Side, number>;
  /** Schläger-Geschwindigkeit (für Effet und Darstellung) */
  padVel: Record<Side, number>;
  lastTouch: Side | null;
  /** Schlägertreffer im aktuellen Ballwechsel */
  hits: number;
  /** Sekunden seit der letzten Schlägerberührung */
  sinceTouch: number;
}

export type PadControl = { dir: number } | { target: number; speed?: number } | null;

export type GameEvent =
  | { k: "hit"; side: Side; x: number; y: number; speed: number }
  | { k: "wall"; x: number; y: number }
  | { k: "goal"; side: Side; by: Side | null; x: number; y: number };

export interface StepOptions {
  speed: Speed;
  /** Seiten mit Schläger (true) bzw. Bande (false) */
  active: Record<Side, boolean>;
  /** Zusätzliche Trefferfläche pro Seite (z. B. für Mitspieler mit Netz-Verzögerung) */
  tolerance?: Partial<Record<Side, number>>;
  /** Nur Banden/Ecken, keine Schläger, keine Tore (Vorhersage bei Mitspielern) */
  ghost?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function newWorld(): World {
  const mid = SIZE / 2;
  return {
    ball: { x: mid, y: mid, vx: 0, vy: 0 },
    pads: { bottom: mid, top: mid, left: mid, right: mid },
    padVel: { bottom: 0, top: 0, left: 0, right: 0 },
    lastTouch: null,
    hits: 0,
    sinceTouch: 0,
  };
}

// ------------------------------------------------------------------ Seiten-Geometrie

/** Tiefe (Abstand vom Rand), Achsen-Koordinate und Geschwindigkeit ins Feld hinein. */
export function local(b: Ball, side: Side): { d: number; u: number; vn: number; vu: number } {
  switch (side) {
    case "bottom":
      return { d: SIZE - b.y, u: b.x, vn: -b.vy, vu: b.vx };
    case "top":
      return { d: b.y, u: b.x, vn: b.vy, vu: b.vx };
    case "left":
      return { d: b.x, u: b.y, vn: b.vx, vu: b.vy };
    case "right":
      return { d: SIZE - b.x, u: b.y, vn: -b.vx, vu: b.vy };
  }
}

function setLocal(b: Ball, side: Side, d: number, vn: number, vu: number): void {
  switch (side) {
    case "bottom":
      b.y = SIZE - d;
      b.vy = -vn;
      b.vx = vu;
      return;
    case "top":
      b.y = d;
      b.vy = vn;
      b.vx = vu;
      return;
    case "left":
      b.x = d;
      b.vx = vn;
      b.vy = vu;
      return;
    case "right":
      b.x = SIZE - d;
      b.vx = -vn;
      b.vy = vu;
      return;
  }
}

/** Weltposition eines Punktes auf der Seite (Tiefe d, Achse u). */
export function sidePoint(side: Side, d: number, u: number): { x: number; y: number } {
  switch (side) {
    case "bottom":
      return { x: u, y: SIZE - d };
    case "top":
      return { x: u, y: d };
    case "left":
      return { x: d, y: u };
    case "right":
      return { x: SIZE - d, y: u };
  }
}

/** Achse eines Schlägers: x (Oben/Unten) oder y (Links/Rechts). */
export function axisOf(side: Side): "x" | "y" {
  return side === "bottom" || side === "top" ? "x" : "y";
}

// ------------------------------------------------------------------ Schläger

export function movePad(w: World, side: Side, ctrl: PadControl, dt: number): void {
  const before = w.pads[side];
  let pos = before;
  if (ctrl && "dir" in ctrl) {
    pos += clamp(ctrl.dir, -1, 1) * PAD_SPEED * dt;
  } else if (ctrl && "target" in ctrl) {
    const max = (ctrl.speed ?? PAD_SPEED) * dt;
    pos += clamp(ctrl.target - pos, -max, max);
  }
  w.pads[side] = clamp(pos, PAD_MIN, PAD_MAX);
  // Geglättete Geschwindigkeit (für Effet)
  const v = dt > 0 ? (w.pads[side] - before) / dt : 0;
  w.padVel[side] = w.padVel[side] * 0.6 + v * 0.4;
}

// ------------------------------------------------------------------ Ball

/** Anstoß: Ball in die Mitte, Richtung `target` mit leicht schrägem Winkel. */
export function serve(w: World, target: Side, speed: Speed, rng: () => number): void {
  const mid = SIZE / 2;
  const s = BALL_SPEED[speed].start;
  const angle = (0.12 + rng() * 0.3) * (rng() < 0.5 ? -1 : 1);
  w.ball = { x: mid, y: mid, vx: 0, vy: 0 };
  // Richtung zum Ziel = gegen dessen „ins Feld“-Normale
  setLocal(w.ball, target, mid, -s * Math.cos(angle), s * Math.sin(angle));
  w.ball.x = mid;
  w.ball.y = mid;
  w.lastTouch = null;
  w.hits = 0;
  w.sinceTouch = 0;
}

export function ballSpeed(b: Ball): number {
  return Math.hypot(b.vx, b.vy);
}

/** Ecken-Blöcke als Rechtecke [x0, y0, x1, y1] */
const CORNERS: [number, number, number, number][] = [
  [0, 0, CORNER, CORNER],
  [SIZE - CORNER, 0, SIZE, CORNER],
  [0, SIZE - CORNER, CORNER, SIZE],
  [SIZE - CORNER, SIZE - CORNER, SIZE, SIZE],
];

/** Kreis gegen Rechteck: rausschieben und an der Kontakt-Normalen spiegeln. */
function collideBox(b: Ball, [x0, y0, x1, y1]: [number, number, number, number]): boolean {
  const cx = clamp(b.x, x0, x1);
  const cy = clamp(b.y, y0, y1);
  let nx = b.x - cx;
  let ny = b.y - cy;
  let dist = Math.hypot(nx, ny);
  if (dist >= BALL_R) return false;
  if (dist < 1e-6) {
    // Mittelpunkt im Block (sollte nicht vorkommen): zur Feldmitte hin raus
    nx = SIZE / 2 - b.x;
    ny = SIZE / 2 - b.y;
    dist = Math.hypot(nx, ny) || 1;
  }
  nx /= dist;
  ny /= dist;
  const dot = b.vx * nx + b.vy * ny;
  if (dot < 0) {
    b.vx -= 2 * dot * nx;
    b.vy -= 2 * dot * ny;
  }
  b.x = cx + nx * BALL_R;
  b.y = cy + ny * BALL_R;
  return true;
}

/**
 * Verhindert Endlos-Flüge zwischen zwei Banden: Liegen sich zwei Banden gegenüber,
 * braucht der Ball genug Tempo in Richtung der Schläger.
 */
function keepPlayable(b: Ball, active: Record<Side, boolean>): void {
  const s = ballSpeed(b);
  if (s < 1) return;
  const MIN = 0.3;
  if (!active.left && !active.right && Math.abs(b.vy) < MIN * s) {
    const sign = b.vy !== 0 ? Math.sign(b.vy) : b.y < SIZE / 2 ? 1 : -1;
    b.vy = sign * MIN * s;
    b.vx = Math.sign(b.vx || 1) * Math.sqrt(s * s - b.vy * b.vy);
  }
  if (!active.top && !active.bottom && Math.abs(b.vx) < MIN * s) {
    const sign = b.vx !== 0 ? Math.sign(b.vx) : b.x < SIZE / 2 ? 1 : -1;
    b.vx = sign * MIN * s;
    b.vy = Math.sign(b.vy || 1) * Math.sqrt(s * s - b.vx * b.vx);
  }
}

/**
 * Ball um `dt` Sekunden weiterbewegen (in kleinen Teilschritten).
 * Liefert Ereignisse; nach einem Tor (`goal`) steht der Ball still.
 */
export function stepBall(w: World, dt: number, opt: StepOptions): GameEvent[] {
  const events: GameEvent[] = [];
  const b = w.ball;
  const speed = ballSpeed(b);
  if (speed < 1 || dt <= 0) return events;
  w.sinceTouch += dt;
  const steps = Math.max(1, Math.ceil((speed * dt) / 5));
  const h = dt / steps;
  const max = BALL_SPEED[opt.speed].max;

  for (let i = 0; i < steps; i++) {
    const prev = { ...b };
    b.x += b.vx * h;
    b.y += b.vy * h;
    let bounced = false;

    for (const side of SIDES) {
      const p = local(b, side);
      if (p.vn >= 0) continue; // fliegt von dieser Seite weg
      if (!opt.active[side]) {
        // Geschlossene Bande
        if (p.d - BALL_R < WALL) {
          setLocal(b, side, WALL + BALL_R, -p.vn, p.vu);
          events.push({ k: "wall", x: b.x, y: b.y });
          bounced = true;
        }
        continue;
      }
      if (opt.ghost) continue;
      const before = local(prev, side);
      // Schläger: Ball kreuzt die Vorderkante
      if (before.d - BALL_R >= PAD_FACE - 3 && p.d - BALL_R < PAD_FACE) {
        const reach = PAD_LEN / 2 + BALL_R * 0.7 + (opt.tolerance?.[side] ?? 0);
        const off = p.u - w.pads[side];
        if (Math.abs(off) <= reach) {
          const s = Math.min(Math.hypot(p.vn, p.vu) * SPEED_GAIN, max);
          // Mitte → gerade zurück, Rand → steiler Winkel; Schlägerbewegung gibt etwas Effet
          const spin = clamp(w.padVel[side] / PAD_SPEED, -1, 1) * 0.14;
          const angle = clamp((off / reach) * MAX_ANGLE + spin, -MAX_ANGLE, MAX_ANGLE);
          setLocal(b, side, PAD_FACE + BALL_R, s * Math.cos(angle), s * Math.sin(angle));
          w.lastTouch = side;
          w.hits++;
          w.sinceTouch = 0;
          events.push({ k: "hit", side, x: b.x, y: b.y, speed: s });
          bounced = true;
          continue;
        }
      }
      // Tor: Ball ganz hinter dem Rand
      if (p.d < -BALL_R) {
        events.push({ k: "goal", side, by: w.lastTouch, x: b.x, y: b.y });
        b.vx = 0;
        b.vy = 0;
        return events;
      }
    }

    for (const box of CORNERS) {
      if (collideBox(b, box)) {
        events.push({ k: "wall", x: b.x, y: b.y });
        bounced = true;
      }
    }
    if (bounced) keepPlayable(b, opt.active);
  }
  return events;
}

// ------------------------------------------------------------------ Bots

export const BOT: Record<BotLevel, { noise: number; speed: number; sight: number }> = {
  easy: { noise: 112, speed: 0.55, sight: 560 },
  normal: { noise: 100, speed: 0.72, sight: 760 },
  hard: { noise: 60, speed: 0.95, sight: SIZE },
};

/** Koordinate an den Rändern [lo, hi] spiegeln (Vorhersage mit Banden-Abprall). */
function fold(v: number, lo: number, hi: number): number {
  const span = hi - lo;
  let t = (v - lo) % (2 * span);
  if (t < 0) t += 2 * span;
  return lo + (t <= span ? t : 2 * span - t);
}

/**
 * Wohin will der Bot seinen Schläger bewegen?
 * `noise` ∈ [-1, 1] – pro Ballwechsel neu gewürfelt (so trifft der Bot mal Mitte, mal Rand, mal daneben).
 */
export function botControl(w: World, side: Side, level: BotLevel, noise: number): PadControl {
  const cfg = BOT[level];
  const p = local(w.ball, side);
  const speed = PAD_SPEED * cfg.speed;
  if (p.vn >= 0 || p.d > cfg.sight) {
    // Ball fliegt weg: gemütlich zur Mitte
    return { target: SIZE / 2, speed: speed * 0.45 };
  }
  const t = (p.d - BALL_R - PAD_FACE) / -p.vn;
  const u = fold(p.u + p.vu * Math.max(0, t), BALL_R, SIZE - BALL_R);
  return { target: u + noise * cfg.noise, speed };
}
