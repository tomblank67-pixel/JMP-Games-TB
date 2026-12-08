/**
 * „Vier-Eck-Pong“ – Ping-Pong für bis zu 4 Seiten (Oben, Unten, Links, Rechts).
 *
 * Ablauf (Phase im Zustand):
 *   setup – Host verteilt die Seiten (Mitspieler, Gast am Host-Gerät, Bot, Wand) und
 *           wählt Modus/Tempo; Mitspieler dürfen sich freie Seiten selbst nehmen.
 *   play  – Echtzeit. Die BALL-PHYSIK läuft im Browser des Hosts (logic.ts), weil ein
 *           Durable Object keine 60 Bilder pro Sekunde rechnen kann. Ball und Schläger
 *           wandern als flüchtige Relay-Nachrichten zwischen den Geräten.
 *           Der SPIELSTAND bleibt aber hier: Der Host meldet jedes Tor (`goal`),
 *           der Server zählt Leben/Punkte, wirft Seiten raus und entscheidet den Sieg.
 *           So übersteht der Stand ein Neuladen, und Mitspieler sehen überall dasselbe.
 *   done  – Sieger steht fest (Raum geht auf „finished“).
 *
 * Regeln beim Durchlassen (Ball hinter der eigenen Grundlinie):
 *   Leben-Modus  – die Seite verliert ein Leben; wer zuletzt berührt hat, bekommt einen
 *                  Treffer gutgeschrieben. 0 Leben → Seite scheidet aus und wird zur Wand.
 *                  Wer als Letzter übrig ist, gewinnt.
 *   Punkte-Modus – wer zuletzt berührt hat, bekommt einen Punkt. Eigentor oder ohne
 *                  Berührung: die Seite verliert einen Punkt (nicht unter 0).
 *                  Wer zuerst das Ziel erreicht, gewinnt.
 */
import { defineGame, type GameContext } from "../types";
import {
  DEFAULT_CONFIG,
  SIDES,
  SIDE_LABEL,
  configError,
  defaultSeats,
  isPlaying,
  isSide,
  mergeConfig,
  type Config,
  type Seat,
  type Side,
} from "./rules";

export interface State {
  phase: "setup" | "play" | "done";
  config: Config;
  seats: Record<Side, Seat>;
  lives: Record<Side, number>;
  points: Record<Side, number>;
  /** Ausgeschiedene Seiten (in Reihenfolge) */
  out: Side[];
  /** Zähler der Ballwechsel – jedes Tor erhöht ihn (schützt vor doppelt gemeldeten Toren) */
  rally: number;
  /** Zählt jeden Neustart (der Host setzt seine Simulation dann zurück) */
  round: number;
  paused: boolean;
  lastGoal: { side: Side; by: Side | null; rally: number } | null;
  winner: Side | null;
  /** Zeitpunkt des letzten Tors (gegen Tor-Spam) */
  goalAt: number;
}

export type Move =
  | { type: "seat"; side: Side; seat: Seat }
  | { type: "config"; config: Partial<Config> }
  | { type: "go" }
  | { type: "goal"; rally: number; side: Side; by: Side | null }
  | { type: "pause"; paused: boolean }
  | { type: "restart" }
  | { type: "end" };

export interface View extends Omit<State, "goalAt"> {
  hostId: string;
  /** Deine Seite (oder null = du schaust zu) */
  mySide: Side | null;
}

/** Mindestabstand zwischen zwei Toren (ms) – kürzer geht mit Countdown nicht */
const MIN_GOAL_GAP = 600;

function hostOf(ctx: GameContext): string {
  return ctx.hostId && ctx.players.some((p) => p.id === ctx.hostId) ? ctx.hostId : (ctx.players[0]?.id ?? "");
}

function record(v: number): Record<Side, number> {
  return { bottom: v, top: v, left: v, right: v };
}

/** Seiten, die noch im Spiel sind (keine Wand, nicht ausgeschieden) */
export function aliveSides(s: Pick<State, "seats" | "out">): Side[] {
  return SIDES.filter((side) => isPlaying(s.seats[side]) && !s.out.includes(side));
}

/** Seite eines Mitspielers (oder null) */
export function seatOf(s: Pick<State, "seats">, playerId: string): Side | null {
  return SIDES.find((side) => {
    const seat = s.seats[side];
    return seat.kind === "player" && seat.id === playerId;
  }) ?? null;
}

function seatError(seat: unknown, ctx: GameContext): string | null {
  if (!seat || typeof seat !== "object") return "Ungültiger Platz";
  const o = seat as Record<string, unknown>;
  if (o.kind === "player") {
    if (typeof o.id !== "string" || !ctx.players.some((p) => p.id === o.id)) return "Spieler nicht im Raum";
    return null;
  }
  return o.kind === "guest" || o.kind === "bot" || o.kind === "wall" ? null : "Ungültiger Platz";
}

function startScores(s: State): void {
  s.lives = record(s.config.mode === "lives" ? s.config.target : 0);
  s.points = record(0);
  s.out = [];
  s.lastGoal = null;
  s.winner = null;
  s.paused = false;
}

/** Spielt jemand am Ende überhaupt Mensch? (sonst sinnlos) */
function humans(s: State): number {
  return SIDES.filter((side) => s.seats[side].kind === "player" || s.seats[side].kind === "guest").length;
}

function readCarry(raw: unknown, ctx: GameContext): { config: Config; seats: Record<Side, Seat> } | null {
  const c = raw as { config?: unknown; seats?: Record<string, unknown> } | null;
  if (!c || typeof c !== "object" || !c.seats) return null;
  if (configError(c.config, DEFAULT_CONFIG) !== null) return null;
  const config = mergeConfig(DEFAULT_CONFIG, c.config as Partial<Config>);
  const seats = defaultSeats([]);
  const used = new Set<string>();
  for (const side of SIDES) {
    const seat = c.seats[side] as Seat | undefined;
    if (seatError(seat, ctx) !== null || !seat) return null;
    if (seat.kind === "player") {
      if (used.has(seat.id)) return null;
      used.add(seat.id);
    }
    seats[side] = seat;
  }
  // Neue Mitspieler bekommen freie Seiten (Bot/Wand)
  for (const p of ctx.players) {
    if (used.has(p.id)) continue;
    const free = SIDES.find((side) => seats[side].kind === "bot" || seats[side].kind === "wall");
    if (free) seats[free] = { kind: "player", id: p.id };
  }
  return { config, seats };
}

export default defineGame<State, Move, View>({
  meta: {
    id: "pong",
    name: "Vier-Eck-Pong",
    description: "Ping-Pong mit bis zu 4 Seiten – allein gegen Bots, zu zweit am Handy oder mit Freunden.",
    icon: "🏓",
    thumbnail: "/pong/thumb.svg",
    minPlayers: 1,
    maxPlayers: 4,
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry, ctx);
    const s: State = {
      phase: "setup",
      config: carry?.config ?? { ...DEFAULT_CONFIG },
      seats: carry?.seats ?? defaultSeats(ctx.players.map((p) => p.id)),
      lives: record(0),
      points: record(0),
      out: [],
      rally: 0,
      round: 0,
      paused: false,
      lastGoal: null,
      winner: null,
      goalAt: 0,
    };
    startScores(s);
    return s;
  },

  validateMove(state, playerId, move, ctx) {
    if (!move || typeof move !== "object") return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const isHost = playerId === hostOf(ctx);
    switch (m.type) {
      case "seat": {
        if (state.phase !== "setup") return "Nur vor dem Start möglich";
        if (!isSide(m.side)) return "Ungültige Seite";
        const err = seatError(m.seat, ctx);
        if (err) return err;
        if (isHost) return null;
        // Mitspieler: nur sich selbst auf eine Seite setzen, die kein anderer Mitspieler hat,
        // oder die eigene Seite wieder an einen Bot abgeben.
        const seat = m.seat as Seat;
        const current = state.seats[m.side];
        if (seat.kind === "player" && seat.id === playerId) {
          return current.kind === "player" && current.id !== playerId ? "Die Seite ist schon besetzt" : null;
        }
        if (seat.kind === "bot" && current.kind === "player" && current.id === playerId) return null;
        return "Das darf nur der Host";
      }
      case "config":
        if (!isHost) return "Das darf nur der Host";
        if (state.phase !== "setup") return "Nur vor dem Start möglich";
        return configError(m.config, state.config);
      case "go": {
        if (!isHost) return "Nur der Host kann starten";
        if (state.phase !== "setup") return "Läuft schon";
        const alive = SIDES.filter((side) => isPlaying(state.seats[side]));
        if (alive.length < 2) return "Mindestens 2 Seiten müssen mitspielen (Spieler oder Bot)";
        if (humans(state) === 0) return "Mindestens ein Mensch muss mitspielen";
        return null;
      }
      case "goal": {
        if (!isHost) return "Nur der Host meldet Tore";
        if (state.phase !== "play") return "Das Spiel läuft nicht";
        if (typeof m.rally !== "number" || !Number.isInteger(m.rally)) return "Ungültiger Zug";
        if (m.rally < state.rally) return null; // schon gezählt (doppelt gesendet) → still ignorieren
        if (m.rally !== state.rally) return "Ungültiger Ballwechsel";
        if (!isSide(m.side) || !aliveSides(state).includes(m.side)) return "Ungültige Seite";
        if (m.by !== null && !isSide(m.by)) return "Ungültige Seite";
        if (ctx.now() - state.goalAt < MIN_GOAL_GAP) return "Zu schnell";
        return null;
      }
      case "pause":
        if (state.phase !== "play") return "Das Spiel läuft nicht";
        if (typeof m.paused !== "boolean") return "Ungültiger Zug";
        if (!isHost && seatOf(state, playerId) === null) return "Nur Mitspieler können pausieren";
        return null;
      case "restart":
      case "end":
        if (!isHost) return "Das darf nur der Host";
        return state.phase === "play" ? null : "Das Spiel läuft nicht";
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    switch (move.type) {
      case "seat": {
        const seat = move.seat;
        if (seat.kind === "player") {
          // Jeder Spieler hat höchstens eine Seite: alte Seite geht an einen Bot
          for (const side of SIDES) {
            const s = state.seats[side];
            if (side !== move.side && s.kind === "player" && s.id === seat.id) state.seats[side] = { kind: "bot" };
          }
          state.seats[move.side] = { kind: "player", id: seat.id };
        } else {
          state.seats[move.side] = { kind: seat.kind };
        }
        return state;
      }
      case "config":
        state.config = mergeConfig(state.config, move.config);
        startScores(state);
        return state;
      case "go":
        startScores(state);
        state.phase = "play";
        state.rally = 0;
        state.round++;
        return state;
      case "goal": {
        if (move.rally < state.rally) return state; // doppelt gemeldet
        const { side } = move;
        const alive = aliveSides(state);
        const by = move.by && alive.includes(move.by) ? move.by : null;
        if (state.config.mode === "lives") {
          state.lives[side] = Math.max(0, state.lives[side] - 1);
          if (by && by !== side) state.points[by]++;
          if (state.lives[side] === 0) state.out.push(side);
          const left = aliveSides(state);
          if (left.length <= 1) {
            state.winner = left[0] ?? by;
            state.phase = "done";
          }
        } else {
          if (by && by !== side) state.points[by]++;
          else state.points[side] = Math.max(0, state.points[side] - 1);
          if (by && state.points[by] >= state.config.target) {
            state.winner = by;
            state.phase = "done";
          }
        }
        state.lastGoal = { side, by, rally: state.rally };
        state.rally++;
        state.goalAt = ctx.now();
        return state;
      }
      case "pause":
        state.paused = move.paused;
        return state;
      case "restart":
        startScores(state);
        state.phase = "setup";
        state.rally = 0;
        return state;
      case "end": {
        // Vorzeitig beenden: Führende Seite gewinnt (Leben, dann Punkte)
        const alive = aliveSides(state);
        const best = [...alive].sort(
          (a, b) => state.lives[b] - state.lives[a] || state.points[b] - state.points[a],
        );
        const top = best[0] ?? null;
        const tie =
          top !== null &&
          best.length > 1 &&
          state.lives[best[1]] === state.lives[top] &&
          state.points[best[1]] === state.points[top];
        state.winner = tie ? null : top;
        state.phase = "done";
        return state;
      }
    }
  },

  getView(state, playerId, ctx) {
    const { goalAt: _goalAt, ...rest } = state;
    return { ...rest, hostId: hostOf(ctx), mySide: seatOf(state, playerId) };
  },

  getResult(state, ctx) {
    if (state.phase !== "done") return null;
    const w = state.winner;
    if (!w) return { winners: [], message: "Unentschieden – niemand vorne." };
    const seat = state.seats[w];
    const label = SIDE_LABEL[w];
    if (seat.kind === "player") {
      const name = ctx.players.find((p) => p.id === seat.id)?.name ?? "?";
      return { winners: [seat.id], message: `🏓 ${name} (${label}) gewinnt!` };
    }
    if (seat.kind === "guest") return { winners: [], message: `🏓 Gast ${label} gewinnt!` };
    return { winners: [], message: `🤖 Bot ${label} gewinnt!` };
  },

  carryOver(state) {
    return { config: state.config, seats: state.seats };
  },
});
