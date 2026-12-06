/**
 * „Mensch ärgere dich nicht“ – reine Regel-Helfer, genutzt von Server UND Client.
 * Kein DOM, keine Cloudflare-APIs, kein Math.random(), kein Date.now().
 *
 * Positionen einer Figur (`pos`) sind relativ zum eigenen Startfeld:
 *   -1          im Haus (Burghof)
 *   0 … L-1     auf dem Laufweg (0 = eigenes Startfeld, L-1 = Feld vor dem Ziel)
 *   L … L+3     im Ziel (L = vorderstes Zielfeld)
 * mit L = 10 · Anzahl Arme (40 beim 4er-, 60 beim 6er-Brett).
 *
 * Globale Feldnummer auf dem Laufweg: (10 · arm + pos) mod L – siehe board.ts.
 */

export const PIECES = 4;
/** Felder pro Spieler-Abschnitt des Laufwegs */
export const SEG = 10;

export type Arms = 4 | 6;
export type Mode = "classic" | "chaos";

export interface Piece {
  pos: number;
  /** Schutzschild (Mystery): kann nicht geschlagen werden, bis der Besitzer wieder dran ist */
  shield: boolean;
}

/** Was die Regeln von einem Sitzplatz wissen müssen */
export interface SeatCore {
  arm: number;
  pieces: Piece[];
}

/** Eine Figur eindeutig benannt: Sitzplatz + Figurnummer */
export interface PieceRef {
  seat: number;
  piece: number;
}

/** Ein möglicher Zug */
export interface MoveOption {
  piece: number;
  to: number;
  capture: PieceRef | null;
}

export const trackLen = (arms: Arms): number => arms * SEG;

/** Globale Feldnummer einer Laufweg-Position */
export function fieldOf(arm: number, pos: number, arms: Arms): number {
  return (arm * SEG + pos) % trackLen(arms);
}

/** Relative Position eines globalen Feldes aus Sicht eines Arms */
export function posAt(arm: number, field: number, arms: Arms): number {
  const L = trackLen(arms);
  return (((field - arm * SEG) % L) + L) % L;
}

/** Startfelder aller Arme (dort spawnen keine Mystery-Würfel) */
export function isStartField(field: number): boolean {
  return field % SEG === 0;
}

/**
 * Ort auf dem Brett als kurzer Schlüssel (für Animationen und Geometrie):
 *   "t12"  Laufweg-Feld 12   ·   "g2.1"  Ziel von Arm 2, Platz 1   ·   "h2.3"  Haus von Arm 2, Platz 3
 */
export type Spot = string;

export function spotOf(arm: number, piece: number, pos: number, arms: Arms): Spot {
  const L = trackLen(arms);
  if (pos < 0) return `h${arm}.${piece}`;
  if (pos >= L) return `g${arm}.${pos - L}`;
  return `t${fieldOf(arm, pos, arms)}`;
}

/** Welche Figur steht auf dem globalen Laufweg-Feld? */
export function occupantAt(seats: SeatCore[], field: number, arms: Arms): PieceRef | null {
  const L = trackLen(arms);
  for (let s = 0; s < seats.length; s++) {
    const seat = seats[s];
    for (let p = 0; p < seat.pieces.length; p++) {
      const pos = seat.pieces[p].pos;
      if (pos >= 0 && pos < L && fieldOf(seat.arm, pos, arms) === field) return { seat: s, piece: p };
    }
  }
  return null;
}

/**
 * Darf Figur `pi` von Sitz `si` von `from` nach `to` ziehen?
 * Prüft: Brett-Ende, eigene Figuren (auch kein Überspringen im Ziel), Schutzschilde.
 * Liefert den Zug (inkl. geschlagener Figur) oder null.
 */
export function landing(seats: SeatCore[], si: number, pi: number, from: number, to: number, arms: Arms): MoveOption | null {
  const L = trackLen(arms);
  const me = seats[si];
  if (to < 0 || to >= L + PIECES) return null;
  if (to >= L) {
    // Im Ziel: kein Überspringen und kein Landen auf eigenen Figuren
    const lo = Math.max(from + 1, L);
    for (let s = lo; s <= to; s++) {
      if (me.pieces.some((p, j) => j !== pi && p.pos === s)) return null;
    }
    return { piece: pi, to, capture: null };
  }
  const occ = occupantAt(seats, fieldOf(me.arm, to, arms), arms);
  if (!occ) return { piece: pi, to, capture: null };
  if (occ.seat === si) return occ.piece === pi ? { piece: pi, to, capture: null } : null;
  if (seats[occ.seat].pieces[occ.piece].shield) return null;
  return { piece: pi, to, capture: occ };
}

/** Alle Züge ohne Pflicht-Regeln */
function rawOptions(seats: SeatCore[], si: number, dice: number, arms: Arms): MoveOption[] {
  const me = seats[si];
  const out: MoveOption[] = [];
  let houseTried = false;
  me.pieces.forEach((p, i) => {
    if (p.pos < 0) {
      // Alle Figuren im Haus sind gleich – nur die erste anbieten
      if (dice === 6 && !houseTried) {
        houseTried = true;
        const o = landing(seats, si, i, -1, 0, arms);
        if (o) out.push(o);
      }
      return;
    }
    const o = landing(seats, si, i, p.pos, p.pos + dice, arms);
    if (o) out.push(o);
  });
  return out;
}

/**
 * Erlaubte Züge nach den klassischen Pflichten (in dieser Reihenfolge):
 *   1. Bei einer 6 muss eine Figur aus dem Haus (wenn das Startfeld nicht selbst belegt ist).
 *   2. Startfeld räumen, solange noch Figuren im Haus sind.
 *   3. Schlagzwang: Kann man schlagen, muss man schlagen.
 */
export function legalMoves(seats: SeatCore[], si: number, dice: number, arms: Arms): MoveOption[] {
  const me = seats[si];
  const raw = rawOptions(seats, si, dice, arms);
  const leave = raw.filter((o) => me.pieces[o.piece].pos < 0);
  if (leave.length) return leave;
  if (me.pieces.some((p) => p.pos < 0)) {
    const onStart = me.pieces.findIndex((p) => p.pos === 0);
    const clear = raw.filter((o) => o.piece === onStart);
    if (onStart >= 0 && clear.length) return clear;
  }
  const captures = raw.filter((o) => o.capture);
  if (captures.length) return captures;
  return raw;
}

/** Wie oft darf gewürfelt werden? 3×, wenn ohne 6 keine Figur ziehen könnte, sonst 1×. */
export function rollsAllowed(seats: SeatCore[], si: number, arms: Arms): number {
  for (let d = 1; d <= 5; d++) if (rawOptions(seats, si, d, arms).length) return 1;
  return 3;
}

export function allHome(seat: SeatCore, arms: Arms): boolean {
  const L = trackLen(arms);
  return seat.pieces.every((p) => p.pos >= L);
}

/** Wie viele Gegner könnten dieses Feld im nächsten Zug erreichen? (für die Bots) */
export function threat(seats: SeatCore[], si: number, field: number, arms: Arms): number {
  const L = trackLen(arms);
  let n = 0;
  seats.forEach((seat, s) => {
    if (s === si) return;
    if (field === fieldOf(seat.arm, 0, arms) && seat.pieces.some((p) => p.pos < 0)) n++;
    for (const p of seat.pieces) {
      if (p.pos < 0 || p.pos >= L) continue;
      const d = (field - fieldOf(seat.arm, p.pos, arms) + L) % L;
      if (d >= 1 && d <= 6 && p.pos + d < L) n++;
    }
  });
  return n;
}

/**
 * Bot-Entscheidung: bewertet jeden erlaubten Zug.
 * Schlagen > Ziel erreichen > Haus verlassen > Gefahr vermeiden > Mystery-Würfel > Fortschritt.
 */
export function botChoice(
  seats: SeatCore[],
  si: number,
  options: MoveOption[],
  arms: Arms,
  blocks: number[],
  random: () => number,
): MoveOption {
  const L = trackLen(arms);
  const me = seats[si];
  let best = options[0];
  let bestScore = -Infinity;
  for (const o of options) {
    const from = me.pieces[o.piece].pos;
    let score = random() * 3;
    if (o.capture) score += 60 + seats[o.capture.seat].pieces[o.capture.piece].pos / 2;
    if (from < 0) score += 45;
    if (o.to >= L) score += from < L ? 35 + (o.to - L) * 2 : 5 + (o.to - from);
    if (from >= 0 && from < L) {
      const here = threat(seats, si, fieldOf(me.arm, from, arms), arms);
      if (here) score += 12 * here;
    }
    if (o.to < L) {
      const field = fieldOf(me.arm, o.to, arms);
      score -= 14 * threat(seats, si, field, arms);
      if (blocks.includes(field)) score += 10;
      score += o.to / 8;
    }
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

// ------------------------------------------------------------------ Ereignisse (für Animationen)

export type MysteryKind = "teleport" | "turbo" | "banana" | "extra" | "shield" | "storm";
export const MYSTERY_KINDS: MysteryKind[] = ["teleport", "turbo", "banana", "extra", "shield", "storm"];

export interface Hop {
  seat: number;
  piece: number;
  from: Spot;
  to: Spot;
}

/**
 * Ein Ereignis, das der Client nacheinander animiert. `seq` steigt fortlaufend;
 * fehlt eine Nummer (z. B. nach Reconnect), springt der Client direkt zum Endstand.
 */
export type Fx =
  | { seq: number; k: "turn"; seat: number; tries: number }
  | { seq: number; k: "roll"; seat: number; value: number; tries: number }
  | { seq: number; k: "nomove"; seat: number; again: boolean }
  | { seq: number; k: "move"; seat: number; piece: number; path: Spot[]; style: "hop" | "turbo" | "slide" }
  | { seq: number; k: "capture"; seat: number; piece: number; by: number; from: Spot; to: Spot }
  | { seq: number; k: "mystery"; seat: number; piece: number; ev: MysteryKind; at: Spot; n?: number; dir?: number }
  | { seq: number; k: "teleport"; hops: Hop[] }
  | { seq: number; k: "storm"; dir: number; hops: Hop[] }
  | { seq: number; k: "shield"; seat: number; piece: number }
  | { seq: number; k: "spawn"; field: number }
  | { seq: number; k: "fizzle"; seat: number }
  | { seq: number; k: "win"; seat: number };

/** Dauer der Animationen (ms) – der Server wartet so lange, bevor ein Bot weiterzieht. */
export const ANIM = {
  roll: 700,
  hop: 230,
  turbo: 150,
  slide: 140,
  capture: 900,
  mystery: 1900,
  teleport: 1000,
  storm: 900,
  shield: 600,
  spawn: 450,
  nomove: 700,
  fizzle: 700,
} as const;

export function fxDuration(fx: Fx): number {
  switch (fx.k) {
    case "roll":
      return ANIM.roll;
    case "move":
      return (fx.path.length - 1) * ANIM[fx.style === "hop" ? "hop" : fx.style] + 120;
    case "capture":
      return ANIM.capture;
    case "mystery":
      return ANIM.mystery;
    case "teleport":
      return ANIM.teleport;
    case "storm":
      return ANIM.storm;
    case "shield":
      return ANIM.shield;
    case "spawn":
      return ANIM.spawn;
    case "nomove":
      return ANIM.nomove;
    case "fizzle":
      return ANIM.fizzle;
    default:
      return 0;
  }
}

/** Gesamtzeit mehrerer Ereignisse */
export function fxTotal(list: Fx[]): number {
  return list.reduce((t, fx) => t + fxDuration(fx), 0);
}
