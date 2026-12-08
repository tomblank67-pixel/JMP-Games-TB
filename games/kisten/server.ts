/**
 * „Kistenrausch“ – Kisten-Öffnen-Simulator (Server-Logik).
 *
 * Ablauf (Phase im Zustand):
 *   prep  – Host wählt Modus + Einstellungen. Alle können die Kisteninhalte ansehen.
 *   duell – Alle öffnen GLEICHZEITIG dieselbe Kiste, Runde für Runde. Die Walzen laufen
 *           synchron (Startzeit = Serverzeit). Höchster Gesamtwert gewinnt.
 *           Rundenwechsel über nextDeadline/onTimeout – niemand muss etwas tippen.
 *   frei  – Jeder hat dasselbe Budget und öffnet in seinem Tempo, welche Kiste er will.
 *           Live-Feed der Drops. Ende: Host drückt „Beenden“ oder alle sind pleite.
 *           Höchster Beutewert gewinnt.
 *   done  – Endstand.
 *
 * Seltene Drops (ab Legendär) wandern per takeSaves in die Vitrine im Konto.
 */
import { defineGame, type GameContext } from "../types";
import {
  CASES,
  CASE_IDS,
  RARITIES,
  SAVE_MIN_RARITY,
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
/** Countdown vor der ersten Duell-Runde */
export const COUNTDOWN_MS = 3000;
/** Pause zwischen zwei Duell-Runden (Zeit zum Staunen) */
export const REVEAL_MS = 2800;
/** Frei: frühestens so lange nach dem letzten Öffnen wieder (Walze darf übersprungen werden) */
export const MIN_GAP_MS = 900;
/** Frei: nach „Beenden“ dürfen laufende Walzen noch auslaufen */
export const END_GRACE_MS = 1200;
export const FEED_MAX = 24;

export type Mode = "duell" | "frei";

export interface Settings {
  mode: Mode;
  rounds: number;
  /** Duell: feste Kiste oder jede Runde eine zufällige */
  duelCase: CaseId | "mix";
  /** Frei: Startguthaben in Cent */
  budget: number;
  fast: boolean;
}

export const DEFAULT_SETTINGS: Settings = { mode: "duell", rounds: 5, duelCase: "mix", budget: 5000, fast: false };

interface Wallet {
  balance: number;
  drops: Drop[];
  lastOpen: number;
}

export interface Round {
  case: CaseId;
  startAt: number;
  drops: Record<string, Drop>;
}

export interface FeedEntry {
  pid: string;
  drop: Drop;
}

export interface State {
  phase: "prep" | "duell" | "frei" | "done";
  settings: Settings;
  nextId: number;
  /** Duell: bisherige Runden (letzte = aktuelle) */
  rounds: Round[];
  wallets: Record<string, Wallet>;
  feed: FeedEntry[];
  /** Frei: Spielende (Serverzeit), sobald beendet wurde */
  endAt: number | null;
  /** Für die Vitrine im Konto – wird von takeSaves geleert */
  pendingSaves: { playerId: string; data: SavedDrop }[];
}

export type Move =
  | { type: "settings"; settings: Partial<Settings> }
  | { type: "start" }
  | { type: "open"; case: CaseId }
  | { type: "end" };

export interface PlayerSummary {
  balance: number;
  total: number;
  count: number;
  best: Drop | null;
}

export interface View {
  phase: State["phase"];
  settings: Settings;
  /** Serverzeit beim Erstellen der Sicht (für den Uhren-Abgleich im Browser) */
  now: number;
  spinMs: number;
  isHost: boolean;
  // Duell
  rounds: Round[];
  totalRounds: number;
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
    if (r.mode !== "duell" && r.mode !== "frei") return null;
    out.mode = r.mode;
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

function queueSave(state: State, pid: string, drop: Drop): void {
  const skin = skinById(drop.skin);
  if (!skin || skin.rarity < SAVE_MIN_RARITY) return;
  const { id: _id, ...data } = drop;
  state.pendingSaves.push({ playerId: pid, data });
}

function startRound(state: State, ctx: GameContext, startAt: number): void {
  const s = state.settings;
  const caseId: CaseId =
    s.duelCase === "mix" ? CASE_IDS[Math.floor(ctx.random() * CASE_IDS.length)] : s.duelCase;
  const drops: Record<string, Drop> = {};
  for (const p of ctx.players) {
    const d = rollDrop(caseId, ctx.random, state.nextId++, startAt);
    drops[p.id] = d;
    queueSave(state, p.id, d);
  }
  state.rounds.push({ case: caseId, startAt, drops });
}

/** Summe der Duell-Werte bis einschließlich Runde `upto` */
export function duelTotals(rounds: Round[], upto = rounds.length - 1): Record<string, number> {
  const out: Record<string, number> = {};
  rounds.forEach((r, i) => {
    if (i > upto) return;
    for (const [pid, d] of Object.entries(r.drops)) out[pid] = (out[pid] ?? 0) + d.value;
  });
  return out;
}

const walletTotal = (w: Wallet) => w.drops.reduce((a, d) => a + d.value, 0);

function bestOf(drops: Drop[]): Drop | null {
  let best: Drop | null = null;
  for (const d of drops) if (!best || d.value > best.value) best = d;
  return best;
}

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
    description: "Kisten knacken, Walze drehen, seltene Messer jagen – im Duell oder frei.",
    icon: "🎁",
    thumbnail: "/kisten/thumb.svg",
    minPlayers: 1,
    maxPlayers: 8,
    rules: [
      "Kiste öffnen → die Walze dreht sich und bleibt auf deinem Drop stehen.",
      "Seltenheit: Standard, Selten, Episch, Legendär und ganz selten ★ Mythisch (Messer & Handschuhe).",
      "Duell: Alle öffnen gleichzeitig dieselben Kisten – höchster Gesamtwert gewinnt.",
      "Frei: Gleiches Budget für alle, jeder öffnet in seinem Tempo – höchster Beutewert gewinnt.",
      "Mit Konto landen Legendär- und Mythisch-Drops dauerhaft in deiner Vitrine 🏆.",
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
        if (state.phase !== "frei") return "Gerade nicht möglich";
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
          startRound(state, ctx, now + COUNTDOWN_MS);
        } else {
          state.phase = "frei";
          for (const p of ctx.players) state.wallets[p.id] = { balance: state.settings.budget, drops: [], lastOpen: 0 };
        }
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
        queueSave(state, pid, drop);
        checkBroke(state, ctx);
        break;
      }
      case "end": {
        const last = Math.max(0, ...Object.values(state.wallets).map((w) => w.lastOpen));
        state.endAt = Math.max(now, last + spinMs(state.settings) + END_GRACE_MS);
        break;
      }
    }
    return state;
  },

  nextDeadline(state) {
    if (state.phase === "duell") {
      const r = state.rounds[state.rounds.length - 1];
      return r ? r.startAt + spinMs(state.settings) + REVEAL_MS : null;
    }
    if (state.phase === "frei") return state.endAt;
    return null;
  },

  onTimeout(state, ctx) {
    if (state.phase === "duell") {
      if (state.rounds.length < state.settings.rounds) startRound(state, ctx, ctx.now() + 300);
      else state.phase = "done";
    } else if (state.phase === "frei" && state.endAt !== null && ctx.now() >= state.endAt) {
      state.phase = "done";
    }
    return state;
  },

  getView(state, pid, ctx) {
    const wallets: Record<string, PlayerSummary> = {};
    for (const [id, w] of Object.entries(state.wallets)) {
      wallets[id] = { balance: w.balance, total: walletTotal(w), count: w.drops.length, best: bestOf(w.drops) };
    }
    return {
      phase: state.phase,
      settings: state.settings,
      now: ctx.now(),
      spinMs: spinMs(state.settings),
      isHost: !ctx.hostId || ctx.hostId === pid,
      rounds: state.rounds,
      totalRounds: state.settings.rounds,
      wallets,
      myDrops: state.wallets[pid]?.drops ?? [],
      feed: state.feed,
      endAt: state.endAt,
    };
  },

  getResult(state, ctx) {
    if (state.phase !== "done") return null;
    const totals: Record<string, number> =
      state.settings.mode === "duell"
        ? duelTotals(state.rounds)
        : Object.fromEntries(Object.entries(state.wallets).map(([id, w]) => [id, walletTotal(w)]));
    const max = Math.max(0, ...Object.values(totals));
    const winners = ctx.players.filter((p) => (totals[p.id] ?? 0) === max && max > 0).map((p) => p.id);
    if (ctx.players.length === 1) {
      const me = ctx.players[0].id;
      return {
        winners: [me],
        title: "Fertig!",
        message: `Beutewert: ${money(totals[me] ?? 0)} 🪙`,
      };
    }
    // Bester Einzeldrop der Partie – für die Ergebnis-Zeile
    const all: [string, Drop][] =
      state.settings.mode === "duell"
        ? state.rounds.flatMap((r) => Object.entries(r.drops))
        : Object.entries(state.wallets).flatMap(([id, w]) => w.drops.map((d) => [id, d] as [string, Drop]));
    let top: [string, Drop] | null = null;
    for (const e of all) if (!top || e[1].value > top[1].value) top = e;
    const names = winners.map((id) => ctx.players.find((p) => p.id === id)?.name ?? "?").join(" & ");
    let message = winners.length ? `${names} gewinnt mit ${money(max)} 🪙.` : "Niemand hat etwas gezogen.";
    if (top) {
      const skin = skinById(top[1].skin);
      const who = ctx.players.find((p) => p.id === top![0])?.name ?? "?";
      if (skin) message += ` Bester Drop: ${fullName(skin)} (${RARITIES[skin.rarity].name}) von ${who}.`;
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
