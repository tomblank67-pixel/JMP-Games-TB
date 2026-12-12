/**
 * „Querbeet“ – Drift-Rennen auf einer endlosen Landstraße (Server-Logik).
 *
 * Alle fahren GLEICHZEITIG dieselbe Strecke: Der Server würfelt pro Runde einen Startwert
 * (`seed`), jeder Browser baut daraus dieselbe Straße und fährt seine eigene Physik
 * (client-engine.ts). Die anderen sieht man als Geister – deren Position läuft nur per
 * Relay (flüchtig, ungeprüft). Was zählt, meldet jeder Browser als Zug:
 *   progress – alle paar Sekunden Strecke + Punkte (Zwischenstand, Lebenszeichen)
 *   crash    – Fahrt vorbei: Strecke, Punkte, eingesammelte Münzen
 * Der Server begrenzt alles aufs physikalisch Mögliche (rules.ts → clampRun) und wertet.
 * Wer sich zu lange nicht meldet (Tab zu, Netz weg), wird mit dem letzten Stand gewertet.
 *
 * Ablauf: prep (Host wählt Modus/Runden) → race → board (Rundenergebnis) → race … → done
 * Modi: frei = jede Runde eine neue Strecke · tag = Tagesstrecke (für alle gleich, Rangliste im Konto)
 * Konto (takeSaves → Directory): Münzen für die Garage, Bestwert der Tagesstrecke.
 */
import { berlinDay } from "../kisten/daily";
import { defineGame, type GameContext } from "../types";
import { clampRun, coinsFor, daySeed, fmt } from "./rules";

export type Mode = "frei" | "tag";
export type Phase = "prep" | "race" | "board" | "done";

/** 0 = endlos (Host beendet) */
export const ROUND_OPTIONS = [1, 3, 5, 0];
/** Countdown vor dem Start */
export const START_DELAY_MS = 3500;
/** So lange ohne Lebenszeichen → Fahrt endet mit dem letzten Stand */
export const STALE_MS = 15_000;
/** So oft meldet der Browser seinen Zwischenstand */
export const PROGRESS_EVERY_MS = 3000;
/** Wer sich nach dem Start so lange gar nicht meldet, ist nicht dabei (z. B. entfernt, Tab zu) */
export const NO_SHOW_MS = 9000;

/** Bis wann muss sich dieser Fahrer spätestens wieder melden? */
function staleAt(r: Runner, startAt: number): number {
  return r.at === startAt ? startAt + NO_SHOW_MS : r.at + STALE_MS;
}

export interface Runner {
  alive: boolean;
  dist: number;
  score: number;
  /** letztes Lebenszeichen (Serverzeit) */
  at: number;
  why: string;
}

export interface RoundResult {
  id: string;
  dist: number;
  score: number;
  why: string;
}

export interface State {
  phase: Phase;
  mode: Mode;
  rounds: number;
  round: number;
  seed: number;
  /** Kalendertag der Tagesstrecke (deutsche Zeit) */
  day: string;
  startAt: number;
  runners: Record<string, Runner>;
  totals: Record<string, number>;
  best: Record<string, number>;
  /** Ergebnis der letzten Runde, bester zuerst */
  last: RoundResult[];
  /** fürs Konto, bis takeSaves sie abholt */
  saves: { playerId: string; data: { coins: number; score: number; day?: string } }[];
}

export type Move =
  | { type: "config"; mode?: Mode; rounds?: number }
  | { type: "start" }
  | { type: "progress"; round: number; dist: number; score: number }
  | { type: "crash"; round: number; dist: number; score: number; coins: number; why?: string }
  | { type: "quit" }
  | { type: "end" };

export interface View {
  phase: Phase;
  mode: Mode;
  rounds: number;
  round: number;
  seed: number;
  day: string;
  startAt: number;
  /** Serverzeit beim Erzeugen der Sicht (Countdown unabhängig von der Handy-Uhr) */
  now: number;
  hostId: string;
  runners: Record<string, Runner>;
  totals: Record<string, number>;
  best: Record<string, number>;
  last: RoundResult[];
}

function hostOf(ctx: GameContext): string {
  return ctx.hostId && ctx.players.some((p) => p.id === ctx.hostId) ? ctx.hostId : (ctx.players[0]?.id ?? "");
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

function readCarry(raw: unknown): { mode: Mode; rounds: number } | null {
  const c = raw as { mode?: unknown; rounds?: unknown } | null;
  if (!c || typeof c !== "object") return null;
  if (c.mode !== "frei" && c.mode !== "tag") return null;
  if (typeof c.rounds !== "number" || !ROUND_OPTIONS.includes(c.rounds)) return null;
  return { mode: c.mode, rounds: c.rounds };
}

/** Fahrt eines Spielers beenden und werten */
function finishRun(s: State, id: string, dist: number, score: number, bonusCoins: number, why: string): void {
  const r = s.runners[id];
  if (!r || !r.alive) return;
  r.alive = false;
  r.dist = dist;
  r.score = score;
  r.why = why;
  s.totals[id] = (s.totals[id] ?? 0) + score;
  s.best[id] = Math.max(s.best[id] ?? 0, score);
  const coins = coinsFor(dist, bonusCoins);
  if (coins > 0 || score > 0) s.saves.push({ playerId: id, data: s.mode === "tag" ? { coins, score, day: s.day } : { coins, score } });
}

/** Alle durch? → Rundenergebnis, ggf. Spielende */
function checkRoundEnd(s: State): void {
  if (s.phase !== "race") return;
  const list = Object.entries(s.runners);
  if (list.some(([, r]) => r.alive)) return;
  s.last = list
    .map(([id, r]) => ({ id, dist: r.dist, score: r.score, why: r.why }))
    .sort((a, b) => b.score - a.score);
  s.phase = s.rounds > 0 && s.round >= s.rounds ? "done" : "board";
}

export default defineGame<State, Move, View>({
  meta: {
    id: "querbeet",
    name: "Querbeet",
    description: "Drift-Rennen durch endlose Landschaften – alle fahren gleichzeitig dieselbe Strecke.",
    icon: "🏎️",
    thumbnail: "/querbeet/thumb.svg",
    rules: [
      "Linke oder rechte Bildschirmhälfte halten = lenken, länger halten = driften.",
      "Das Auto gibt von selbst Gas und wird immer schneller.",
      "Drifts, Sterne, Sprünge und Überholen bringen Punkte – Crash = Fahrt vorbei.",
      "Alle fahren gleichzeitig dieselbe Strecke, die anderen siehst du als Geister.",
    ],
    minPlayers: 1,
    maxPlayers: 8,
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    return {
      phase: "prep",
      mode: carry?.mode ?? "frei",
      rounds: carry?.rounds ?? (ctx.players.length > 1 ? 3 : 0),
      round: 0,
      seed: 0,
      day: berlinDay(ctx.now()),
      startAt: 0,
      runners: {},
      totals: Object.fromEntries(ctx.players.map((p) => [p.id, 0])),
      best: Object.fromEntries(ctx.players.map((p) => [p.id, 0])),
      last: [],
      saves: [],
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (!move || typeof move !== "object") return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const isHost = playerId === hostOf(ctx);
    switch (m.type) {
      case "config":
        if (!isHost) return "Das darf nur der Host";
        if (state.phase !== "prep" && state.phase !== "board") return "Gerade nicht möglich";
        if (m.mode !== undefined && m.mode !== "frei" && m.mode !== "tag") return "Unbekannter Modus";
        if (m.rounds !== undefined && (typeof m.rounds !== "number" || !ROUND_OPTIONS.includes(m.rounds))) return "Ungültige Rundenzahl";
        if (typeof m.rounds === "number" && m.rounds > 0 && m.rounds < state.round + 1) return "So viele Runden sind schon gefahren";
        return null;
      case "start":
        if (!isHost) return "Das darf nur der Host";
        return state.phase === "prep" || state.phase === "board" ? null : "Gerade nicht möglich";
      case "progress":
      case "crash": {
        if (state.phase !== "race") return "Gerade läuft keine Fahrt";
        if (!isInt(m.round, 0, 1e6) || m.round !== state.round) return "Alte Runde";
        if (!isInt(m.dist, 0, 1e8) || !isInt(m.score, -1e6, 1e9)) return "Ungültiger Stand";
        if (m.type === "crash" && !isInt(m.coins, 0, 1e6)) return "Ungültiger Stand";
        if (m.type === "crash" && m.why !== undefined && (typeof m.why !== "string" || m.why.length > 40)) return "Ungültiger Stand";
        const r = state.runners[playerId];
        return r?.alive ? null : "Deine Fahrt ist schon vorbei";
      }
      case "quit":
        return state.phase === "race" && state.runners[playerId]?.alive ? null : "Gerade nicht möglich";
      case "end":
        if (!isHost) return "Das darf nur der Host";
        return state.phase === "board" ? null : "Gerade nicht möglich";
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const s = state;
    const now = ctx.now();
    switch (move.type) {
      case "config":
        if (move.mode) s.mode = move.mode;
        if (move.rounds !== undefined) s.rounds = move.rounds;
        break;
      case "start": {
        s.round += 1;
        s.day = berlinDay(now);
        s.seed = s.mode === "tag" ? daySeed(s.day) : Math.floor(ctx.random() * 0x3fffffff);
        s.startAt = now + START_DELAY_MS;
        s.runners = {};
        for (const p of ctx.players) {
          s.runners[p.id] = { alive: true, dist: 0, score: 0, at: s.startAt, why: "" };
          s.totals[p.id] ??= 0;
          s.best[p.id] ??= 0;
        }
        s.phase = "race";
        break;
      }
      case "progress": {
        const r = s.runners[playerId]!;
        const c = clampRun(now - s.startAt, move.dist, move.score, 0);
        r.dist = Math.max(r.dist, c.dist);
        r.score = Math.max(r.score, c.score);
        r.at = now;
        break;
      }
      case "crash": {
        const c = clampRun(now - s.startAt, move.dist, move.score, move.coins);
        finishRun(s, playerId, c.dist, c.score, c.coins, (move.why ?? "").slice(0, 40));
        checkRoundEnd(s);
        break;
      }
      case "quit": {
        const r = s.runners[playerId]!;
        finishRun(s, playerId, r.dist, r.score, 0, "aufgegeben");
        checkRoundEnd(s);
        break;
      }
      case "end":
        s.phase = "done";
        break;
    }
    return s;
  },

  getView(state, _playerId, ctx) {
    return {
      phase: state.phase,
      mode: state.mode,
      rounds: state.rounds,
      round: state.round,
      seed: state.seed,
      day: state.day,
      startAt: state.startAt,
      now: ctx.now(),
      hostId: hostOf(ctx),
      runners: state.runners,
      totals: state.totals,
      best: state.best,
      last: state.last,
    };
  },

  getResult(state, ctx) {
    if (state.phase !== "done") return null;
    const ids = ctx.players.map((p) => p.id).filter((id) => id in state.totals);
    const top = Math.max(0, ...ids.map((id) => state.totals[id] ?? 0));
    if (top <= 0) return { winners: [], message: "Keine Punkte gefahren." };
    const winners = ids.filter((id) => state.totals[id] === top);
    const name = (id: string) => ctx.players.find((p) => p.id === id)?.name ?? "?";
    const rounds = state.round === 1 ? "" : ` in ${state.round} Runden`;
    return {
      winners,
      message: `${winners.map(name).join(" & ")} ${winners.length > 1 ? "fahren" : "fährt"} ${fmt(top)} Punkte${rounds}.`,
    };
  },

  nextDeadline(state) {
    if (state.phase !== "race") return null;
    let t = Infinity;
    for (const r of Object.values(state.runners)) if (r.alive) t = Math.min(t, staleAt(r, state.startAt));
    return Number.isFinite(t) ? t : null;
  },

  onTimeout(state, ctx) {
    const now = ctx.now();
    for (const [id, r] of Object.entries(state.runners)) {
      if (!r.alive || now < staleAt(r, state.startAt)) continue;
      finishRun(state, id, r.dist, r.score, 0, r.at === state.startAt ? "nicht gestartet" : "Verbindung weg");
    }
    checkRoundEnd(state);
    return state;
  },

  kickMove: { type: "quit" },

  carryOver(state) {
    return { mode: state.mode, rounds: state.rounds };
  },

  takeSaves(state) {
    const out = state.saves;
    state.saves = [];
    return out;
  },
});
