/**
 * „Kistenrausch“ – Kisten-Öffnen-Simulator (Server-Logik).
 *
 * Modi (Host wählt in Phase "prep"):
 *   taeglich – Tageskisten: jedes Konto hat 100 Münzen pro Tag. Geöffnet wird NICHT über den Raum,
 *              sondern über das Konto (Directory: POST /api/me/kisten/open) – dort liegt das Guthaben,
 *              dort landet jedes Item im Inventar (Schnellverkauf/Glücksrad ebenfalls übers Konto). Der Raum ist nur der gemeinsame Tisch
 *              (Live-Feed per Relay, reine Anzeige). Host beendet.
 *   duell    – Runde für Runde dieselbe Kiste; JEDER tippt selbst auf „Öffnen“. Sind alle durch,
 *              geht's nach der Enthüllung in die nächste Runde (nextDeadline). Wer trödelt, öffnet nach
 *              AUTO_PULL_MS automatisch. Höchster Gesamtwert gewinnt – und bekommt (ab 2 Spielern)
 *              ALLE Waffen der Partie ins Inventar (takeSaves).
 *   frei     – Spielgeld, eigenes Tempo, Live-Feed. Nur zum Spaß: nichts wird gespeichert.
 */
import { defineGame, type GameContext } from "../types";
import {
  CASES,
  CASE_IDS,
  RARITIES,
  caseById,
  fullName,
  money,
  rollDrop,
  skinById,
  type CaseId,
  type Drop,
  type SavedDrop,
} from "./items";

// ------------------------------------------------------------------ Einstellungen

export const ROUND_OPTIONS = [3, 5, 7, 10];
export const BUDGET_OPTIONS = [2500, 5000, 10000, 25000];
/** Dauer der Walze */
export const SPIN_MS = { normal: 7000, schnell: 3600 };
/** Pause nach der letzten Walze einer Duell-Runde (Zeit zum Staunen) */
export const REVEAL_MS = 2500;
/** Duell: so lange darf man mit dem Öffnen warten, danach öffnet die Kiste von selbst */
export const AUTO_PULL_MS = 60_000;
/** Frei: frühestens so lange nach dem letzten Öffnen wieder (Walze darf übersprungen werden) */
export const MIN_GAP_MS = 900;
/** Frei: nach „Beenden“ dürfen laufende Walzen noch auslaufen */
export const END_GRACE_MS = 1200;
export const FEED_MAX = 24;
/** Duell-Gewinn (Items ins Inventar) erst ab so vielen Spielern */
export const PRIZE_MIN_PLAYERS = 2;

export type Mode = "taeglich" | "duell" | "frei";
export const MODES: Mode[] = ["taeglich", "duell", "frei"];

export interface Settings {
  mode: Mode;
  rounds: number;
  /** Duell: feste Kiste oder jede Runde eine zufällige */
  duelCase: CaseId | "mix";
  /** Frei: Startguthaben in Cent */
  budget: number;
  fast: boolean;
}

export const DEFAULT_SETTINGS: Settings = { mode: "taeglich", rounds: 5, duelCase: "mix", budget: 5000, fast: false };

interface Wallet {
  balance: number;
  drops: Drop[];
  lastOpen: number;
}

export interface Round {
  case: CaseId;
  /** Seit wann diese Runde geöffnet werden darf (Serverzeit) */
  openAt: number;
  /** Wer schon geöffnet hat (Drop.at = Startzeit seiner Walze) */
  drops: Record<string, Drop>;
}

export interface FeedEntry {
  pid: string;
  drop: Drop;
}

export interface State {
  phase: "prep" | "taeglich" | "duell" | "frei" | "done";
  settings: Settings;
  nextId: number;
  /** Duell: bisherige Runden (letzte = aktuelle) */
  rounds: Round[];
  wallets: Record<string, Wallet>;
  feed: FeedEntry[];
  /** Frei: Spielende (Serverzeit), sobald beendet wurde */
  endAt: number | null;
  /** Duell: was die Sieger fürs Inventar gewonnen haben */
  prizes: Record<string, Drop[]>;
  /** Für das Inventar im Konto – wird von takeSaves geleert */
  pendingSaves: { playerId: string; data: SavedDrop }[];
}

export type Move =
  | { type: "settings"; settings: Partial<Settings> }
  | { type: "start" }
  | { type: "pull" }
  | { type: "open"; case: CaseId }
  | { type: "end" };

export interface PlayerSummary {
  balance: number;
  total: number;
  count: number;
}

export interface View {
  phase: State["phase"];
  settings: Settings;
  /** Serverzeit beim Erstellen der Sicht (für den Uhren-Abgleich im Browser) */
  now: number;
  spinMs: number;
  isHost: boolean;
  playerCount: number;
  // Duell
  rounds: Round[];
  totalRounds: number;
  /** Duell: Zeitpunkt, zu dem noch Ungeöffnete automatisch öffnen (oder null) */
  autoAt: number | null;
  prizes: Record<string, Drop[]>;
  // Frei
  wallets: Record<string, PlayerSummary>;
  myDrops: Drop[];
  feed: FeedEntry[];
  endAt: number | null;
}

// ------------------------------------------------------------------ Helfer

const spinMs = (s: Settings) => (s.fast ? SPIN_MS.schnell : SPIN_MS.normal);
const cheapest = Math.min(...CASES.map((c) => c.price));

function cleanSettings(raw: unknown, base: Settings): Settings | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out = { ...base };
  if (r.mode !== undefined) {
    if (!MODES.includes(r.mode as Mode)) return null;
    out.mode = r.mode as Mode;
  }
  if (r.rounds !== undefined) {
    if (!ROUND_OPTIONS.includes(r.rounds as number)) return null;
    out.rounds = r.rounds as number;
  }
  if (r.duelCase !== undefined) {
    if (r.duelCase !== "mix" && !CASE_IDS.includes(r.duelCase as CaseId)) return null;
    out.duelCase = r.duelCase as Settings["duelCase"];
  }
  if (r.budget !== undefined) {
    if (!BUDGET_OPTIONS.includes(r.budget as number)) return null;
    out.budget = r.budget as number;
  }
  if (r.fast !== undefined) {
    if (typeof r.fast !== "boolean") return null;
    out.fast = r.fast;
  }
  return out;
}

function newRound(state: State, ctx: GameContext, openAt: number): void {
  const s = state.settings;
  const caseId: CaseId = s.duelCase === "mix" ? CASE_IDS[Math.floor(ctx.random() * CASE_IDS.length)] : s.duelCase;
  state.rounds.push({ case: caseId, openAt, drops: {} });
}

function pull(state: State, ctx: GameContext, pid: string, at: number): void {
  const r = state.rounds[state.rounds.length - 1];
  r.drops[pid] = rollDrop(r.case, ctx.random, state.nextId++, at);
}

const allPulled = (r: Round, ctx: GameContext) => ctx.players.every((p) => r.drops[p.id]);

/** Summe der Duell-Werte (alle Runden) */
export function duelTotals(rounds: Round[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rounds) for (const [pid, d] of Object.entries(r.drops)) out[pid] = (out[pid] ?? 0) + d.value;
  return out;
}

/** Sieger nach Gesamtwert (bei Gleichstand mehrere, bei 0 niemand) */
function winnersOf(totals: Record<string, number>, ctx: GameContext): string[] {
  const max = Math.max(0, ...Object.values(totals));
  return max > 0 ? ctx.players.filter((p) => (totals[p.id] ?? 0) === max).map((p) => p.id) : [];
}

/**
 * Duell-Ende: Die Sieger bekommen alle Drops der Partie (auch die der anderen).
 * Gleichstand: reihum nach Wert verteilt, der eigene Drop bleibt aber bei seinem Zieher.
 */
function finishDuel(state: State, ctx: GameContext): void {
  state.phase = "done";
  if (ctx.players.length < PRIZE_MIN_PLAYERS) return;
  const winners = winnersOf(duelTotals(state.rounds), ctx);
  if (!winners.length) return;
  // Der Sieger bekommt ALLE Waffen der Partie (auch die der anderen); bei Gleichstand reihum
  const all: [string, Drop][] = [];
  for (const r of state.rounds) for (const [pid, d] of Object.entries(r.drops)) all.push([pid, d]);
  all.sort((a, b) => b[1].value - a[1].value);
  let turn = 0;
  for (const [puller, d] of all) {
    const to = winners.includes(puller) ? puller : winners[turn++ % winners.length];
    (state.prizes[to] ??= []).push(d);
    const { id: _id, ...data } = d;
    state.pendingSaves.push({ playerId: to, data });
  }
}

const walletTotal = (w: Wallet) => w.drops.reduce((a, d) => a + d.value, 0);

/** Frei: alle pleite → Ende planen, sobald die letzte Walze ausgelaufen ist */
function checkBroke(state: State, ctx: GameContext): void {
  if (state.endAt !== null) return;
  const ws = Object.values(state.wallets);
  if (ws.length && ws.every((w) => w.balance < cheapest)) {
    const last = Math.max(...ws.map((w) => w.lastOpen));
    state.endAt = Math.max(ctx.now(), last + spinMs(state.settings) + END_GRACE_MS);
  }
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "kisten",
    name: "Kistenrausch",
    description: "Kisten knacken, Walze drehen, seltene Messer jagen – täglich, im Duell oder frei.",
    icon: "🎁",
    thumbnail: "/kisten/thumb.svg",
    minPlayers: 1,
    maxPlayers: 8,
    rules: [
      "Kiste öffnen → die Walze dreht sich und bleibt auf deinem Drop stehen.",
      "Seltenheit: Standard, Selten, Episch, Legendär und ganz selten ★ Mythisch (Messer & Handschuhe).",
      "Tageskisten: 100 🪙 pro Tag fürs Konto – alles kommt in dein 🎒 Inventar. Schnell verkaufen 💰 oder im 🎡 Glücksrad verwerten.",
      "Duell: Runde für Runde öffnet jeder selbst dieselbe Kiste. Der höchste Gesamtwert gewinnt alle Waffen der Partie fürs Inventar.",
      "Frei: Spielgeld zum Ausprobieren – hier wird nichts gespeichert.",
    ],
  },

  setup(ctx) {
    const carry = ctx.carry as { settings?: unknown } | null;
    const settings = (carry && cleanSettings(carry.settings, DEFAULT_SETTINGS)) || { ...DEFAULT_SETTINGS };
    return {
      phase: "prep",
      settings,
      nextId: 1,
      rounds: [],
      wallets: {},
      feed: [],
      endAt: null,
      prizes: {},
      pendingSaves: [],
    };
  },

  validateMove(state, pid, move, ctx) {
    if (!move || typeof move !== "object") return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const isHost = !ctx.hostId || ctx.hostId === pid;
    switch (m.type) {
      case "settings":
        if (state.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost) return "Nur der Host stellt ein";
        return cleanSettings(m.settings, state.settings) ? null : "Ungültige Einstellung";
      case "start":
        if (state.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost) return "Nur der Host kann starten";
        return null;
      case "pull": {
        if (state.phase !== "duell") return "Gerade nicht möglich";
        if (!ctx.players.some((p) => p.id === pid)) return "Du spielst nicht mit";
        const r = state.rounds[state.rounds.length - 1];
        if (!r || r.drops[pid]) return "Du hast diese Runde schon geöffnet";
        if (ctx.now() < r.openAt) return "Gleich geht's weiter";
        return null;
      }
      case "open": {
        if (state.phase !== "frei") return "Gerade nicht möglich";
        if (state.endAt !== null) return "Die Runde ist vorbei";
        const c = typeof m.case === "string" ? caseById(m.case) : undefined;
        if (!c) return "Unbekannte Kiste";
        const w = state.wallets[pid];
        if (!w) return "Du spielst nicht mit";
        if (w.balance < c.price) return "Nicht genug Münzen";
        if (ctx.now() - w.lastOpen < MIN_GAP_MS) return "Langsam – die Walze dreht noch";
        return null;
      }
      case "end":
        if (state.phase !== "frei" && state.phase !== "taeglich") return "Gerade nicht möglich";
        if (!isHost) return "Nur der Host kann beenden";
        if (state.endAt !== null) return "Schon beendet";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, pid, move, ctx) {
    const now = ctx.now();
    switch (move.type) {
      case "settings":
        state.settings = cleanSettings(move.settings, state.settings) ?? state.settings;
        break;
      case "start":
        if (state.settings.mode === "duell") {
          state.phase = "duell";
          newRound(state, ctx, now);
        } else if (state.settings.mode === "frei") {
          state.phase = "frei";
          for (const p of ctx.players) state.wallets[p.id] = { balance: state.settings.budget, drops: [], lastOpen: 0 };
        } else {
          state.phase = "taeglich";
        }
        break;
      case "pull":
        pull(state, ctx, pid, now);
        break;
      case "open": {
        const c = caseById(move.case)!;
        const w = state.wallets[pid];
        const drop = rollDrop(c.id, ctx.random, state.nextId++, now);
        w.balance -= c.price;
        w.drops.push(drop);
        w.lastOpen = now;
        state.feed.push({ pid, drop });
        if (state.feed.length > FEED_MAX) state.feed.splice(0, state.feed.length - FEED_MAX);
        checkBroke(state, ctx);
        break;
      }
      case "end": {
        if (state.phase === "taeglich") {
          state.phase = "done";
          break;
        }
        const last = Math.max(0, ...Object.values(state.wallets).map((w) => w.lastOpen));
        state.endAt = Math.max(now, last + spinMs(state.settings) + END_GRACE_MS);
        break;
      }
    }
    return state;
  },

  nextDeadline(state, ctx) {
    if (state.phase === "duell") {
      const r = state.rounds[state.rounds.length - 1];
      if (!r) return null;
      if (allPulled(r, ctx)) {
        const last = Math.max(...Object.values(r.drops).map((d) => d.at));
        return last + spinMs(state.settings) + REVEAL_MS;
      }
      return r.openAt + AUTO_PULL_MS;
    }
    if (state.phase === "frei") return state.endAt;
    return null;
  },

  onTimeout(state, ctx) {
    const now = ctx.now();
    if (state.phase === "duell") {
      const r = state.rounds[state.rounds.length - 1];
      if (!allPulled(r, ctx)) {
        // Wer trödelt, öffnet automatisch
        for (const p of ctx.players) if (!r.drops[p.id]) pull(state, ctx, p.id, now);
      } else if (state.rounds.length < state.settings.rounds) {
        newRound(state, ctx, now);
      } else {
        finishDuel(state, ctx);
      }
    } else if (state.phase === "frei" && state.endAt !== null && now >= state.endAt) {
      state.phase = "done";
    }
    return state;
  },

  getView(state, pid, ctx) {
    const wallets: Record<string, PlayerSummary> = {};
    for (const [id, w] of Object.entries(state.wallets)) {
      wallets[id] = { balance: w.balance, total: walletTotal(w), count: w.drops.length };
    }
    const r = state.rounds[state.rounds.length - 1];
    return {
      phase: state.phase,
      settings: state.settings,
      now: ctx.now(),
      spinMs: spinMs(state.settings),
      isHost: !ctx.hostId || ctx.hostId === pid,
      playerCount: ctx.players.length,
      rounds: state.rounds,
      totalRounds: state.settings.rounds,
      autoAt: state.phase === "duell" && r && !allPulled(r, ctx) ? r.openAt + AUTO_PULL_MS : null,
      prizes: state.prizes,
      wallets,
      myDrops: state.wallets[pid]?.drops ?? [],
      feed: state.feed,
      endAt: state.endAt,
    };
  },

  getResult(state, ctx) {
    if (state.phase !== "done") return null;
    const mode = state.settings.mode;
    if (mode === "taeglich") {
      return { winners: [], title: "Bis morgen! 👋", message: "Morgen gibt's wieder 100 🪙 für die Tageskisten." };
    }
    const totals: Record<string, number> =
      mode === "duell"
        ? duelTotals(state.rounds)
        : Object.fromEntries(Object.entries(state.wallets).map(([id, w]) => [id, walletTotal(w)]));
    if (ctx.players.length === 1) {
      const me = ctx.players[0].id;
      return { winners: [me], title: "Fertig!", message: `Beutewert: ${money(totals[me] ?? 0)} 🪙` };
    }
    const winners = winnersOf(totals, ctx);
    const max = Math.max(0, ...Object.values(totals));
    // Bester Einzeldrop der Partie – für die Ergebnis-Zeile
    const all: [string, Drop][] =
      mode === "duell"
        ? state.rounds.flatMap((r) => Object.entries(r.drops))
        : Object.entries(state.wallets).flatMap(([id, w]) => w.drops.map((d) => [id, d] as [string, Drop]));
    let top: [string, Drop] | null = null;
    for (const e of all) if (!top || e[1].value > top[1].value) top = e;
    const nameOf = (id: string) => ctx.players.find((p) => p.id === id)?.name ?? "?";
    let message = winners.length
      ? `${winners.map(nameOf).join(" & ")} gewinnt mit ${money(max)} 🪙.`
      : "Niemand hat etwas gezogen.";
    if (top) {
      const skin = skinById(top[1].skin);
      if (skin) message += ` Bester Drop: ${fullName(skin)} (${RARITIES[skin.rarity].name}) von ${nameOf(top[0])}.`;
    }
    if (mode === "duell") {
      const won = Object.values(state.prizes).reduce((a, l) => a + l.length, 0);
      if (won) message += ` 🎒 Alle ${won} Waffen gehen ins Inventar des Siegers.`;
    }
    return { winners, message };
  },

  carryOver(state) {
    return { settings: state.settings };
  },

  takeSaves(state) {
    const out = state.pendingSaves ?? [];
    state.pendingSaves = [];
    return out;
  },
});
