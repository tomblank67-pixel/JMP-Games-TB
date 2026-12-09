/**
 * Schiffe versenken – Server-Logik.
 *
 * Ablauf (Phase im Zustand):
 *   "placement" → beide stellen ihre Flotte auf und melden „Bereit“
 *   "battle"    → abwechselnd schießen, wer alle gegnerischen Schiffe versenkt, gewinnt
 *   "over"      → Ergebnis (auch durch Aufgeben)
 *
 * Spieler: Die ersten beiden Sitzplätze kämpfen. Alle weiteren Spieler im Raum sind
 * Zuschauer und sehen nur öffentliche Infos (Schüsse, Treffer, versenkte Schiffe).
 *
 * Geheimhaltung: Die Position gegnerischer Schiffe verlässt den Server erst, wenn das
 * jeweilige Schiff versenkt ist (oder die Partie vorbei ist). Siehe `getView`.
 */
import { defineGame, type GameContext } from "../types";
import {
  FLEET,
  RULES,
  SIZE,
  cellsOf,
  coord,
  fleetComplete,
  isIntIn,
  placementError,
  shipSpec,
  sunkIds,
  type Orientation,
  type PlacedShip,
  type ShipSpec,
} from "./rules";

export type { Orientation, PlacedShip, ShipSpec };

export type Phase = "placement" | "battle" | "over";

/** Ein Schuss auf ein Feld (gespeichert beim BESCHOSSENEN Spieler). */
export interface Shot {
  cell: number;
  hit: boolean;
}

export interface LastShot {
  /** Laufende Nummer – damit die UI neue Schüsse erkennt (Animation, Sound) */
  seq: number;
  by: string;
  target: string;
  cell: number;
  result: "miss" | "hit" | "sunk";
  /** Nur bei „versenkt“ gesetzt – bei bloßem Treffer wird der Schiffstyp NICHT verraten. */
  shipId: string | null;
}

interface Side {
  ships: PlacedShip[];
  ready: boolean;
  /** Schüsse, die AUF diesen Spieler abgegeben wurden */
  incoming: Shot[];
}

/** Geheimer, vollständiger Zustand – verlässt nie den Server. */
export interface State {
  phase: Phase;
  /** Die beiden Kämpfer (Sitz 0 und 1) */
  fighters: string[];
  sides: Record<string, Side>;
  turn: string | null;
  turnStartedAt: number;
  winner: string | null;
  resignedBy: string | null;
  lastShot: LastShot | null;
  seq: number;
}

/** Züge vom Client */
export type Move =
  | { type: "place"; shipId: string; x: number; y: number; o: Orientation }
  | { type: "remove"; shipId: string }
  | { type: "random" }
  | { type: "reset" }
  | { type: "ready"; ready: boolean }
  | { type: "fire"; cell: number }
  | { type: "claimTurn" }
  | { type: "resign" };

/** Öffentlich sichtbarer Teil eines Spielfelds (plus eigene Schiffe beim Besitzer). */
export interface BoardView {
  /** Sichtbare Schiffe: beim eigenen Feld alle, beim Gegner nur versenkte (am Ende alle). */
  ships: PlacedShip[];
  /** IDs der versenkten Schiffe dieses Spielers */
  sunk: string[];
  shots: Shot[];
  ready: boolean;
}

export interface PlayerStats {
  shots: number;
  hits: number;
  /** Versenkte gegnerische Schiffe */
  sunk: number;
  /** Eigene Schiffe, die noch schwimmen */
  shipsLeft: number;
}

/** Was EIN Spieler zu sehen bekommt. */
export interface View {
  phase: Phase;
  role: "player" | "spectator";
  fighters: string[];
  /** Dein Gegner (null bei Zuschauern) */
  opponent: string | null;
  size: number;
  fleet: ShipSpec[];
  rules: typeof RULES;
  /** Spielfelder pro Kämpfer (Sicht des Betrachters) */
  boards: Record<string, BoardView>;
  turn: string | null;
  /** Restzeit des aktuellen Zugs zum Zeitpunkt des Sendens (ms) */
  turnRemainingMs: number;
  lastShot: LastShot | null;
  stats: Record<string, PlayerStats>;
  winner: string | null;
  resignedBy: string | null;
}

// ------------------------------------------------------------------ Hilfen

function otherFighter(state: State, playerId: string): string {
  return state.fighters[0] === playerId ? state.fighters[1] : state.fighters[0];
}

function hitSet(side: Side): Set<number> {
  return new Set(side.incoming.filter((s) => s.hit).map((s) => s.cell));
}

/** Zufällige, regelkonforme Aufstellung der ganzen Flotte. */
export function randomFleet(random: () => number): PlacedShip[] {
  for (let attempt = 0; attempt < 200; attempt++) {
    const ships: PlacedShip[] = [];
    let ok = true;
    for (const spec of FLEET) {
      let placed = false;
      for (let tries = 0; tries < 300 && !placed; tries++) {
        const o: Orientation = random() < 0.5 ? "h" : "v";
        const maxX = o === "h" ? SIZE - spec.size : SIZE - 1;
        const maxY = o === "v" ? SIZE - spec.size : SIZE - 1;
        const ship: PlacedShip = {
          id: spec.id,
          o,
          x: Math.floor(random() * (maxX + 1)),
          y: Math.floor(random() * (maxY + 1)),
        };
        if (placementError(ships, ship) === null) {
          ships.push(ship);
          placed = true;
        }
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) return ships;
  }
  throw new Error("Keine Aufstellung gefunden");
}

function startTurn(state: State, playerId: string, ctx: GameContext): void {
  state.turn = playerId;
  state.turnStartedAt = ctx.now();
}

function statsOf(state: State, playerId: string): PlayerStats {
  const target = state.sides[otherFighter(state, playerId)];
  const own = state.sides[playerId];
  const hits = target.incoming.filter((s) => s.hit).length;
  return {
    shots: target.incoming.length,
    hits,
    sunk: sunkIds(target.ships, hitSet(target)).size,
    shipsLeft: own.ships.length ? own.ships.length - sunkIds(own.ships, hitSet(own)).size : FLEET.length,
  };
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "schiffe",
    name: "Schiffe versenken",
    description: "Der Klassiker 1 gegen 1 – jeder auf seinem Handy. Weitere Spieler schauen zu.",
    icon: "🚢",
    thumbnail: "/schiffe/thumb.svg",
    minPlayers: 2,
    maxPlayers: 6,
  },

  // Host entfernt jemanden mitten in der Partie → zählt wie Aufgeben
  kickMove: { type: "resign" },
  setup(ctx) {
    const fighters = ctx.players.slice(0, 2).map((p) => p.id);
    const sides: Record<string, Side> = {};
    for (const id of fighters) sides[id] = { ships: [], ready: false, incoming: [] };
    return {
      phase: "placement",
      fighters,
      sides,
      turn: null,
      turnStartedAt: 0,
      winner: null,
      resignedBy: null,
      lastShot: null,
      seq: 0,
    };
  },

  validateMove(state, playerId, move, ctx) {
    // 1. Form prüfen – `move` kommt ungeprüft aus dem Netz
    if (typeof move !== "object" || move === null) return "Unbekannter Zug";
    const m = move as Record<string, unknown>;
    const side = state.sides[playerId];
    if (!side) return "Du schaust nur zu";
    if (state.phase === "over") return "Die Partie ist vorbei";

    switch (m.type) {
      case "place": {
        if (typeof m.shipId !== "string" || !shipSpec(m.shipId)) return "Unbekanntes Schiff";
        if (!isIntIn(m.x, SIZE) || !isIntIn(m.y, SIZE)) return "Ungültiges Feld";
        if (m.o !== "h" && m.o !== "v") return "Ungültige Ausrichtung";
        if (state.phase !== "placement") return "Die Schlacht läuft schon";
        if (side.ready) return "Nimm erst „Bereit“ zurück";
        return placementError(side.ships, { id: m.shipId, x: m.x, y: m.y, o: m.o });
      }
      case "remove":
        if (typeof m.shipId !== "string" || !shipSpec(m.shipId)) return "Unbekanntes Schiff";
        if (state.phase !== "placement") return "Die Schlacht läuft schon";
        if (side.ready) return "Nimm erst „Bereit“ zurück";
        return null;
      case "random":
      case "reset":
        if (state.phase !== "placement") return "Die Schlacht läuft schon";
        if (side.ready) return "Nimm erst „Bereit“ zurück";
        return null;
      case "ready":
        if (typeof m.ready !== "boolean") return "Ungültiger Zug";
        if (state.phase !== "placement") return "Die Schlacht läuft schon";
        if (m.ready && !fleetComplete(side.ships)) return "Stell erst alle Schiffe auf";
        return null;
      case "fire": {
        if (!isIntIn(m.cell, SIZE * SIZE)) return "Ungültiges Feld";
        if (state.phase !== "battle") return "Die Schlacht hat noch nicht begonnen";
        if (state.turn !== playerId) return "Du bist nicht dran";
        const target = state.sides[otherFighter(state, playerId)];
        if (target.incoming.some((s) => s.cell === m.cell)) return `Auf ${coord(m.cell)} hast du schon geschossen`;
        return null;
      }
      case "claimTurn":
        if (state.phase !== "battle") return "Die Schlacht läuft nicht";
        if (state.turn === playerId) return "Du bist doch dran";
        if (ctx.now() - state.turnStartedAt < RULES.turnLimitMs) return "Die Zeit ist noch nicht abgelaufen";
        return null;
      case "resign":
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const side = state.sides[playerId];
    switch (move.type) {
      case "place": {
        const ship: PlacedShip = { id: move.shipId, x: move.x, y: move.y, o: move.o };
        side.ships = [...side.ships.filter((s) => s.id !== ship.id), ship];
        break;
      }
      case "remove":
        side.ships = side.ships.filter((s) => s.id !== move.shipId);
        break;
      case "random":
        side.ships = randomFleet(ctx.random);
        break;
      case "reset":
        side.ships = [];
        break;
      case "ready": {
        side.ready = move.ready;
        if (state.fighters.every((id) => state.sides[id].ready)) {
          state.phase = "battle";
          startTurn(state, state.fighters[Math.floor(ctx.random() * 2)], ctx);
        }
        break;
      }
      case "fire": {
        const targetId = otherFighter(state, playerId);
        const target = state.sides[targetId];
        const shipHit = target.ships.find((s) => cellsOf(s)?.includes(move.cell));
        target.incoming.push({ cell: move.cell, hit: !!shipHit });
        const hits = hitSet(target);
        const sunkNow = shipHit && sunkIds([shipHit], hits).size > 0;
        state.lastShot = {
          seq: ++state.seq,
          by: playerId,
          target: targetId,
          cell: move.cell,
          result: sunkNow ? "sunk" : shipHit ? "hit" : "miss",
          shipId: sunkNow ? shipHit.id : null,
        };
        if (sunkIds(target.ships, hits).size === target.ships.length) {
          state.phase = "over";
          state.winner = playerId;
          state.turn = null;
        } else if (!(shipHit && RULES.extraShotOnHit)) {
          startTurn(state, targetId, ctx);
        } else {
          startTurn(state, playerId, ctx);
        }
        break;
      }
      case "claimTurn":
        startTurn(state, playerId, ctx);
        break;
      case "resign":
        state.phase = "over";
        state.resignedBy = playerId;
        state.winner = otherFighter(state, playerId);
        state.turn = null;
        break;
    }
    return state;
  },

  getView(state, playerId, ctx) {
    const isFighter = state.fighters.includes(playerId);
    const boards: Record<string, BoardView> = {};
    for (const id of state.fighters) {
      const side = state.sides[id];
      const sunk = sunkIds(side.ships, hitSet(side));
      // ★ Geheimhaltung: fremde Schiffe nur, wenn versenkt – oder wenn die Partie vorbei ist.
      const showAll = id === playerId || state.phase === "over";
      boards[id] = {
        ships: (showAll ? side.ships : side.ships.filter((s) => sunk.has(s.id))).map((s) => ({ ...s })),
        sunk: [...sunk],
        shots: side.incoming.map((s) => ({ ...s })),
        ready: side.ready,
      };
    }
    const stats: Record<string, PlayerStats> = {};
    for (const id of state.fighters) stats[id] = statsOf(state, id);
    return {
      phase: state.phase,
      role: isFighter ? "player" : "spectator",
      fighters: [...state.fighters],
      opponent: isFighter ? otherFighter(state, playerId) : null,
      size: SIZE,
      fleet: FLEET.map((s) => ({ ...s })),
      rules: { ...RULES },
      boards,
      turn: state.turn,
      turnRemainingMs:
        state.phase === "battle" ? Math.max(0, RULES.turnLimitMs - (ctx.now() - state.turnStartedAt)) : 0,
      lastShot: state.lastShot ? { ...state.lastShot } : null,
      stats,
      winner: state.winner,
      resignedBy: state.resignedBy,
    };
  },

  getResult(state, ctx) {
    if (state.phase !== "over" || !state.winner) return null;
    const name = (id: string | null) => ctx.players.find((p) => p.id === id)?.name ?? "?";
    if (state.resignedBy) {
      return { winners: [state.winner], message: `${name(state.resignedBy)} hat aufgegeben.` };
    }
    const s = statsOf(state, state.winner);
    const quote = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
    return {
      winners: [state.winner],
      message: `${name(state.winner)} hat die ganze Flotte versenkt – mit ${s.shots} Schüssen (${quote} % Treffer).`,
    };
  },
});
