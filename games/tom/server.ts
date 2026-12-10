/**
 * „Schlag den Tom“ – Whac-A-Mole mit eigenem Foto, alle gleichzeitig auf dem eigenen Handy.
 *
 * Ablauf (Phase im Zustand):
 *   prep  – Foto wählen (jeder darf hochladen), Rundenzeit wählen + starten (nur Host)
 *   run   – Countdown bis `startAt`, dann Toms bis `endAt`. Alle sehen dieselben Toms;
 *           jeder kann jeden Tom einmal treffen (kein Wettrennen um Netzwerk-Laufzeit).
 *   done  – Siegerehrung (Raum geht auf „finished“)
 *
 * Fairness / Anti-Cheat:
 *   - Der Ablauf wird auf dem Server gewürfelt; ein Client sieht nur Toms, die in
 *     den nächsten LOOKAHEAD_MS kommen (Raum-Alarm schickt jede Sekunde ein Update).
 *   - Ein Treffer zählt nur im Zeitfenster des Toms (Serverzeit + kleine Toleranz),
 *     pro Spieler und Tom nur einmal, und höchstens MAX_TAPS_PER_SEC Taps pro Sekunde.
 *
 * Das Foto liegt als Daten-URL im Zustand (verschwindet mit dem Raum) und wird NICHT
 * in jede View gepackt, sondern per getAsset über HTTP ausgeliefert.
 */
import { defineGame, type GameContext } from "../types";
import {
  COUNTDOWN_MS,
  DEFAULT_DURATION,
  DURATIONS,
  END_GRACE_MS,
  LOOKAHEAD_MS,
  MAX_TAPS_PER_SEC,
  compareStats,
  emptyStats,
  hashString,
  hittable,
  makeSchedule,
  photoError,
  scoreHit,
  scoreMiss,
  type Duration,
  type Spawn,
  type Stats,
} from "./rules";

export interface State {
  phase: "prep" | "run" | "done";
  duration: Duration;
  /** Daten-URL des Fotos oder null = Standard-Tom */
  photo: string | null;
  photoHash: string | null;
  /** Wer das Foto hochgeladen hat */
  photoBy: string | null;
  startAt: number;
  endAt: number;
  spawns: Spawn[];
  /** Spieler-ID → IDs der Toms, die er schon getroffen hat */
  hitBy: Record<string, number[]>;
  stats: Record<string, Stats>;
  /** Spieler-ID → Zeitpunkte der letzten Taps (Rate-Limit) */
  taps: Record<string, number[]>;
  /** Nächstes Live-Update (Raum-Alarm) */
  tick: number;
}

export type Move =
  | { type: "duration"; seconds: Duration }
  | { type: "photo"; data: string | null }
  | { type: "go" }
  | { type: "hit"; spawn: number }
  | { type: "miss" };

export interface PlayerStats extends Stats {
  id: string;
}

export interface View {
  phase: State["phase"];
  duration: Duration;
  /** Asset-Schlüssel des Fotos (→ api.assetUrl) oder null = Standard-Tom */
  photo: string | null;
  photoBy: string | null;
  hostId: string | null;
  /** Serverzeit beim Erstellen dieser Sicht (für die Uhren-Synchronisierung) */
  serverNow: number;
  startAt: number;
  endAt: number;
  /** Nur die Toms in der Nähe der aktuellen Zeit */
  spawns: Spawn[];
  /** Davon bereits von dir getroffen */
  myHits: number[];
  /** Alle Spieler, nach Rang sortiert */
  ranking: PlayerStats[];
}

/** Was beim „Nochmal spielen“ erhalten bleibt */
interface Carry {
  photo: string | null;
  photoBy: string | null;
  duration: Duration;
}

const PHOTO_PREFIX = "photo-";

function isHost(playerId: string, ctx: GameContext): boolean {
  // Fallback, falls ein Raum keinen Host kennt: erster Spieler
  return ctx.hostId ? ctx.hostId === playerId : ctx.players[0]?.id === playerId;
}

function readCarry(raw: unknown): Carry {
  const c = (raw ?? {}) as Partial<Carry>;
  const photo = typeof c.photo === "string" && photoError(c.photo) === null ? c.photo : null;
  return {
    photo,
    photoBy: photo && typeof c.photoBy === "string" ? c.photoBy : null,
    duration: DURATIONS.includes(c.duration as Duration) ? (c.duration as Duration) : DEFAULT_DURATION,
  };
}

export default defineGame<State, Move, View>({
  meta: {
    id: "tom",
    name: "Schlag den Tom",
    description: "Tom schaut aus den Löchern – hau drauf! Mit eigenem Foto, alle gleichzeitig.",
    icon: "🔨",
    thumbnail: "/tom/thumb.svg",
    minPlayers: 1,
    maxPlayers: 12,
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    const stats: Record<string, Stats> = {};
    const hitBy: Record<string, number[]> = {};
    const taps: Record<string, number[]> = {};
    for (const p of ctx.players) {
      stats[p.id] = emptyStats();
      hitBy[p.id] = [];
      taps[p.id] = [];
    }
    return {
      phase: "prep",
      duration: carry.duration,
      photo: carry.photo,
      photoHash: carry.photo ? hashString(carry.photo) : null,
      photoBy: carry.photoBy,
      startAt: 0,
      endAt: 0,
      spawns: [],
      hitBy,
      stats,
      taps,
      tick: 0,
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const now = ctx.now();
    switch (m.type) {
      case "duration":
        if (state.phase !== "prep") return "Die Runde läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host wählt die Zeit";
        if (!DURATIONS.includes(m.seconds as Duration)) return "Ungültige Rundenzeit";
        return null;
      case "photo":
        if (state.phase !== "prep") return "Foto nur vor dem Start änderbar";
        return m.data === null ? null : photoError(m.data);
      case "go":
        if (state.phase !== "prep") return "Die Runde läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host kann starten";
        return null;
      case "hit":
      case "miss": {
        if (state.phase !== "run") return "Die Runde läuft nicht";
        if (now < state.startAt - 200 || now > state.endAt + END_GRACE_MS) return "Gerade nicht";
        const recent = state.taps[playerId] ?? [];
        if (recent.length >= MAX_TAPS_PER_SEC && now - recent[recent.length - MAX_TAPS_PER_SEC] < 1000) {
          return "Zu schnell getippt!";
        }
        if (m.type === "miss") return null;
        if (typeof m.spawn !== "number" || !Number.isInteger(m.spawn)) return "Ungültiger Treffer";
        if (m.spawn < 0 || m.spawn >= state.spawns.length) return "Diesen Tom gibt es nicht";
        if (state.spawns[m.spawn].at > now + LOOKAHEAD_MS) return "Diesen Tom gibt es noch nicht";
        if ((state.hitBy[playerId] ?? []).includes(m.spawn)) return "Den hast du schon erwischt";
        return null;
      }
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const now = ctx.now();
    switch (move.type) {
      case "duration":
        state.duration = move.seconds;
        break;
      case "photo":
        state.photo = move.data;
        state.photoHash = move.data ? hashString(move.data) : null;
        state.photoBy = move.data ? playerId : null;
        break;
      case "go":
        state.phase = "run";
        state.startAt = now + COUNTDOWN_MS;
        state.endAt = state.startAt + state.duration * 1000;
        state.spawns = makeSchedule(ctx.random, state.startAt, state.duration * 1000);
        state.tick = now + 1000;
        break;
      case "hit":
      case "miss": {
        const stats = (state.stats[playerId] ??= emptyStats());
        const taps = (state.taps[playerId] ??= []);
        taps.push(now);
        if (taps.length > MAX_TAPS_PER_SEC) taps.splice(0, taps.length - MAX_TAPS_PER_SEC);
        if (move.type === "miss") {
          scoreMiss(stats);
          break;
        }
        const hits = (state.hitBy[playerId] ??= []);
        hits.push(move.spawn);
        const spawn = state.spawns[move.spawn];
        // Außerhalb des Zeitfensters: zählt nicht (aber auch nicht als Fehlschlag –
        // meist war nur das Netz langsam).
        if (hittable(spawn, now)) scoreHit(stats, spawn.kind);
        break;
      }
    }
    return state;
  },

  getView(state, playerId, ctx) {
    const now = ctx.now();
    const spawns = state.spawns.filter((s) => s.at <= now + LOOKAHEAD_MS && s.at + s.dur + 1500 >= now);
    const mine = state.hitBy[playerId] ?? [];
    const ranking = ctx.players
      .map((p) => ({ id: p.id, ...(state.stats[p.id] ?? emptyStats()) }))
      .sort((a, b) => compareStats(a, b) || a.id.localeCompare(b.id));
    return {
      phase: state.phase,
      duration: state.duration,
      photo: state.photoHash ? PHOTO_PREFIX + state.photoHash : null,
      photoBy: state.photoBy,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      serverNow: now,
      startAt: state.startAt,
      endAt: state.endAt,
      spawns,
      myHits: spawns.filter((s) => mine.includes(s.id)).map((s) => s.id),
      ranking,
    };
  },

  getResult(state, ctx) {
    if (state.phase !== "done") return null;
    const ranked = ctx.players
      .map((p) => ({ p, s: state.stats[p.id] ?? emptyStats() }))
      .sort((a, b) => compareStats(a.s, b.s));
    const best = ranked[0];
    if (!best || best.s.score <= 0) {
      return { winners: [], message: "Tom ist ungeschoren davongekommen 😏" };
    }
    const winners = ranked.filter((r) => compareStats(r.s, best.s) === 0);
    const total = ranked.reduce((n, r) => n + r.s.hits, 0);
    const names = winners.map((w) => w.p.name).join(" & ");
    return {
      winners: winners.map((w) => w.p.id),
      message: `Tom wurde ${total}× erwischt – ${names} gewinnt mit ${best.s.score} Punkten!`,
    };
  },

  nextDeadline(state) {
    if (state.phase !== "run") return null;
    return Math.min(state.tick, state.endAt + END_GRACE_MS);
  },

  onTimeout(state, ctx) {
    const now = ctx.now();
    if (now >= state.endAt + END_GRACE_MS) {
      state.phase = "done";
      state.taps = {};
    } else {
      // Jede Sekunde ein Update: neue Toms für alle, Uhren bleiben synchron.
      state.tick = now + 1000;
    }
    return state;
  },

  carryOver(state): Carry {
    return { photo: state.photo, photoBy: state.photoBy, duration: state.duration };
  },

  getAsset(state, key) {
    return state.photo && state.photoHash && key === PHOTO_PREFIX + state.photoHash ? state.photo : null;
  },
});
