/**
 * „Alpine Rush“ – Fahrphysik (rein, feste Schritte von 1/60 s).
 * Läuft nur im Browser des Fahrers; tests/alpin.test.ts fährt damit jede Piste per Autopilot ab.
 */
import { clamp, lerp, OFF_LIMIT, START_D, type Obstacle, type Track } from "./track";

export const DT = 1 / 60;
const G_SLOPE = 9.81;
/** Beim Springen etwas mehr Schwerkraft als echt – fühlt sich knackiger an */
const G_AIR = 13.5;

export interface Input {
  /** −1 links … 1 rechts */
  steer: number;
  tuck: boolean;
  brake: boolean;
  /** genau einmal true pro Tastendruck */
  jump: boolean;
}

export type Ev =
  | { t: "gate"; i: number; combo: number }
  | { t: "miss"; i: number }
  | { t: "jump"; perfect: boolean }
  | { t: "land"; air: number; hard: number; perfect: boolean; style: number }
  | { t: "crash"; kind: Obstacle["kind"] }
  | { t: "snowman"; i: number }
  | { t: "bump" }
  | { t: "boost" }
  | { t: "finish"; time: number };

export interface Skier {
  x: number;
  d: number;
  y: number;
  /** Blickrichtung der Ski, 0 = talwärts, + = nach rechts */
  a: number;
  vx: number;
  vd: number;
  vy: number;
  /** geglättete Lenkung */
  st: number;
  air: boolean;
  airT: number;
  /** Nummer des Sprungs (wählt die Pose) */
  jumpNo: number;
  /** > 0 = Sturz läuft (Restzeit) */
  fall: number;
  /** unverwundbar nach Sturz */
  safe: number;
  /** Schub-Restzeit */
  boost: number;
  combo: number;
  maxCombo: number;
  passed: number;
  missed: number;
  falls: number;
  style: number;
  gate: number;
  t: number;
  finished: number | null;
  tuck: boolean;
  brake: boolean;
  /** seitliches Rutschen (m/s) – für Schneefontänen */
  slip: number;
  onIce: boolean;
  /** neben der Piste im Tiefschnee: 0…1 */
  deep: number;
  // intern
  lastJump: number;
  lastTuck: number;
  popUntil: number;
  obs: number;
}

export function newSkier(track: Track, lane = 0): Skier {
  const x = track.cx(START_D) + lane;
  return {
    x, d: START_D, y: track.height(x, START_D), a: 0, vx: 0, vd: 0, vy: 0, st: 0,
    air: false, airT: 0, jumpNo: 0, fall: 0, safe: 0, boost: 0, combo: 0, maxCombo: 0, passed: 0, missed: 0,
    falls: 0, style: 0, gate: 0, t: 0, finished: null, tuck: false, brake: false, slip: 0, onIce: false, deep: 0,
    lastJump: -9, lastTuck: -9, popUntil: -9, obs: 0,
  };
}

/** Startplatz nebeneinander: Sitz i von n */
export function laneOf(i: number, n: number): number {
  const gap = Math.min(3, 20 / Math.max(1, n));
  return (i - (n - 1) / 2) * gap;
}

export const speedOf = (s: Skier): number => Math.hypot(s.vx, s.vd);

export function step(track: Track, s: Skier, inp: Input, ev: Ev[]): void {
  const dt = DT;
  s.t += dt;
  const done = s.finished !== null;
  if (inp.tuck && !s.tuck) s.lastTuck = s.t;
  s.tuck = inp.tuck && s.fall <= 0 && !done;
  s.brake = (inp.brake || done) && s.fall <= 0;
  if (inp.jump) s.lastJump = s.t;
  s.safe = Math.max(0, s.safe - dt);
  s.boost = Math.max(0, s.boost - dt);

  const steer = s.fall > 0 || done ? 0 : clamp(inp.steer, -1, 1);
  s.st += (steer - s.st) * Math.min(1, dt * 11);

  const cx = track.cx(s.d);
  const kk = track.k(s.d);
  const w = track.half(s.d);
  const n = (s.x - cx) / kk;
  const off = Math.abs(n) - w;
  s.deep = clamp((off - 0.5) / 3, 0, 1);
  const pisteDir = Math.atan(track.slope(s.d));

  let v = speedOf(s);
  const g0 = track.ground(s.x, s.d);
  const r0 = track.rampAt(s.x, s.d);

  // ---------------------------------------------------------------- Lenken
  const agile = lerp(2.3, 1.45, clamp(v / 34, 0, 1)) * (s.tuck ? 0.62 : 1) * (s.air ? 0.45 : 1);
  s.a += s.st * agile * dt;
  // Loslassen → die Ski drehen sanft in den Pistenverlauf
  const calm = 1 - Math.min(1, Math.abs(s.st) * 1.6);
  s.a += (pisteDir - s.a) * calm * dt * (done ? 3 : s.air ? 0.4 : 1.5);
  s.a = clamp(s.a, pisteDir - 1.15, pisteDir + 1.15);
  s.a = clamp(s.a, -1.4, 1.4);

  const fx = Math.sin(s.a);
  const fd = Math.cos(s.a);

  if (s.fall > 0) {
    // ---------------------------------------------------------------- Sturz: ausrutschen, wieder aufstehen
    s.fall -= dt;
    const q = Math.exp(-dt * 1.7);
    s.vx *= q;
    s.vd *= q;
    // zurück Richtung Pistenmitte trudeln
    s.vx += clamp((cx - s.x) * 0.5, -5, 5) * dt;
    if (s.fall <= 0) {
      s.fall = 0;
      s.safe = 1.5;
      s.a = pisteDir;
      const go = Math.max(9, speedOf(s));
      s.vx = Math.sin(s.a) * go;
      s.vd = Math.cos(s.a) * go;
    }
  } else if (!s.air) {
    // ---------------------------------------------------------------- Auf Schnee
    let vf = s.vx * fx + s.vd * fd;
    let vs = s.vx * fd - s.vd * fx;
    s.onIce = track.ice.some((p) => Math.abs(p.d - s.d) < p.hl && Math.abs(p.x - s.x) < p.hw);
    const grip = s.onIce ? 1.1 : lerp(5.2, 3.6, clamp(v / 36, 0, 1));
    const rest = vs * Math.exp(-grip * dt);
    // Carven: ein Teil der Energie des Seitwärtsschwungs geht in Vortrieb über (nie mehr als da war)
    if (!s.brake) vf = Math.sqrt(vf * vf + 0.72 * (vs * vs - rest * rest));
    vs = rest;

    const e = 0.7;
    const grade = (track.ground(s.x, s.d) - track.ground(s.x + fx * e, s.d + fd * e)) / e;
    const flow = Math.min(s.combo, 12);
    const cd = (s.tuck ? 0.0022 : 0.0036) * (1 - flow * 0.016) + s.deep * 0.012;
    let acc = (G_SLOPE * 1.18 * grade) / Math.sqrt(1 + grade * grade);
    acc -= cd * vf * vf + 0.28 + s.deep * 1.6 + Math.max(0, vf - 42) * 0.8;
    if (v < 9 && !s.brake) acc += (9 - v) * 0.8; // Stockschub: nie steckenbleiben
    if (s.boost > 0) acc += 9;
    if (s.brake) acc -= done ? 9 : 11;
    vf = Math.max(done ? 0 : s.brake ? 3 : 0, vf + acc * dt);
    s.vx = fx * vf + fd * vs;
    s.vd = fd * vf - fx * vs;
    s.slip = vs;
  } else {
    s.airT += dt;
    s.slip = 0;
    s.onIce = false;
    // leicht steuerbar in der Luft
    s.vx += s.st * 5 * dt;
  }
  if (s.vd < 0.5 && !done && s.fall <= 0) s.vd = 0.5;

  // ---------------------------------------------------------------- Bewegen + Höhe
  const x1 = s.x + s.vx * dt;
  const d1 = s.d + s.vd * dt;
  const prevD = s.d;
  const prevX = s.x;
  s.x = x1;
  s.d = d1;
  const g1 = track.ground(x1, d1);
  const r1 = track.rampAt(x1, d1);
  const h1 = g1 + r1;
  // Steigrate des Bodens – seitlich auf eine Schanze rutschen ist eine Stufe und zählt nicht mit
  const vGround = (g1 - g0 + (r0 > 0 && r1 > 0 && Math.abs(r1 - r0) < 0.6 ? r1 - r0 : 0)) / dt;

  // Absprung per Taste
  const ramp = track.ramps.find((r) => prevD > r.d0 - 12 && prevD <= r.d1 && Math.abs(prevX - r.x) < r.hw);
  if (inp.jump && !s.air && s.fall <= 0 && !done) {
    if (ramp && ramp.d1 - prevD < Math.max(4, s.vd * 0.34)) s.popUntil = s.t + 0.6;
    else if (!ramp) {
      s.vy = Math.max(s.vy, vGround) + 4.6;
      s.y += 0.05;
      s.air = true;
      s.airT = 0;
      s.jumpNo++;
      ev.push({ t: "jump", perfect: false });
    }
  }

  if (s.air) {
    s.vy -= (G_AIR + s.airT * 9) * dt; // lange Flüge werden immer steiler – nie endlos in der Luft
    s.y += s.vy * dt;
    if (s.y <= h1) {
      const hard = vGround - s.vy;
      const air = s.airT;
      s.air = false;
      s.airT = 0;
      s.y = h1;
      s.vy = vGround;
      const perfect = air > 0.45 && s.fall <= 0 && s.t - Math.max(s.lastJump, s.lastTuck) < 0.32;
      let style = 0;
      if (air > 0.45 && s.fall <= 0 && !done) {
        style = Math.round((air * 220 + (perfect ? 150 : 0)) * (1 + Math.min(s.combo, 10) * 0.1));
        s.style += style;
        const push = perfect ? 3.6 : 0.6;
        const vv = Math.max(1, speedOf(s));
        s.vx *= 1 + push / vv;
        s.vd *= 1 + push / vv;
      }
      ev.push({ t: "land", air, hard, perfect, style });
    }
  } else {
    // Am Boden kleben, solange der Abstand klein ist – an Kanten abheben
    s.vy -= 24 * dt;
    s.y += s.vy * dt;
    if (s.y <= h1) {
      s.y = h1;
      s.vy = vGround;
    } else if (s.y - h1 > 0.22) {
      s.air = true;
      s.airT = 0;
      s.jumpNo++;
      const perfect = s.t < s.popUntil;
      if (perfect) {
        s.vy += 3;
        s.style += 100;
      }
      s.popUntil = -9;
      ev.push({ t: "jump", perfect });
    }
  }

  // ---------------------------------------------------------------- Ränder
  const cx1 = track.cx(s.d);
  const k1 = track.k(s.d);
  const n1 = (s.x - cx1) / k1;
  const w1 = track.half(s.d);
  const side = n1 < 0 ? -1 : 1;
  const over = Math.abs(n1) - w1;
  if (over > 0.9 && over < 3 && s.y - h1 < 1.6 && track.fenceAt(s.d, side)) {
    s.x = cx1 + side * (w1 + 0.9) * k1;
    const out = s.vx * side - Math.tan(pisteDir) * side * s.vd;
    if (out > 0) {
      s.vx -= out * 1.35 * side;
      s.a = lerp(s.a, pisteDir - side * 0.12, 0.5);
      if (out > 3) {
        s.vx *= 0.93;
        s.vd *= 0.93;
        ev.push({ t: "bump" });
      }
    }
  } else if (over > 2) {
    // Schneewall drückt zurück
    s.vx -= side * (over - 2) * 5.5 * dt;
    if (over > OFF_LIMIT) {
      s.x = cx1 + side * (w1 + OFF_LIMIT) * k1;
      if (s.vx * side > 0) s.vx *= 0.5;
    }
  }

  // ---------------------------------------------------------------- Boost-Streifen
  if (!s.air && s.fall <= 0) {
    for (const p of track.boosts) {
      if (Math.abs(p.d - s.d) < p.hl && Math.abs(p.x - s.x) < p.hw + 0.5) {
        if (s.boost < 0.5) ev.push({ t: "boost" });
        s.boost = 0.9;
      }
    }
  }

  // ---------------------------------------------------------------- Hindernisse
  const obs = track.obstacles;
  while (s.obs < obs.length && obs[s.obs]!.d < s.d - 5) s.obs++;
  if (s.safe <= 0 && s.fall <= 0 && !done) {
    for (let i = s.obs; i < obs.length && obs[i]!.d < s.d + 5; i++) {
      const o = obs[i]!;
      const dx = s.x - o.x;
      const dd = s.d - o.d;
      const rr = o.r + 0.38;
      if (dx * dx + dd * dd > rr * rr) continue;
      const tall = o.kind === "rock" ? 1.5 * o.scale : o.kind === "snowman" ? 1.7 * o.scale : 8;
      if (s.y - track.ground(o.x, o.d) > tall) continue;
      v = speedOf(s);
      if (o.kind === "snowman") {
        s.vx *= 0.72;
        s.vd *= 0.72;
        s.safe = 0.5;
        ev.push({ t: "snowman", i });
      } else {
        s.fall = 1.15;
        s.falls++;
        s.combo = 0;
        s.boost = 0;
        const keep = clamp(v * 0.3, 3, 9);
        const push = dx >= 0 ? 1 : -1;
        s.vd = keep;
        s.vx = push * 4;
        s.x = o.x + push * (rr + 0.1);
        if (!s.air) {
          s.air = true;
          s.airT = 0;
          s.vy = 3.4;
          s.y += 0.05;
        }
        ev.push({ t: "crash", kind: o.kind });
      }
      break;
    }
  }

  // ---------------------------------------------------------------- Tore
  while (s.gate < track.gates.length && s.d >= track.gates[s.gate]!.d) {
    const g = track.gates[s.gate]!;
    const f = (g.d - prevD) / Math.max(1e-6, s.d - prevD);
    const gx = lerp(prevX, s.x, clamp(f, 0, 1));
    if (Math.abs(gx - g.x) < g.hw + 0.15) {
      s.combo++;
      s.maxCombo = Math.max(s.maxCombo, s.combo);
      s.passed++;
      s.style += 20 + 5 * Math.min(s.combo, 16);
      const push = s.fall > 0 ? 0 : 0.5 + Math.min(s.combo, 10) * 0.08;
      const vv = Math.max(1, speedOf(s));
      s.vx *= 1 + push / vv;
      s.vd *= 1 + push / vv;
      ev.push({ t: "gate", i: s.gate, combo: s.combo });
    } else {
      s.combo = 0;
      s.missed++;
      ev.push({ t: "miss", i: s.gate });
    }
    s.gate++;
  }

  // ---------------------------------------------------------------- Ziel
  if (!done && s.d >= track.length) {
    s.finished = s.t - (s.d - track.length) / Math.max(1, s.vd);
    ev.push({ t: "finish", time: s.finished });
  }
}
