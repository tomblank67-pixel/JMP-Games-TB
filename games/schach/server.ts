/**
 * Schach – Server-Logik.
 *
 * Ablauf (`stage` im Zustand):
 *   "config" → der Host wählt den Modus:
 *                online – 1 gegen 1, jeder am eigenen Handy (weitere Spieler schauen zu)
 *                local  – „Ein Handy“: Weiß und Schwarz abwechselnd am selben Gerät
 *                bot    – gegen den Computer (Stärke + Farbe wählbar)
 *   "play"   → Züge, Zurücknahme, Remis-Angebot, Aufgeben
 *   "over"   → Ergebnis (der Rahmen zeigt es an)
 *
 * Der Bot rechnet im Browser des Menschen, der gegen ihn spielt (siehe ./bot.ts), und
 * schickt dessen Zug als `{ type: "bot" }`. Der Server prüft auch diese Züge vollständig.
 *
 * Gespeichert wird je Halbzug die Stellung als FEN – so braucht ein Zug nur die aktuelle
 * Stellung (wenig CPU) und Zurücknehmen ist trivial. Die Sicht enthält nur die UCI-Züge;
 * der Browser spielt sie mit ./engine.ts nach (Zugliste, Animation, legale Felder).
 */
import { defineGame, type GameContext } from "../types";
import {
  START_FEN,
  findMove,
  fromFen,
  inCheck,
  insufficientMaterial,
  legalMoves,
  makeMove,
  positionKey,
  toFen,
  type Color,
  type Outcome,
} from "./engine";
import { evaluateFor, type Level } from "./bot";

export type { Level };
export type Mode = "online" | "local" | "bot";
export type ColorChoice = "w" | "b" | "random";
export type Side = "w" | "b";
export type Stage = "config" | "play" | "over";

export interface Config {
  mode: Mode;
  level: Level;
  /** Farbe des Hosts (online) bzw. des Menschen (Bot) */
  color: ColorChoice;
  /** Gegner im Online-Modus (Spieler-ID) */
  opponent: string | null;
}

export type EndReason = Outcome | "resign" | "agreement";

export interface End {
  reason: EndReason;
  /** Gewinnerfarbe, null = Remis */
  winner: Side | null;
}

export interface Offer {
  kind: "draw" | "undo";
  by: string;
}

/** Kurze Meldung (z. B. „Remis abgelehnt“) – die UI zeigt sie einmal als Toast. */
export interface Notice {
  seq: number;
  text: string;
  /** Nur für diesen Spieler (null = alle) */
  to: string | null;
}

/** Vollständiger Zustand (nichts davon ist geheim – Schach ist ein offenes Spiel). */
export interface State {
  stage: Stage;
  config: Config;
  /** Spieler-ID für Weiß/Schwarz; null = Bot. Bei „local“ beide gleich. */
  white: string | null;
  black: string | null;
  /** Gespielte Züge (UCI) */
  moves: string[];
  /** Stellung nach jedem Halbzug (Index 0 = Start) */
  fens: string[];
  offer: Offer | null;
  end: End | null;
  notice: Notice | null;
  seq: number;
}

export type Move =
  | { type: "begin"; mode: Mode; level: Level; color: ColorChoice; opponent: string | null }
  | { type: "move"; uci: string; ply: number }
  | { type: "bot"; uci: string; ply: number }
  | { type: "undo" }
  | { type: "draw" }
  | { type: "answer"; accept: boolean }
  | { type: "cancel" }
  | { type: "resign" };

export interface View {
  stage: Stage;
  /** Voreinstellung für das Auswahl-Formular (letzte Partie) */
  config: Config;
  /** Darfst du den Modus wählen? */
  canConfigure: boolean;
  mode: Mode;
  level: Level;
  white: string | null;
  black: string | null;
  /** Farben, die DU ziehen darfst ([] = Zuschauer) */
  myColors: Side[];
  /** Rechnet dein Browser die Bot-Züge? */
  botDriver: boolean;
  moves: string[];
  offer: Offer | null;
  end: End | null;
  notice: Notice | null;
}

export const LEVELS: Level[] = ["easy", "medium", "hard"];
export const LEVEL_NAMES: Record<Level, string> = { easy: "Entspannt", medium: "Mittel", hard: "Stark" };
const MODES: Mode[] = ["online", "local", "bot"];
const COLOR_CHOICES: ColorChoice[] = ["w", "b", "random"];

// ------------------------------------------------------------------ Hilfen

function configurer(ctx: GameContext): string | null {
  // Host wählt; ist er nicht (mehr) Teil der Partie, der erste Spieler
  if (ctx.hostId && ctx.players.some((p) => p.id === ctx.hostId)) return ctx.hostId;
  return ctx.players[0]?.id ?? null;
}

function human(state: State): string | null {
  return state.white ?? state.black;
}

function colorsOf(state: State, playerId: string): Side[] {
  if (state.stage === "config") return [];
  const out: Side[] = [];
  if (state.white === playerId) out.push("w");
  if (state.black === playerId) out.push("b");
  return out;
}

function currentPos(state: State) {
  return fromFen(state.fens[state.fens.length - 1]);
}

function sideToMove(state: State): Side {
  return state.fens.length % 2 === 1 ? "w" : "b";
}

function notify(state: State, text: string, to: string | null = null): void {
  state.notice = { seq: ++state.seq, text, to };
}

function finish(state: State, reason: EndReason, winner: Side | null): void {
  state.stage = "over";
  state.end = { reason, winner };
  state.offer = null;
}

/** Zug ausführen und Partie-Ende (Matt, Patt, Remis-Regeln) prüfen. Vorher validiert! */
function play(state: State, uci: string): void {
  const pos = currentPos(state);
  const m = findMove(pos, uci);
  if (m === null) throw new Error("Zug nicht legal");
  makeMove(pos, m);
  state.moves.push(uci);
  state.fens.push(toFen(pos));
  state.offer = null; // ein Zug lehnt offene Angebote stillschweigend ab
  const legal = legalMoves(pos);
  if (!legal.length) {
    if (inCheck(pos)) finish(state, "checkmate", pos.turn === 0 ? "b" : "w");
    else finish(state, "stalemate", null);
    return;
  }
  if (insufficientMaterial(pos)) return finish(state, "insufficient", null);
  if (pos.halfmove >= 100) return finish(state, "fifty", null);
  // Dreifache Wiederholung: nur Stellungen seit dem letzten Bauernzug/Schlag können gleich sein
  const key = positionKey(pos);
  let same = 0;
  for (let i = Math.max(0, state.fens.length - 1 - pos.halfmove); i < state.fens.length; i++) {
    if (positionKey(fromFen(state.fens[i])) === key) same++;
  }
  if (same >= 3) finish(state, "repetition", null);
}

/** Halbzüge zurücknehmen, bis `player` wieder am Zug ist und einer seiner Züge weg ist. */
function takeBack(state: State, player: Side): void {
  let removedOwn = false;
  while (state.moves.length) {
    const mover: Side = state.moves.length % 2 === 1 ? "w" : "b";
    state.moves.pop();
    state.fens.pop();
    if (mover === player) removedOwn = true;
    if (removedOwn && sideToMove(state) === player) break;
  }
}

/** Hat `side` in dieser Partie schon einen Zug gemacht? */
function hasMoved(state: State, side: Side): boolean {
  return side === "w" ? state.moves.length >= 1 : state.moves.length >= 2;
}

function isConfig(x: unknown): x is Omit<Extract<Move, { type: "begin" }>, "type"> {
  if (typeof x !== "object" || x === null) return false;
  const c = x as Record<string, unknown>;
  return (
    MODES.includes(c.mode as Mode) &&
    LEVELS.includes(c.level as Level) &&
    COLOR_CHOICES.includes(c.color as ColorChoice) &&
    (c.opponent === null || typeof c.opponent === "string")
  );
}

function defaultConfig(ctx: GameContext): Config {
  const me = configurer(ctx);
  const other = ctx.players.find((p) => p.id !== me)?.id ?? null;
  const carry = ctx.carry as Partial<Config> | null | undefined;
  const base: Config = { mode: other ? "online" : "bot", level: "medium", color: "random", opponent: other };
  if (!carry || !isConfig(carry)) return base;
  const opponentOk = carry.opponent && carry.opponent !== me && ctx.players.some((p) => p.id === carry.opponent);
  return {
    mode: carry.mode === "online" && !other ? "bot" : carry.mode,
    level: carry.level,
    color: carry.color,
    opponent: opponentOk ? carry.opponent : other,
  };
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "schach",
    name: "Schach",
    description: "Das königliche Spiel – online 1 gegen 1, zu zweit an einem Handy oder gegen den Bot.",
    icon: "♟️",
    thumbnail: "/schach/thumb.svg",
    minPlayers: 1,
    maxPlayers: 8,
    rules: [
      "Allein? Spiel gegen den Bot (Entspannt, Mittel oder Stark) – oder zu zweit an einem Handy.",
      "Online: Jeder spielt am eigenen Handy, alle weiteren im Raum schauen zu.",
      "Figur antippen zeigt alle erlaubten Felder – dann Ziel antippen oder die Figur ziehen.",
      "Rochade, en passant und Umwandlung sind dabei. Remis, Zurücknehmen und Aufgeben unten in der Leiste.",
    ],
  },

  // Host entfernt jemanden mitten in der Partie → zählt wie Aufgeben
  kickMove: { type: "resign" },
  setup(ctx) {
    return {
      stage: "config",
      config: defaultConfig(ctx),
      white: null,
      black: null,
      moves: [],
      fens: [START_FEN],
      offer: null,
      end: null,
      notice: null,
      seq: 0,
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Unbekannter Zug";
    const m = move as Record<string, unknown>;
    if (state.stage === "over") return "Die Partie ist vorbei";

    if (m.type === "begin") {
      if (state.stage !== "config") return "Die Partie läuft schon";
      if (configurer(ctx) !== playerId) return "Nur der Host wählt den Modus";
      if (!isConfig(m)) return "Ungültige Einstellungen";
      if (m.mode === "online") {
        if (typeof m.opponent !== "string" || m.opponent === playerId) return "Wähle einen Gegner";
        if (!ctx.players.some((p) => p.id === m.opponent)) return "Dieser Spieler ist nicht in der Partie";
      }
      return null;
    }
    if (state.stage !== "play") return "Die Partie hat noch nicht begonnen";
    const mine = colorsOf(state, playerId);
    if (!mine.length) return "Du schaust nur zu";
    const turn = sideToMove(state);
    const mode = state.config.mode;

    switch (m.type) {
      case "move":
      case "bot": {
        if (typeof m.uci !== "string" || !Number.isInteger(m.ply)) return "Ungültiger Zug";
        if (m.ply !== state.moves.length) return "Das Brett hat sich inzwischen geändert";
        if (m.type === "bot") {
          if (mode !== "bot") return "Hier spielt kein Bot";
          if (mine.includes(turn)) return "Du bist selbst am Zug";
        } else if (!mine.includes(turn)) {
          return "Du bist nicht am Zug";
        }
        return findMove(currentPos(state), m.uci) === null ? "Dieser Zug ist nicht erlaubt" : null;
      }
      case "undo": {
        if (state.offer) return "Es gibt schon ein offenes Angebot";
        if (mode === "local") return state.moves.length ? null : "Noch kein Zug gespielt";
        return hasMoved(state, mine[0]) ? null : "Du hast noch keinen Zug gemacht";
      }
      case "draw":
        if (state.offer) return "Es gibt schon ein offenes Angebot";
        if (state.moves.length < 2) return "Remis gibt es erst nach dem ersten Zug";
        return null;
      case "answer":
        if (typeof m.accept !== "boolean") return "Ungültige Antwort";
        if (!state.offer) return "Es gibt kein offenes Angebot";
        if (state.offer.by === playerId) return "Das ist dein eigenes Angebot";
        return null;
      case "cancel":
        if (!state.offer || state.offer.by !== playerId) return "Kein eigenes Angebot offen";
        return null;
      case "resign":
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const mode = state.config.mode;
    const mine = colorsOf(state, playerId);
    switch (move.type) {
      case "begin": {
        const config: Config = { mode: move.mode, level: move.level, color: move.color, opponent: move.opponent };
        state.config = config;
        const hostSide: Side = config.color === "random" ? (ctx.random() < 0.5 ? "w" : "b") : config.color;
        if (config.mode === "local") {
          state.white = playerId;
          state.black = playerId;
        } else {
          const other = config.mode === "online" ? config.opponent : null;
          state.white = hostSide === "w" ? playerId : other;
          state.black = hostSide === "w" ? other : playerId;
        }
        state.stage = "play";
        break;
      }
      case "move":
      case "bot":
        play(state, move.uci);
        break;
      case "undo":
        if (mode === "online") {
          state.offer = { kind: "undo", by: playerId };
        } else if (mode === "local") {
          state.moves.pop();
          state.fens.pop();
        } else {
          takeBack(state, mine[0]);
        }
        break;
      case "draw":
        if (mode === "online") {
          state.offer = { kind: "draw", by: playerId };
        } else if (mode === "local") {
          finish(state, "agreement", null);
        } else {
          // Der Bot nimmt an, wenn er schlechter steht (oder die Partie schon sehr lang ist)
          const botColor: Color = state.white === null ? 0 : 1;
          const score = evaluateFor(currentPos(state), botColor);
          if (score < -80 || (state.moves.length > 120 && Math.abs(score) < 60)) {
            finish(state, "agreement", null);
          } else {
            notify(state, "🤖 Der Bot lehnt ab – er will weiterspielen.", playerId);
          }
        }
        break;
      case "answer": {
        const offer = state.offer!;
        state.offer = null;
        if (!move.accept) {
          notify(state, offer.kind === "draw" ? "Remis abgelehnt" : "Zurücknahme abgelehnt", offer.by);
          break;
        }
        if (offer.kind === "draw") finish(state, "agreement", null);
        else {
          takeBack(state, colorsOf(state, offer.by)[0]);
          notify(state, "Zug zurückgenommen");
        }
        break;
      }
      case "cancel":
        state.offer = null;
        break;
      case "resign": {
        // Am selben Handy gibt die Seite am Zug auf
        const loser: Side = mode === "local" ? sideToMove(state) : mine[0];
        finish(state, "resign", loser === "w" ? "b" : "w");
        break;
      }
    }
    return state;
  },

  getView(state, playerId, ctx) {
    const mine = colorsOf(state, playerId);
    return {
      stage: state.stage,
      config: { ...state.config },
      canConfigure: configurer(ctx) === playerId,
      mode: state.config.mode,
      level: state.config.level,
      white: state.white,
      black: state.black,
      myColors: mine,
      botDriver: state.stage !== "config" && state.config.mode === "bot" && human(state) === playerId,
      moves: [...state.moves],
      offer: state.offer ? { ...state.offer } : null,
      end: state.end ? { ...state.end } : null,
      notice: state.notice && (state.notice.to === null || state.notice.to === playerId) ? { ...state.notice } : null,
    };
  },

  getResult(state, ctx) {
    if (state.stage !== "over" || !state.end) return null;
    const name = (id: string | null) => ctx.players.find((p) => p.id === id)?.name ?? "?";
    const { reason, winner } = state.end;
    const colorName = (s: Side) => (s === "w" ? "Weiß" : "Schwarz");
    const why: Record<EndReason, string> = {
      checkmate: "Schachmatt!",
      resign: "Aufgegeben.",
      stalemate: "Patt – keine legalen Züge, aber kein Schach.",
      insufficient: "Zu wenig Material für ein Matt.",
      fifty: "50 Züge ohne Bauernzug oder Schlag.",
      repetition: "Dreimal dieselbe Stellung.",
      agreement: "Remis vereinbart.",
    };
    const mode = state.config.mode;
    if (!winner) return { winners: [], title: "🤝 Remis", message: why[reason] };
    const winnerId = winner === "w" ? state.white : state.black;
    const loserSide: Side = winner === "w" ? "b" : "w";
    const botWon = mode === "bot" && winnerId === null;
    let detail = why[reason];
    if (reason === "resign") {
      if (mode === "local") detail = `${colorName(loserSide)} gibt auf.`;
      else if (botWon) detail = "Du hast aufgegeben.";
      else detail = `${name(loserSide === "w" ? state.white : state.black)} gibt auf.`;
    }
    if (mode === "local") {
      return { winners: [], title: winner === "w" ? "♔ Weiß gewinnt" : "♚ Schwarz gewinnt", message: detail };
    }
    if (botWon) {
      return { winners: [], title: "🤖 Der Bot gewinnt", message: `${detail} (Stufe ${LEVEL_NAMES[state.config.level]})` };
    }
    return {
      winners: winnerId ? [winnerId] : [],
      message: `${detail} ${name(winnerId)} gewinnt mit ${colorName(winner)}.${mode === "bot" ? ` (Bot-Stufe ${LEVEL_NAMES[state.config.level]})` : ""}`,
    };
  },

  carryOver(state) {
    return { ...state.config };
  },
});

