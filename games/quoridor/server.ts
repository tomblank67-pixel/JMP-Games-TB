/**
 * Quoridor – Server-Logik (autoritativ).
 *
 * 2–4 Spieler. Jede Figur startet mittig auf einer Grundlinie und muss die
 * gegenüberliegende Seite erreichen. Pro Zug: Figur 1 Feld ziehen (mit Sprungregeln)
 * ODER eine Holzwand setzen. Eine Wand darf niemandem den Weg komplett versperren.
 *
 * Geheimnisse gibt es keine – trotzdem bekommt jeder nur die View (keine Interna).
 */
import { defineGame, type GameContext } from "../types";
import {
  SIDES_BY_COUNT,
  isGoal,
  isIntIn,
  N,
  pathLength,
  pawnTargets,
  startOf,
  wallError,
  wallSet,
  wallsPerPlayer,
  type Orientation,
  type Pos,
  type Runner,
  type SideId,
  type Wall,
} from "./rules";

export type { Orientation, Pos, SideId, Wall };

/** Nach so langer Funkstille dürfen die anderen den Zug überspringen. */
export const SKIP_AFTER_MS = 120_000;

export interface PlacedWall extends Wall {
  by: string;
}

export type LastMove =
  | { seq: number; by: string; kind: "pawn"; from: Pos; to: Pos; jump: boolean }
  | { seq: number; by: string; kind: "wall"; wall: Wall }
  | { seq: number; by: string; kind: "skip" }
  | { seq: number; by: string; kind: "resign" };

export interface State {
  /** Spieler in Zugreihenfolge (= Sitzordnung im Uhrzeigersinn) */
  order: string[];
  sides: Record<string, SideId>;
  pawns: Record<string, Pos>;
  wallsLeft: Record<string, number>;
  walls: PlacedWall[];
  turn: string | null;
  turnStartedAt: number;
  /** Aufgegeben (Figur verlässt das Brett) */
  out: string[];
  winner: string | null;
  steps: Record<string, number>;
  lastMove: LastMove | null;
  seq: number;
}

export type Move =
  | { type: "pawn"; x: number; y: number }
  | { type: "wall"; x: number; y: number; o: Orientation }
  | { type: "skip" }
  | { type: "resign" };

export interface View {
  order: string[];
  sides: Record<string, SideId>;
  /** Nur Figuren, die noch im Spiel sind */
  pawns: Record<string, Pos>;
  wallsLeft: Record<string, number>;
  wallsTotal: number;
  walls: PlacedWall[];
  turn: string | null;
  /** Wie lange der aktuelle Zug schon dauert (Serverzeit, ms) */
  turnElapsedMs: number;
  skipAfterMs: number;
  out: string[];
  winner: string | null;
  /** Kürzester Weg zum Ziel pro Spieler (Felder) */
  distance: Record<string, number>;
  lastMove: LastMove | null;
  /** Bin ich Mitspieler? (Wer später kommt, schaut zu.) */
  role: "player" | "spectator";
}

// ------------------------------------------------------------------ Hilfen

function active(state: State): string[] {
  return state.order.filter((id) => !state.out.includes(id));
}

function runners(state: State): Runner[] {
  return active(state).map((id) => ({ pos: state.pawns[id], side: state.sides[id] }));
}

function othersOf(state: State, playerId: string): Pos[] {
  return active(state)
    .filter((id) => id !== playerId)
    .map((id) => state.pawns[id]);
}

function nextTurn(state: State, ctx: GameContext): void {
  const act = active(state);
  if (act.length <= 1) {
    state.winner = act[0] ?? null;
    state.turn = null;
    return;
  }
  const i = state.order.indexOf(state.turn ?? "");
  for (let k = 1; k <= state.order.length; k++) {
    const id = state.order[(i + k) % state.order.length];
    if (!state.out.includes(id)) {
      state.turn = id;
      state.turnStartedAt = ctx.now();
      return;
    }
  }
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "quoridor",
    name: "Wandläufer", // bewusst nicht der Markenname des Originals (ID bleibt "quoridor")
    description: "Lauf über die Wiese ans andere Ende – und bau dem Gegner Holzwände in den Weg.",
    icon: "🪵",
    thumbnail: "/quoridor/thumb.svg",
    rules: [
      "Ziel: Erreiche als Erster irgendein Feld der gegenüberliegenden Seite.",
      "Pro Zug: Figur 1 Feld vor, zurück oder zur Seite ziehen – ODER eine Wand setzen.",
      "Steht ein Gegner direkt vor dir, springst du über ihn. Ist dahinter eine Wand, darfst du schräg daneben.",
      "Wände sind 2 Felder lang. Niemandem darf der Weg zum Ziel ganz versperrt werden.",
      "Zu zweit hat jeder 10 Wände, zu dritt 6, zu viert 5.",
    ],
    minPlayers: 2,
    maxPlayers: 4,
  },

  // Host entfernt jemanden mitten in der Partie → zählt wie Aufgeben
  kickMove: { type: "resign" },
  setup(ctx) {
    const players = ctx.players.slice(0, 4);
    const sideList = SIDES_BY_COUNT[Math.max(2, players.length)];
    const order = players.map((p) => p.id);
    const sides: Record<string, SideId> = {};
    const pawns: Record<string, Pos> = {};
    const wallsLeft: Record<string, number> = {};
    const steps: Record<string, number> = {};
    players.forEach((p, i) => {
      sides[p.id] = sideList[i];
      pawns[p.id] = startOf(sideList[i]);
      wallsLeft[p.id] = wallsPerPlayer(players.length);
      steps[p.id] = 0;
    });
    return {
      order,
      sides,
      pawns,
      wallsLeft,
      walls: [],
      // Wer anfängt, entscheidet das Los – danach im Uhrzeigersinn
      turn: order[Math.floor(ctx.random() * order.length)] ?? null,
      turnStartedAt: ctx.now(),
      out: [],
      winner: null,
      steps,
      lastMove: null,
      seq: 0,
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Unbekannter Zug";
    const m = move as Record<string, unknown>;
    if (!state.order.includes(playerId)) return "Du schaust nur zu";
    if (state.winner) return "Die Partie ist vorbei";
    if (state.out.includes(playerId)) return "Du hast aufgegeben";

    switch (m.type) {
      case "pawn": {
        if (!isIntIn(m.x, N) || !isIntIn(m.y, N)) return "Ungültiges Feld";
        if (state.turn !== playerId) return "Du bist nicht dran";
        const targets = pawnTargets(wallSet(state.walls), state.pawns[playerId], othersOf(state, playerId));
        if (!targets.some((t) => t.x === m.x && t.y === m.y)) return "Dorthin kannst du nicht ziehen";
        return null;
      }
      case "wall": {
        if (!isIntIn(m.x, N - 1) || !isIntIn(m.y, N - 1)) return "Ungültige Wand-Position";
        if (m.o !== "h" && m.o !== "v") return "Ungültige Ausrichtung";
        if (state.turn !== playerId) return "Du bist nicht dran";
        if (state.wallsLeft[playerId] <= 0) return "Du hast keine Wände mehr";
        return wallError(state.walls, runners(state), { x: m.x, y: m.y, o: m.o });
      }
      case "skip":
        if (state.turn === playerId) return "Du bist doch selbst dran";
        if (ctx.now() - state.turnStartedAt < SKIP_AFTER_MS) return "Gib deinem Gegner noch etwas Zeit";
        return null;
      case "resign":
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    switch (move.type) {
      case "pawn": {
        const from = state.pawns[playerId];
        const to = { x: move.x, y: move.y };
        const jump = Math.abs(to.x - from.x) + Math.abs(to.y - from.y) > 1;
        state.pawns[playerId] = to;
        state.steps[playerId] = (state.steps[playerId] ?? 0) + 1;
        state.lastMove = { seq: ++state.seq, by: playerId, kind: "pawn", from: { ...from }, to: { ...to }, jump };
        if (isGoal(state.sides[playerId], to)) {
          state.winner = playerId;
          state.turn = null;
        } else {
          nextTurn(state, ctx);
        }
        break;
      }
      case "wall": {
        const wall: Wall = { x: move.x, y: move.y, o: move.o };
        state.walls.push({ ...wall, by: playerId });
        state.wallsLeft[playerId] -= 1;
        state.lastMove = { seq: ++state.seq, by: playerId, kind: "wall", wall };
        nextTurn(state, ctx);
        break;
      }
      case "skip": {
        const skipped = state.turn ?? playerId;
        state.lastMove = { seq: ++state.seq, by: skipped, kind: "skip" };
        nextTurn(state, ctx);
        break;
      }
      case "resign": {
        state.out.push(playerId);
        state.lastMove = { seq: ++state.seq, by: playerId, kind: "resign" };
        if (state.turn === playerId) nextTurn(state, ctx);
        const act = active(state);
        if (act.length <= 1) {
          state.winner = act[0] ?? null;
          state.turn = null;
        }
        break;
      }
    }
    return state;
  },

  getView(state, playerId, ctx) {
    const ws = wallSet(state.walls);
    const pawns: Record<string, Pos> = {};
    const distance: Record<string, number> = {};
    for (const id of active(state)) {
      pawns[id] = { ...state.pawns[id] };
      distance[id] = pathLength(ws, state.pawns[id], state.sides[id]);
    }
    return {
      order: [...state.order],
      sides: { ...state.sides },
      pawns,
      wallsLeft: { ...state.wallsLeft },
      wallsTotal: wallsPerPlayer(state.order.length),
      walls: state.walls.map((w) => ({ ...w })),
      turn: state.turn,
      turnElapsedMs: state.turn ? Math.max(0, ctx.now() - state.turnStartedAt) : 0,
      skipAfterMs: SKIP_AFTER_MS,
      out: [...state.out],
      winner: state.winner,
      distance,
      lastMove: state.lastMove ? structuredCloneLite(state.lastMove) : null,
      role: state.order.includes(playerId) ? "player" : "spectator",
    };
  },

  getResult(state, ctx) {
    if (!state.winner && !(state.out.length && active(state).length === 0)) return null;
    const name = (id: string | null) => ctx.players.find((p) => p.id === id)?.name ?? "?";
    if (!state.winner) return { winners: [], message: "Alle haben aufgegeben." };
    const w = state.winner;
    if (!isGoal(state.sides[w], state.pawns[w])) {
      const quitters = state.out.map(name).join(", ");
      return {
        winners: [w],
        message: state.out.length === 1 ? `${quitters} hat aufgegeben.` : `${quitters} haben aufgegeben – ${name(w)} gewinnt.`,
      };
    }
    const used = wallsPerPlayer(state.order.length) - state.wallsLeft[w];
    return {
      winners: [w],
      message: `${name(w)} hat die Wiese in ${state.steps[w]} Schritten überquert und ${used} ${used === 1 ? "Wand" : "Wände"} gebaut.`,
    };
  },
});

/** Flache Kopie eines LastMove (verschachtelte Positionen mitkopiert). */
function structuredCloneLite(m: LastMove): LastMove {
  return JSON.parse(JSON.stringify(m)) as LastMove;
}
