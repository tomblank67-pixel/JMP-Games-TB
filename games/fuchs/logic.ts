/**
 * „Fuchs im Anflug“ – Flugbahn, Wippen-Timing und Bots. Rein (kein DOM, keine Zeit, kein Math.random):
 * Server UND Browser rechnen mit genau diesem Code.
 *
 * Idee: Der Flug besteht aus Abschnitten (`Seg`). Jeder Abschnitt steht beim Entstehen komplett fest:
 * wohin er führt (`target`), wann der Fuchs dort ankommt (`T`) und was ein Bot dort tut (`botAt`).
 * Wo das Flugzeug gerade ist, ist damit eine reine Funktion der Serverzeit (`pose`) – es müssen
 * keine Positionen verschickt werden. Nur Tastendrücke von Menschen kommen von außen (`press`).
 * „Zufall“ kommt aus `seed` + Abschnittsnummer, deshalb sagt jeder Browser dasselbe voraus wie der Server.
 *
 * Winkel werden in „Stationen“ gemessen: 0…4 = einmal rundherum, Station k liegt bei k.
 */

export const SEATS = 4;
export const HENS = 3;
/** So viele perfekte Treffer (Goldeier) bringen ein Huhn zurück */
export const EGGS = 3;

/** Zeitfenster rund um die Ankunft T (ms): Drücken zwischen T-EARLY und T+LATE erwischt den Flieger */
export const EARLY = 230;
export const LATE = 80;
/** Bester Zeitpunkt relativ zu T und halbe Breite für „perfekt“ bzw. „gut“ */
export const IDEAL = -50;
export const PERFECT = 38;
export const GOOD = 95;
/** Wippe ist nach dem Drücken so lange gesperrt (gegen Dauerklopfen) */
export const COOL = 500;
/** So lange wartet der Server nach dem Fenster noch auf Tastendrücke mit langem Netzweg */
export const GRACE = 300;

/** Flughöhe im Tiefflug (Welt-Einheiten) */
export const LOW = 0.95;
/** Radius der Flugbahn (Welt-Einheiten) – für den Looping in Stationen umgerechnet */
export const ORBIT = 4;
const LOOP_R = 0.95;
const UNIT = (ORBIT * Math.PI) / 2;
/** Dauer einer Kehrtwende (ms) */
const TURN = 900;

export type SeatKind = "human" | "bot" | "empty";
export type BotLevel = "easy" | "normal" | "hard";
export type Tempo = "slow" | "normal" | "turbo";
/** 0 = Streifer, 1 = gut, 2 = perfekt */
export type Quality = 0 | 1 | 2;

const BASE_SPEED: Record<Tempo, number> = { slow: 0.85, normal: 1.05, turbo: 1.32 };
const BOT: Record<BotLevel, { miss: number; perfect: number; weak: number }> = {
  easy: { miss: 0.28, perfect: 0.08, weak: 0.3 },
  normal: { miss: 0.16, perfect: 0.2, weak: 0.2 },
  hard: { miss: 0.07, perfect: 0.38, weak: 0.1 },
};

export interface Seg {
  n: number;
  kind: "start" | "flip" | "hit" | "away";
  t0: number;
  /** Ankunft an der Ziel-Station */
  T: number;
  a0: number;
  h0: number;
  /** Flugrichtung (nach einer Kehrtwende die neue) */
  dir: 1 | -1;
  /** Strecke bis zum Ziel (Stationen) */
  dist: number;
  /** Tempoverlauf: >0 = wird zum Ziel hin schneller */
  g: number;
  hmax: number;
  loop: boolean;
  /** Kehrtwende: Tempo (Stationen/ms) vorher, sonst 0 */
  turn: number;
  target: number;
  /** Zeitpunkt, zu dem ein Bot drückt (null = Mensch oder Bot verpasst) */
  botAt: number | null;
}

export interface FlightEvent {
  key: string;
  at: number;
  type: "flip" | "hit" | "whiff" | "egg" | "out";
  seat: number;
  q: Quality;
  /** Zeitpunkt relativ zum Ideal (ms, <0 = zu früh) – für „Zu früh!“/„Zu spät!“ */
  dt: number;
}

export interface Flight {
  seed: number;
  tempo: Tempo;
  level: BotLevel;
  kinds: SeatKind[];
  hens: number[];
  eggs: number[];
  /** Wippe gesperrt bis … */
  cool: number[];
  seg: Seg;
  events: FlightEvent[];
  winner: number | null;
  overAt: number;
}

export interface Pose {
  /** Winkel in Stationen (nicht auf 0…4 begrenzt) */
  a: number;
  h: number;
  /** Blickrichtung entlang der Bahn */
  face: 1 | -1;
  /** Nicken (2π = ganzer Looping) und Rollen, in rad */
  pitch: number;
  roll: number;
}

/** Zufall 0…1 aus Startwert, Abschnitt und Verwendungszweck */
export function rnd(seed: number, n: number, k: number): number {
  let t = (seed ^ Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b)) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const mod4 = (a: number) => ((a % SEATS) + SEATS) % SEATS;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

export const alive = (f: Flight, seat: number) => f.kinds[seat] !== "empty" && f.hens[seat] > 0;
export const aliveSeats = (f: Flight) => [0, 1, 2, 3].filter((s) => alive(f, s));

/** Tempo in Stationen pro ms: zieht im Lauf der Runde an */
function speed(f: Flight, n: number): number {
  return (BASE_SPEED[f.tempo] * (1 + Math.min(n, 45) * 0.016) * (0.92 + 0.2 * rnd(f.seed, n, 1))) / 1000;
}

/** Tempo am Ende eines Abschnitts (Stationen/ms) */
function endSpeed(s: Seg): number {
  return (s.dist / (s.T - s.t0 - (s.turn ? TURN : 0))) * (1 + s.g);
}

/** Position des Flugzeugs zum Zeitpunkt t – für jeden Zeitpunkt ab Beginn des Abschnitts. */
export function pose(s: Seg, t: number): Pose {
  const tau = Math.max(0, t - s.t0);
  const total = s.T - s.t0;
  const turnTime = s.turn ? TURN : 0;
  // Höhe: schneller Satz nach oben, weicher Sinkflug, kurz vor dem Ziel schon ganz tief
  const u = clamp01(tau / Math.max(200, total - 200));
  let h = LOW + s.hmax * 5.38 * u * Math.pow(1 - u, 1.5) + (s.h0 - LOW) * Math.pow(1 - u, 3);
  let x: number; // zurückgelegt in Flugrichtung `dir`
  let v: number;
  if (tau < turnTime) {
    x = -s.turn * (tau - (tau * tau) / turnTime);
    const k = tau / turnTime;
    return {
      a: s.a0 + s.dir * x,
      h,
      face: s.dir === 1 ? -1 : 1,
      pitch: Math.PI * smooth(k),
      roll: Math.PI * smooth((k - 0.55) / 0.45),
    };
  } else {
    const p = (tau - turnTime) / (total - turnTime);
    if (p <= 1) x = s.dist * (p + s.g * (p * p - p));
    else x = s.dist + endSpeed(s) * (tau - total);
    v = (s.dist / (total - turnTime)) * (1 + s.g * (2 * Math.min(p, 1) - 1));
  }
  const du = 1 / Math.max(200, total - 200);
  const dh =
    u >= 1
      ? 0
      : (s.hmax * 5.38 * (Math.pow(1 - u, 1.5) - 1.5 * u * Math.sqrt(1 - u)) - 3 * (s.h0 - LOW) * (1 - u) * (1 - u)) * du;
  // Neigung aus Steigen/Sinken; nach einer Kehrtwende weich einblenden
  const ease = s.turn ? smooth((tau - turnTime) / 250) : smooth(tau / 90);
  let pitch = Math.max(-0.9, Math.min(1.1, Math.atan2(dh, v * UNIT))) * 0.85 * ease;
  if (s.loop) {
    const phi = 2 * Math.PI * smooth((u - 0.08) / 0.5);
    x += (LOOP_R * Math.sin(phi)) / UNIT;
    h += LOOP_R * (1 - Math.cos(phi));
    pitch += phi;
  }
  return { a: s.a0 + s.dir * x, h, face: s.dir, pitch, roll: 0 };
}

/** Bot-Entscheidung für einen Abschnitt: wann drückt er – oder gar nicht? */
function botPlan(f: Flight, n: number, seat: number, T: number): number | null {
  if (f.kinds[seat] !== "bot") return null;
  const b = BOT[f.level];
  if (rnd(f.seed, n, 10) < Math.min(0.6, b.miss + n * 0.005)) return null;
  const r = rnd(f.seed, n, 11);
  const j = rnd(f.seed, n, 12) * 2 - 1;
  if (r < b.perfect) return T + IDEAL + j * PERFECT * 0.9;
  if (r < b.perfect + b.weak) return T + IDEAL - GOOD - 15 - Math.abs(j) * 55;
  return T + IDEAL + (j < 0 ? -1 : 1) * (PERFECT + 6 + Math.abs(j) * (GOOD - PERFECT - 12));
}

/** Nächsten Abschnitt bauen: ab Zeitpunkt t0, von `from` (letzte Station, nie direkt wieder Ziel) */
function nextSeg(f: Flight, kind: Seg["kind"], t0: number, from: number, q: Quality): Seg {
  const old = f.seg;
  const n = old.n + 1;
  const p = pose(old, t0);
  const vOld = endSpeed(old);
  let dir = old.dir;
  let skip = 0.45;
  let turn = 0;
  let loop = false;
  let hmax = 0.95;
  if (kind === "flip") {
    const r = rnd(f.seed, n, 2);
    if (q === 1) {
      skip = r < 0.25 ? 0.45 : r < 0.7 ? 1.45 : 2.45;
      hmax = 2.3;
    } else if (q === 2) {
      skip = r < 0.55 ? 1.45 : 2.45;
      hmax = 3;
    }
    if (rnd(f.seed, n, 3) < (q === 2 ? 0.45 : q === 1 ? 0.12 : 0)) {
      dir = dir === 1 ? -1 : 1;
      turn = Math.min(vOld, 0.0016);
    } else loop = q === 2;
  }
  let speedN = speed(f, n) * (q === 2 && kind === "flip" ? 1.15 : 1);
  // Ziel: erste lebende Station (außer der letzten) hinter der Sprungweite
  const cand = aliveSeats(f)
    .filter((s) => s !== from)
    .map((s) => {
      let d = mod4((s - p.a) * dir);
      if (d < 0.45) d += SEATS;
      return { s, d };
    })
    .sort((a, b) => a.d - b.d);
  const goal = cand.find((c) => c.d >= skip) ?? cand[0];
  if (kind === "away" || !goal) {
    // Runde vorbei: Der Fuchs dreht hoch oben Ehrenrunden
    return { n, kind: "away", t0, T: t0 + 60000, a0: p.a, h0: p.h, dir, dist: speedN * 60000, g: 0, hmax: 4, loop: false, turn: 0, target: -1, botAt: null };
  }
  // Ein Looping braucht Zeit – auf kurzer Strecke lieber ohne
  if (loop && goal.d / speedN < 1000) speedN = goal.d / 1000;
  const T = t0 + (turn ? TURN : 0) + goal.d / speedN;
  const g = -0.05 + 0.33 * rnd(f.seed, n, 4);
  return { n, kind, t0, T, a0: p.a, h0: p.h, dir, dist: goal.d, g, hmax, loop, turn, target: goal.s, botAt: botPlan(f, n, goal.s, T) };
}

/** Neue Runde: Der Fuchs kommt ab `startAt` von hoch oben herein. */
export function newFlight(kinds: SeatKind[], seed: number, tempo: Tempo, level: BotLevel, startAt: number): Flight {
  const active = [0, 1, 2, 3].filter((s) => kinds[s] !== "empty");
  const target = active[Math.floor(rnd(seed, 0, 5) * active.length)];
  const dir = rnd(seed, 0, 6) < 0.5 ? 1 : -1;
  const dist = 3.4;
  const f: Flight = {
    seed,
    tempo,
    level,
    kinds: [...kinds],
    hens: kinds.map((k) => (k === "empty" ? 0 : HENS)),
    eggs: [0, 0, 0, 0],
    cool: [0, 0, 0, 0],
    seg: { n: 0, kind: "start", t0: startAt, T: startAt + 3400, a0: target - dir * dist, h0: 4.6, dir, dist, g: 0.1, hmax: 0.6, loop: false, turn: 0, target, botAt: null },
    events: [],
    winner: null,
    overAt: 0,
  };
  f.seg.botAt = botPlan(f, 0, target, f.seg.T);
  return f;
}

function log(f: Flight, type: FlightEvent["type"], at: number, seat: number, q: Quality = 0, dt = 0, id: string | number = f.seg.n): void {
  f.events.push({ key: `${type}:${seat}:${id}`, at, type, seat, q, dt });
  if (f.events.length > 10) f.events.splice(0, f.events.length - 10);
}

export function qualityOf(dt: number): Quality {
  const off = Math.abs(dt - IDEAL);
  return off <= PERFECT ? 2 : off <= GOOD ? 1 : 0;
}

function flip(f: Flight, seat: number, at: number): void {
  const dt = at - f.seg.T;
  const q = qualityOf(dt);
  log(f, "flip", at, seat, q, dt - IDEAL);
  f.cool[seat] = at + COOL;
  if (q === 2 && ++f.eggs[seat] >= EGGS) {
    f.eggs[seat] = 0;
    if (f.hens[seat] < HENS) {
      f.hens[seat]++;
      log(f, "egg", at, seat);
    }
  }
  f.seg = nextSeg(f, "flip", at, seat, q);
}

function hit(f: Flight): void {
  const { target: seat, T } = f.seg;
  f.hens[seat]--;
  log(f, "hit", T, seat);
  if (f.hens[seat] <= 0) log(f, "out", T, seat);
  const left = aliveSeats(f);
  if (left.length <= 1) {
    f.winner = left[0] ?? seat;
    f.overAt = T;
  }
  f.seg = nextSeg(f, f.winner !== null ? "away" : "hit", T, seat, 0);
}

/** Zeitpunkt, zu dem ohne weiteren Tastendruck das nächste Ereignis feststeht */
export function nextEventAt(f: Flight, grace: (seat: number) => number = () => GRACE): number | null {
  if (f.winner !== null) return null;
  const s = f.seg;
  if (s.botAt !== null) return s.botAt;
  return s.T + LATE + (f.kinds[s.target] === "bot" ? 0 : grace(s.target));
}

/**
 * Alles ausführen, was bis `now` feststeht (Bot-Wippen, Treffer). `grace(seat)` = Wartezeit auf
 * späte Tastendrücke: Server GRACE; der Browser wartet beim eigenen Platz gar nicht.
 */
export function advance(f: Flight, now: number, grace?: (seat: number) => number): Flight {
  for (let i = 0; i < 400; i++) {
    const at = nextEventAt(f, grace);
    if (at === null || now < at) break;
    if (f.seg.botAt !== null) flip(f, f.seg.target, f.seg.botAt);
    else hit(f);
  }
  return f;
}

/** Wippe gedrückt. Vorher `advance` aufrufen. Liefert false, wenn die Wippe gerade gesperrt ist. */
export function press(f: Flight, seat: number, at: number): boolean {
  if (f.winner !== null || !alive(f, seat) || at < f.cool[seat]) return false;
  const dt = at - f.seg.T;
  if (f.seg.target === seat && at > f.seg.t0 && dt >= -EARLY && dt <= LATE) flip(f, seat, at);
  else {
    f.cool[seat] = at + COOL;
    log(f, "whiff", at, seat, 0, f.seg.target === seat ? dt - IDEAL : 0, Math.round(at));
  }
  return true;
}

/** Ein Bot übernimmt den Platz (Mitspieler wurde entfernt). */
export function makeBot(f: Flight, seat: number): void {
  f.kinds[seat] = "bot";
  if (f.seg.target === seat) f.seg.botAt = botPlan(f, f.seg.n, seat, f.seg.T);
}

export function cloneFlight(f: Flight): Flight {
  return {
    ...f,
    kinds: [...f.kinds],
    hens: [...f.hens],
    eggs: [...f.eggs],
    cool: [...f.cool],
    seg: { ...f.seg },
    events: f.events.map((e) => ({ ...e })),
  };
}
