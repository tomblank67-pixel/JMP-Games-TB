/**
 * „Fuchs im Anflug“ – Reaktionsspiel für 1–4 Spieler (Bots füllen auf).
 *
 * Ein Fuchs kreist im Fass-Flieger um die Windmühle und will Hühner stibitzen. Wer seine Wippe im
 * richtigen Moment drückt, schleudert ihn weg. Wer als Letzter noch Hühner hat, gewinnt die Runde.
 *
 * Ablauf: prep (Einstellungen, „Bereit“) → fly → board (Zwischenstand) → fly → … → done
 *
 * Fair trotz Netzweg: Die Flugbahn ist eine Funktion der Serverzeit (logic.ts). Der Browser schickt beim
 * Drücken den Zeitpunkt mit, den er angezeigt hat (`at`); der Server lässt ihn nur im Rahmen von
 * GRACE in der Vergangenheit gelten und entscheidet dann. Treffer werden erst danach endgültig.
 */
import { defineGame, type GameContext } from "../types";
import {
  GRACE,
  advance,
  makeBot,
  newFlight,
  nextEventAt,
  press,
  type BotLevel,
  type Flight,
  type SeatKind,
  type Tempo,
} from "./logic";

export interface Config {
  bots: number;
  level: BotLevel;
  tempo: Tempo;
  /** Rundensiege bis zum Gesamtsieg */
  goal: number;
}
export const GOALS = [1, 2, 3];

export interface Seat {
  kind: SeatKind;
  id: string | null;
  name: string;
}

export interface State {
  phase: "prep" | "fly" | "board" | "done";
  config: Config;
  ready: string[];
  seats: Seat[];
  wins: number[];
  round: number;
  flight: Flight | null;
  /** Wann es von selbst weitergeht (board) */
  nextAt: number;
  champion: number | null;
}

export type Move =
  | { type: "config"; config: Partial<Config> }
  | { type: "ready"; ready: boolean }
  | { type: "go" }
  | { type: "press"; at: number }
  | { type: "next" }
  | { type: "bail" };

export interface View extends State {
  hostId: string;
  mySeat: number | null;
  /** Serverzeit beim Verschicken */
  now: number;
}

const COUNTDOWN = 3200;
const OVER_MS = 3200;
const BOARD_MS = 7000;
/** So weit darf `at` höchstens vor bzw. hinter der Serveruhr liegen */
const MAX_AHEAD = 80;
const BOT_NAMES = ["Bauer Bodo", "Oma Gerda", "Knecht Knut"];
/** Verteilung rund um die Insel: zwei Spieler sitzen sich gegenüber */
const PLACES: Record<number, number[]> = { 1: [0], 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] };

const hostOf = (ctx: GameContext) =>
  ctx.hostId && ctx.players.some((p) => p.id === ctx.hostId) ? ctx.hostId : (ctx.players[0]?.id ?? "");

function configError(c: unknown, players: number): string | null {
  if (!c || typeof c !== "object") return "Ungültige Einstellung";
  const o = c as Record<string, unknown>;
  if (o.bots !== undefined && (!Number.isInteger(o.bots) || (o.bots as number) < 0 || (o.bots as number) > 4 - players)) return "So viele Bots passen nicht";
  if (o.level !== undefined && !["easy", "normal", "hard"].includes(o.level as string)) return "Ungültige Bot-Stärke";
  if (o.tempo !== undefined && !["slow", "normal", "turbo"].includes(o.tempo as string)) return "Ungültiges Tempo";
  if (o.goal !== undefined && !GOALS.includes(o.goal as number)) return "Ungültige Rundenzahl";
  return null;
}

/** Nur bekannte Felder übernehmen */
function merge(base: Config, c: Partial<Config>): Config {
  return { bots: c.bots ?? base.bots, level: c.level ?? base.level, tempo: c.tempo ?? base.tempo, goal: c.goal ?? base.goal };
}

function seatsFor(state: State, ctx: GameContext): Seat[] {
  const list: Seat[] = ctx.players.slice(0, 4).map((p) => ({ kind: "human", id: p.id, name: p.name }));
  for (let i = 0; i < state.config.bots && list.length < 4; i++) list.push({ kind: "bot", id: null, name: BOT_NAMES[i] });
  const seats: Seat[] = [0, 1, 2, 3].map(() => ({ kind: "empty", id: null, name: "" }));
  PLACES[list.length].forEach((place, i) => (seats[place] = list[i]));
  return seats;
}

function startRound(s: State, ctx: GameContext): void {
  s.round++;
  s.phase = "fly";
  const seed = Math.floor(ctx.random() * 2 ** 31);
  s.flight = newFlight(s.seats.map((x) => x.kind), seed, s.config.tempo, s.config.level, ctx.now() + COUNTDOWN);
}

/** Alles nachholen, was bis jetzt feststeht */
function step(s: State, ctx: GameContext): void {
  const now = ctx.now();
  if (s.phase === "fly" && s.flight) {
    advance(s.flight, now);
    const w = s.flight.winner;
    if (w !== null && now >= s.flight.overAt + OVER_MS) {
      s.wins[w]++;
      if (s.wins[w] >= s.config.goal) {
        s.champion = w;
        s.phase = "done";
      } else {
        s.phase = "board";
        s.nextAt = now + BOARD_MS;
      }
    }
  } else if (s.phase === "board" && now >= s.nextAt) startRound(s, ctx);
}

const seatOf = (s: State, id: string) => {
  const i = s.seats.findIndex((x) => x.kind === "human" && x.id === id);
  return i < 0 ? null : i;
};

export default defineGame<State, Move, View>({
  meta: {
    id: "fuchs",
    name: "Fuchs im Anflug",
    description: "Der Fuchs kreist im Fass-Flieger – hau auf die Wippe und rette deine Hühner!",
    icon: "🦊",
    thumbnail: "/fuchs/thumb.webp",
    rules: [
      "Der Fuchs kreist um die Windmühle. Kommt er tief auf deinen Hof zu: Wippe drücken (tippen oder Leertaste)!",
      "Gut getroffen fliegt er im hohen Bogen weiter. Perfekt getroffen macht er einen Looping – oder kehrt um.",
      "Verpasst? Dann ist eins deiner 3 Hühner weg. Zu frühes Drücken sperrt die Wippe kurz.",
      "3 perfekte Treffer = 3 Goldeier: Ein verlorenes Huhn kommt zurück.",
      "Wer als Letzter noch Hühner hat, gewinnt die Runde. Es wird immer schneller!",
    ],
    minPlayers: 1,
    maxPlayers: 4,
  },

  kickMove: { type: "bail" },

  setup(ctx) {
    const n = ctx.players.length;
    let config: Config = { bots: n === 1 ? 3 : 0, level: "normal", tempo: "normal", goal: 2 };
    const c = ctx.carry as { config?: Partial<Config> } | null | undefined;
    if (c?.config && typeof c.config === "object") {
      const bots = Math.min(4 - n, Math.max(n === 1 ? 1 : 0, Number(c.config.bots) || 0));
      const wanted = { ...c.config, bots };
      if (configError(wanted, n) === null) config = merge(config, wanted);
    }
    const s: State = { phase: "prep", config, ready: [], seats: [], wins: [0, 0, 0, 0], round: 0, flight: null, nextAt: 0, champion: null };
    s.seats = seatsFor(s, ctx);
    return s;
  },

  validateMove(state, playerId, move, ctx) {
    if (!move || typeof move !== "object") return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const isHost = playerId === hostOf(ctx);
    switch (m.type) {
      case "config":
        if (!isHost) return "Das darf nur der Host";
        if (state.phase !== "prep") return "Nur vor dem Start möglich";
        return configError(m.config, ctx.players.length);
      case "ready":
        if (state.phase !== "prep") return "Nur vor dem Start möglich";
        return typeof m.ready === "boolean" ? null : "Ungültiger Zug";
      case "go":
        if (!isHost) return "Nur der Host kann starten";
        if (state.phase !== "prep") return "Läuft schon";
        return ctx.players.length + state.config.bots < 2 ? "Allein geht's nicht – nimm einen Bot dazu" : null;
      case "press":
        // Zu spät angekommene Drücker sind kein Fehler – applyMove ignoriert sie still
        return typeof m.at === "number" && Number.isFinite(m.at) ? null : "Ungültiger Zug";
      case "next":
        if (!isHost) return "Das darf nur der Host";
        return state.phase === "board" ? null : "Gerade nicht möglich";
      case "bail":
        return state.phase === "done" ? "Schon vorbei" : null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    step(state, ctx);
    const now = ctx.now();
    switch (move.type) {
      case "config":
        state.config = merge(state.config, move.config);
        state.seats = seatsFor(state, ctx);
        break;
      case "ready":
        state.ready = state.ready.filter((id) => id !== playerId);
        if (move.ready) state.ready.push(playerId);
        break;
      case "go":
        state.seats = seatsFor(state, ctx);
        startRound(state, ctx);
        break;
      case "press": {
        const seat = seatOf(state, playerId);
        if (state.phase !== "fly" || !state.flight || seat === null) break;
        press(state.flight, seat, Math.max(now - GRACE - 100, Math.min(now + MAX_AHEAD, move.at)));
        break;
      }
      case "next":
        if (state.phase === "board") startRound(state, ctx);
        break;
      case "bail": {
        const seat = seatOf(state, playerId);
        if (seat === null) break;
        state.seats[seat] = { kind: "bot", id: null, name: `${state.seats[seat].name} 🤖` };
        if (state.flight) makeBot(state.flight, seat);
        break;
      }
    }
    return state;
  },

  nextDeadline(state) {
    if (state.phase === "board") return state.nextAt;
    if (state.phase !== "fly" || !state.flight) return null;
    return state.flight.winner !== null ? state.flight.overAt + OVER_MS : nextEventAt(state.flight);
  },

  onTimeout(state, ctx) {
    step(state, ctx);
    return state;
  },

  getView(state, playerId, ctx) {
    return { ...state, hostId: hostOf(ctx), mySeat: seatOf(state, playerId), now: ctx.now() };
  },

  getResult(state) {
    if (state.phase !== "done" || state.champion === null) return null;
    const seat = state.seats[state.champion];
    return {
      winners: seat.kind === "human" && seat.id ? [seat.id] : [],
      message: `🐔 ${seat.name} hat den Hühnerstall am besten verteidigt!`,
      title: seat.kind === "bot" ? "Der Bot war schneller!" : undefined,
    };
  },

  carryOver(state) {
    return { config: state.config };
  },
});
