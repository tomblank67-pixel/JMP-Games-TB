/**
 * „Strich-Imposter“ – alle malen gemeinsam ein Bild, Strich für Strich.
 * Einer kennt den Begriff nicht: der Imposter.
 *
 * Ablauf (Phase im Zustand):
 *   prep   – Host stellt ein, ob der Imposter die Kategorie als Hinweis bekommt, und startet
 *   reveal – jeder sieht seine Karte (Begriff bzw. „Du bist der Imposter“), dann „Bereit“
 *   draw   – reihum je EIN Strich ohne abzusetzen, ROUNDS Runden lang
 *   vote   – alle stimmen gleichzeitig ab (geheim, aufgedeckt wird erst am Ende)
 *   guess  – nur wenn der Imposter erwischt wurde: er darf den Begriff raten
 *   done   – Auflösung (Raum geht auf „finished“)
 *
 * Erwischt = der Imposter hat allein die meisten Stimmen. Bei Gleichstand oder wenn
 * ein Unschuldiger vorne liegt, gewinnt der Imposter.
 *
 * Geheim bleibt: wer der Imposter ist (bis nach der Abstimmung), der Begriff für den
 * Imposter (bis zur Auflösung) und wer wen gewählt hat (bis alle abgestimmt haben).
 */
import { defineGame, type GameContext } from "../types";
import {
  GUESS_MS,
  MAX_GUESS,
  POINTS_CREW,
  POINTS_IMPOSTER,
  REVEAL_MS,
  ROUNDS,
  TURN_MS,
  VOTE_MS,
  guessMatches,
  strokeError,
} from "./rules";
import { TERMS } from "./words";

export type Phase = "prep" | "reveal" | "draw" | "vote" | "guess" | "done";

export interface Stroke {
  /** Spieler-ID */
  by: string;
  /** flach: [x0, y0, x1, y1, …] in 0..BOARD; leer = Zug verfallen */
  pts: number[];
}

export interface State {
  phase: Phase;
  /** Bekommt der Imposter die Kategorie als Hinweis? */
  hint: boolean;
  /** Index in TERMS */
  term: number;
  imposter: string;
  /** Zeichen-Reihenfolge (Spieler-IDs) */
  order: string[];
  /** Laufender Zug: 0 .. order.length*ROUNDS-1 */
  turn: number;
  /** alle Züge in Reihenfolge (auch verfallene, mit leerem pts) */
  strokes: Stroke[];
  ready: string[];
  /** Wähler → Gewählter */
  votes: Record<string, string>;
  accused: string | null;
  guess: string | null;
  guessCorrect: boolean | null;
  winner: "imposter" | "crew" | null;
  /** Punktestand über mehrere Partien */
  scores: Record<string, number>;
  /** in dieser Partie dazugekommen */
  gained: Record<string, number>;
  /** Zuletzt gespielte Begriffe (Indizes) – werden nicht so bald wiederholt */
  recent: number[];
  /** Zeitlimit der aktuellen Phase (Serverzeit) oder 0 */
  deadline: number;
}

export type Move =
  | { type: "hint"; on: boolean }
  | { type: "go" }
  | { type: "ready" }
  | { type: "stroke"; pts: number[] }
  | { type: "vote"; target: string }
  | { type: "guess"; text: string };

export interface View {
  phase: Phase;
  hostId: string | null;
  hint: boolean;
  /** Serverzeit beim Erstellen der Sicht (für den Countdown) */
  serverNow: number;
  deadline: number;
  you: { imposter: boolean };
  /** Begriff – nur für Mitspieler, für alle erst bei der Auflösung */
  word: string | null;
  /** Kategorie – Mitspieler immer, Imposter nur mit Hinweis, bei der Auflösung alle */
  category: string | null;
  order: string[];
  rounds: number;
  /** 1-basiert, für die Anzeige */
  round: number;
  /** Wer gerade zeichnet (nur in „draw“) */
  current: string | null;
  /** Wie viele Züge es insgesamt gibt / schon gab */
  turns: number;
  turn: number;
  strokes: Stroke[];
  ready: string[];
  /** Wer schon abgestimmt hat (nicht wen!) */
  voted: string[];
  myVote: string | null;
  /** Alle Stimmen – erst nach der Abstimmung */
  votes: Record<string, string> | null;
  /** Imposter – erst nach der Abstimmung */
  imposter: string | null;
  accused: string | null;
  guess: string | null;
  guessCorrect: boolean | null;
  winner: State["winner"];
  scores: Record<string, number>;
  gained: Record<string, number> | null;
}

/** Was beim „Nochmal spielen“ erhalten bleibt */
interface Carry {
  hint: boolean;
  scores: Record<string, number>;
  recent: number[];
}

/** So viele zuletzt gespielte Begriffe werden ausgelassen */
const RECENT_KEEP = 40;

function isHost(playerId: string, ctx: GameContext): boolean {
  return ctx.hostId ? ctx.hostId === playerId : ctx.players[0]?.id === playerId;
}

function readCarry(raw: unknown): Carry {
  const c = (raw ?? {}) as Partial<Carry>;
  const scores: Record<string, number> = {};
  if (c.scores && typeof c.scores === "object") {
    for (const [id, v] of Object.entries(c.scores)) if (typeof v === "number" && Number.isFinite(v)) scores[id] = v;
  }
  const recent = Array.isArray(c.recent)
    ? c.recent.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < TERMS.length).slice(-RECENT_KEEP)
    : [];
  return { hint: c.hint !== false, scores, recent };
}

const pick = <T>(list: T[], random: () => number): T => list[Math.floor(random() * list.length)];

function isPlayer(id: unknown, ctx: GameContext): id is string {
  return typeof id === "string" && ctx.players.some((p) => p.id === id);
}

function totalTurns(state: State): number {
  return state.order.length * ROUNDS;
}

function currentDrawer(state: State): string | null {
  return state.phase === "draw" ? (state.order[state.turn % state.order.length] ?? null) : null;
}

// ------------------------------------------------------------------ Phasenwechsel

function startDraw(state: State, ctx: GameContext): void {
  state.phase = "draw";
  state.turn = 0;
  state.deadline = ctx.now() + TURN_MS;
}

function nextTurn(state: State, ctx: GameContext): void {
  state.turn++;
  if (state.turn >= totalTurns(state)) {
    state.phase = "vote";
    state.deadline = ctx.now() + VOTE_MS;
  } else {
    state.deadline = ctx.now() + TURN_MS;
  }
}

/** Abstimmung auswerten: erwischt nur, wenn der Imposter allein vorne liegt. */
function finishVote(state: State, ctx: GameContext): void {
  const tally: Record<string, number> = {};
  for (const target of Object.values(state.votes)) tally[target] = (tally[target] ?? 0) + 1;
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter((id) => tally[id] === max);
  state.accused = max > 0 && top.length === 1 ? top[0] : null;
  if (state.accused === state.imposter) {
    state.phase = "guess";
    state.deadline = ctx.now() + GUESS_MS;
  } else {
    finish(state, "imposter", ctx);
  }
}

function finish(state: State, winner: "imposter" | "crew", ctx: GameContext): void {
  state.phase = "done";
  state.deadline = 0;
  state.winner = winner;
  state.gained = {};
  for (const p of ctx.players) {
    const pts =
      winner === "imposter" ? (p.id === state.imposter ? POINTS_IMPOSTER : 0) : p.id === state.imposter ? 0 : POINTS_CREW;
    state.gained[p.id] = pts;
    state.scores[p.id] = (state.scores[p.id] ?? 0) + pts;
  }
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "strich",
    name: "Strich-Imposter",
    description: "Alle malen reihum ein Bild – nur einer kennt den Begriff nicht. Wer ist der Imposter?",
    icon: "🖍️",
    thumbnail: "/strich/thumb.svg",
    minPlayers: 3,
    maxPlayers: 10,
    rules: [
      "Alle sehen denselben Begriff – nur der Imposter nicht.",
      "Reihum malt jeder einen Strich, ohne abzusetzen – 2 Runden lang.",
      "Deutlich genug für die anderen, aber nicht so deutlich, dass der Imposter es errät.",
      "Dann stimmen alle gleichzeitig ab. Erwischt? Dann darf der Imposter den Begriff raten.",
    ],
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    const scores: Record<string, number> = {};
    for (const p of ctx.players) scores[p.id] = carry.scores[p.id] ?? 0;

    // Begriff: möglichst keiner der zuletzt gespielten
    const fresh = TERMS.map((_, i) => i).filter((i) => !carry.recent.includes(i));
    const term = pick(fresh.length ? fresh : TERMS.map((_, i) => i), ctx.random);

    const ids = ctx.players.map((p) => p.id);
    const imposter = pick(ids, ctx.random);
    // Reihenfolge = Sitzplätze, beginnend bei einem zufälligen Mitspieler
    // (der Imposter fängt nie an – er hätte sonst gar nichts, woran er sich halten kann).
    const crew = ids.filter((id) => id !== imposter);
    const first = ids.indexOf(pick(crew, ctx.random));
    const order = [...ids.slice(first), ...ids.slice(0, first)];

    return {
      phase: "prep",
      hint: carry.hint,
      term,
      imposter,
      order,
      turn: 0,
      strokes: [],
      ready: [],
      votes: {},
      accused: null,
      guess: null,
      guessCorrect: null,
      winner: null,
      scores,
      gained: {},
      recent: [...carry.recent, term].slice(-RECENT_KEEP),
      deadline: 0,
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    switch (m.type) {
      case "hint":
        if (state.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host stellt das ein";
        if (typeof m.on !== "boolean") return "Ungültige Einstellung";
        return null;
      case "go":
        if (state.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host kann starten";
        return null;
      case "ready":
        if (state.phase !== "reveal") return "Gerade nicht";
        if (state.ready.includes(playerId)) return "Du bist schon bereit";
        return null;
      case "stroke":
        if (state.phase !== "draw") return "Gerade wird nicht gezeichnet";
        if (currentDrawer(state) !== playerId) return "Du bist nicht dran";
        return strokeError(m.pts);
      case "vote":
        if (state.phase !== "vote") return "Gerade wird nicht abgestimmt";
        if (state.votes[playerId]) return "Du hast schon abgestimmt";
        if (!isPlayer(m.target, ctx)) return "Diesen Spieler gibt es nicht";
        if (m.target === playerId) return "Du kannst nicht für dich selbst stimmen";
        return null;
      case "guess":
        if (state.phase !== "guess") return "Gerade wird nicht geraten";
        if (playerId !== state.imposter) return "Nur der Imposter darf raten";
        if (typeof m.text !== "string" || !m.text.trim()) return "Bitte einen Begriff eingeben";
        if (m.text.length > MAX_GUESS) return "Das ist zu lang";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    switch (move.type) {
      case "hint":
        state.hint = move.on;
        break;
      case "go":
        state.phase = "reveal";
        state.deadline = ctx.now() + REVEAL_MS;
        break;
      case "ready":
        state.ready.push(playerId);
        if (ctx.players.every((p) => state.ready.includes(p.id))) startDraw(state, ctx);
        break;
      case "stroke":
        state.strokes.push({ by: playerId, pts: move.pts.slice() });
        nextTurn(state, ctx);
        break;
      case "vote":
        state.votes[playerId] = move.target;
        if (ctx.players.every((p) => state.votes[p.id])) finishVote(state, ctx);
        break;
      case "guess": {
        const text = move.text.trim().slice(0, MAX_GUESS);
        state.guess = text;
        const others = TERMS.flatMap((t, i) => (i === state.term ? [] : t.accepted));
        state.guessCorrect = guessMatches(text, TERMS[state.term].accepted, others);
        finish(state, state.guessCorrect ? "imposter" : "crew", ctx);
        break;
      }
    }
    return state;
  },

  getView(state, playerId, ctx) {
    const term = TERMS[state.term];
    const amImposter = playerId === state.imposter;
    const revealed = state.phase === "done";
    const afterVote = state.phase === "guess" || state.phase === "done";
    const showTerm = state.phase !== "prep" && (revealed || !amImposter);
    return {
      phase: state.phase,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      hint: state.hint,
      serverNow: ctx.now(),
      deadline: state.deadline,
      you: { imposter: state.phase !== "prep" && amImposter },
      word: showTerm ? term.word : null,
      category: state.phase === "prep" ? null : showTerm || state.hint ? term.category : null,
      order: state.order,
      rounds: ROUNDS,
      round: Math.min(ROUNDS, Math.floor(state.turn / Math.max(1, state.order.length)) + 1),
      current: currentDrawer(state),
      turns: totalTurns(state),
      turn: state.turn,
      strokes: state.strokes,
      ready: state.ready,
      voted: Object.keys(state.votes),
      myVote: state.votes[playerId] ?? null,
      votes: afterVote ? state.votes : null,
      imposter: afterVote ? state.imposter : null,
      accused: afterVote ? state.accused : null,
      guess: revealed ? state.guess : null,
      guessCorrect: revealed ? state.guessCorrect : null,
      winner: state.winner,
      scores: state.scores,
      gained: revealed ? state.gained : null,
    };
  },

  getResult(state, ctx) {
    if (state.phase !== "done") return null;
    const name = (id: string | null) => ctx.players.find((p) => p.id === id)?.name ?? "?";
    const word = TERMS[state.term].word;
    const imp = name(state.imposter);
    if (state.winner === "imposter") {
      const winners = [state.imposter];
      if (state.accused === state.imposter) {
        return { winners, message: `${imp} wurde erwischt, hat aber „${word}“ erraten!` };
      }
      return {
        winners,
        message: state.accused
          ? `${name(state.accused)} war unschuldig – ${imp} war der Imposter! Begriff: „${word}“.`
          : `Keine Mehrheit – ${imp} war der Imposter und kommt davon! Begriff: „${word}“.`,
      };
    }
    return {
      winners: ctx.players.filter((p) => p.id !== state.imposter).map((p) => p.id),
      message: `${imp} wurde erwischt und lag daneben. Der Begriff war „${word}“.`,
    };
  },

  nextDeadline(state) {
    return state.phase === "reveal" || state.phase === "draw" || state.phase === "vote" || state.phase === "guess"
      ? state.deadline
      : null;
  },

  onTimeout(state, ctx) {
    switch (state.phase) {
      case "reveal":
        startDraw(state, ctx);
        break;
      case "draw": {
        // Zeit abgelaufen → Zug verfällt (leerer Strich), der Nächste ist dran
        const by = currentDrawer(state);
        if (by) state.strokes.push({ by, pts: [] });
        nextTurn(state, ctx);
        break;
      }
      case "vote":
        // Wer nicht abgestimmt hat, enthält sich
        finishVote(state, ctx);
        break;
      case "guess":
        state.guess = null;
        state.guessCorrect = false;
        finish(state, "crew", ctx);
        break;
      default:
        state.deadline = 0;
    }
    return state;
  },

  carryOver(state): Carry {
    return { hint: state.hint, scores: state.scores, recent: state.recent };
  },
});
