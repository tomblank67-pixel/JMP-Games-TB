/**
 * „Alpine Rush“ – Ski-Abfahrtsrennen in 3D (Server-Logik).
 *
 * Alle starten GLEICHZEITIG auf derselben Piste. Jeder Browser baut die Piste selbst (track.ts,
 * überall identisch) und fährt seine eigene Physik; die Mitspieler sieht man halbtransparent –
 * ihre Position läuft nur per Relay (flüchtig, ungeprüft, keine Zusammenstöße). Was zählt, sind Züge:
 *   progress – alle paar Sekunden die Strecke (Lebenszeichen)
 *   finish   – im Ziel: Zeit, verpasste Tore, Stil
 * Der Server lässt die Uhr mitlaufen und begrenzt alles aufs Mögliche (rules.ts → clampFinish).
 *
 * Ablauf: prep (alle stimmen über die Piste ab, Host wählt Rennen) → race → board → race … → done
 * Punkte pro Rennen nach Platz (CUP_POINTS); wer nicht ankommt, bekommt 0.
 * Konto (takeSaves → Directory): Bestzeit pro Piste.
 */
import { defineGame, type GameContext } from "../types";
import { clampFinish, fmtTime, isPisteId, MISS_PENALTY_MS, PISTEN, PISTE_IDS, type PisteId } from "./rules";

export type Phase = "prep" | "race" | "board" | "done";

/** 0 = endlos (Host beendet) */
export const ROUND_OPTIONS = [1, 3, 5, 0];
export const CUP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
/** Vom Startknopf bis „LOS!“ – Zeit zum Laden der Piste, währenddessen Kameraflug */
export const START_DELAY_MS = 6500;
export const PROGRESS_EVERY_MS = 5000;
/** So lange ohne Lebenszeichen → ausgeschieden */
export const STALE_MS = 20_000;
/** Wer sich nach dem Start gar nicht meldet, ist nicht dabei */
export const NO_SHOW_MS = 14_000;
/** Ist der Erste im Ziel, haben die anderen noch so lange */
export const CLOSE_MS = 45_000;
export const RACE_MAX_MS = 5 * 60_000;

export interface Runner {
  state: "run" | "fin" | "out";
  /** Strecke in m (letzte Meldung) */
  d: number;
  /** reine Fahrzeit / verpasste Tore / Gesamtzeit mit Strafen */
  ms: number;
  missed: number;
  total: number;
  style: number;
  kmh: number;
  at: number;
}
export interface Row {
  id: string;
  place: number;
  points: number;
  fin: boolean;
  d: number;
  ms: number;
  missed: number;
  total: number;
  style: number;
  kmh: number;
}

export interface State {
  phase: Phase;
  rounds: number;
  round: number;
  piste: PisteId;
  votes: Record<string, PisteId>;
  startAt: number;
  /** Zielschluss (0 = noch niemand im Ziel) */
  closeAt: number;
  runners: Record<string, Runner>;
  points: Record<string, number>;
  last: Row[];
  /** beste Gesamtzeit pro Piste in diesem Raum */
  record: Partial<Record<PisteId, { id: string; ms: number }>>;
  saves: { playerId: string; data: { piste: PisteId; ms: number } }[];
}

export type Move =
  | { type: "config"; rounds: number }
  | { type: "vote"; piste: PisteId }
  | { type: "start" }
  | { type: "progress"; round: number; d: number }
  | { type: "finish"; round: number; ms: number; missed: number; style: number; kmh: number }
  | { type: "quit" }
  | { type: "end" };

export interface View {
  phase: Phase;
  rounds: number;
  round: number;
  piste: PisteId;
  votes: Record<string, PisteId>;
  startAt: number;
  closeAt: number;
  /** Serverzeit beim Erzeugen der Sicht */
  now: number;
  hostId: string;
  runners: Record<string, Runner>;
  points: Record<string, number>;
  last: Row[];
  record: State["record"];
}

function hostOf(ctx: GameContext): string {
  return ctx.hostId && ctx.players.some((p) => p.id === ctx.hostId) ? ctx.hostId : (ctx.players[0]?.id ?? "");
}
const num = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

function readCarry(raw: unknown): { rounds: number; votes: Record<string, PisteId>; record: State["record"] } | null {
  const c = raw as { rounds?: unknown; votes?: unknown; record?: unknown } | null;
  if (!c || typeof c !== "object" || typeof c.rounds !== "number" || !ROUND_OPTIONS.includes(c.rounds)) return null;
  return { rounds: c.rounds, votes: (c.votes ?? {}) as Record<string, PisteId>, record: (c.record ?? {}) as State["record"] };
}

/** Meiste Stimmen gewinnen; bei Gleichstand die Stimme des Hosts, sonst das Los */
export function pickPiste(votes: Record<string, PisteId>, hostId: string, random: () => number): PisteId {
  const count = new Map<PisteId, number>();
  for (const v of Object.values(votes)) count.set(v, (count.get(v) ?? 0) + 1);
  if (!count.size) return PISTE_IDS[0];
  const top = Math.max(...count.values());
  const best = PISTE_IDS.filter((p) => count.get(p) === top);
  const host = votes[hostId];
  if (host && best.includes(host)) return host;
  return best[Math.min(best.length - 1, Math.floor(random() * best.length))]!;
}

function staleAt(r: Runner, startAt: number): number {
  return r.at === startAt ? startAt + NO_SHOW_MS : r.at + STALE_MS;
}

/** Alle durch? → Wertung, ggf. Spielende */
function checkEnd(s: State): void {
  if (s.phase !== "race") return;
  const list = Object.entries(s.runners);
  if (list.some(([, r]) => r.state === "run")) return;
  list.sort(([, a], [, b]) => {
    if (a.state !== b.state) return a.state === "fin" ? -1 : 1;
    return a.state === "fin" ? a.total - b.total || b.style - a.style : b.d - a.d;
  });
  s.last = list.map(([id, r], i) => {
    const fin = r.state === "fin";
    // Gleiche Zeit = gleicher Platz
    let place = i + 1;
    while (fin && place > 1 && list[place - 2]![1].state === "fin" && list[place - 2]![1].total === r.total) place--;
    const points = fin ? (CUP_POINTS[place - 1] ?? 1) : 0;
    s.points[id] = (s.points[id] ?? 0) + points;
    return { id, place, points, fin, d: r.d, ms: r.ms, missed: r.missed, total: r.total, style: r.style, kmh: r.kmh };
  });
  s.phase = s.rounds > 0 && s.round >= s.rounds ? "done" : "board";
}

export default defineGame<State, Move, View>({
  meta: {
    id: "alpin",
    name: "Alpine Rush",
    description: "3D-Skirennen: vier Pisten, Slalomtore und Schanzen – alle fahren gleichzeitig.",
    icon: "⛷️",
    thumbnail: "/alpin/thumb.webp",
    rules: [
      "Handy: linker Daumen lenkt, rechts Hocke, Sprung und Bremse. Tastatur: A/D lenken, W Hocke, Leertaste Sprung, S bremsen.",
      "Fahr zwischen den Stangen durch: Jedes Tor in Folge macht dich schneller. Verpasst = +1 Sekunde.",
      "Hocke macht schnell, lenkt aber träge. In Kurven kurz loslassen.",
      "Drück an der Kante der Schanze Sprung und kurz vor der Landung Hocke – das gibt Extra-Tempo und Stilpunkte.",
      "Baum oder Fels = Sturz, danach geht es gleich weiter. Schneemänner bremsen nur.",
      "Die anderen fahren halbtransparent mit – rempeln geht nicht. Die Piste wählt ihr per Abstimmung.",
    ],
    minPlayers: 1,
    maxPlayers: 8,
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    const votes: Record<string, PisteId> = {};
    for (const p of ctx.players) {
      const v = carry?.votes[p.id];
      if (isPisteId(v)) votes[p.id] = v;
    }
    return {
      phase: "prep",
      rounds: carry?.rounds ?? (ctx.players.length > 1 ? 3 : 0),
      round: 0,
      piste: PISTE_IDS[0],
      votes,
      startAt: 0,
      closeAt: 0,
      runners: {},
      points: Object.fromEntries(ctx.players.map((p) => [p.id, 0])),
      last: [],
      record: carry?.record ?? {},
      saves: [],
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (!move || typeof move !== "object") return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const isHost = playerId === hostOf(ctx);
    const pause = state.phase === "prep" || state.phase === "board";
    switch (m.type) {
      case "config":
        if (!isHost) return "Das darf nur der Host";
        if (!pause) return "Gerade nicht möglich";
        if (typeof m.rounds !== "number" || !ROUND_OPTIONS.includes(m.rounds)) return "Ungültige Rennzahl";
        if (m.rounds > 0 && m.rounds < state.round + 1) return "So viele Rennen sind schon gefahren";
        return null;
      case "vote":
        if (!pause) return "Gerade nicht möglich";
        return isPisteId(m.piste) ? null : "Unbekannte Piste";
      case "start":
        if (!isHost) return "Das darf nur der Host";
        return pause ? null : "Gerade nicht möglich";
      case "progress":
      case "finish": {
        if (state.phase !== "race") return "Gerade läuft kein Rennen";
        if (m.round !== state.round) return "Altes Rennen";
        if (state.runners[playerId]?.state !== "run") return "Deine Fahrt ist schon vorbei";
        if (m.type === "progress") return num(m.d, -100, 1e5) ? null : "Ungültiger Stand";
        if (!num(m.ms, 0, 1e7) || !num(m.missed, 0, 1000) || !num(m.style, 0, 1e7) || !num(m.kmh, 0, 1000)) return "Ungültiges Ergebnis";
        if (ctx.now() - state.startAt < PISTEN[state.piste].minMs - 1500) return "So schnell geht das nicht";
        return null;
      }
      case "quit":
        return state.phase === "race" && state.runners[playerId]?.state === "run" ? null : "Gerade nicht möglich";
      case "end":
        if (!isHost) return "Das darf nur der Host";
        return state.phase === "board" ? null : "Gerade nicht möglich";
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(s, playerId, move, ctx) {
    const now = ctx.now();
    switch (move.type) {
      case "config":
        s.rounds = move.rounds;
        break;
      case "vote":
        s.votes[playerId] = move.piste;
        break;
      case "start": {
        // Stimmen von Leuten, die nicht mehr da sind, zählen nicht
        const votes = Object.fromEntries(Object.entries(s.votes).filter(([id]) => ctx.players.some((p) => p.id === id)));
        s.piste = pickPiste(votes, hostOf(ctx), () => ctx.random());
        s.round += 1;
        s.startAt = now + START_DELAY_MS;
        s.closeAt = 0;
        s.runners = {};
        for (const p of ctx.players) {
          s.runners[p.id] = { state: "run", d: 0, ms: 0, missed: 0, total: 0, style: 0, kmh: 0, at: s.startAt };
          s.points[p.id] ??= 0;
        }
        s.phase = "race";
        break;
      }
      case "progress": {
        const r = s.runners[playerId]!;
        // schneller als ~60 m/s geht nicht
        const max = Math.min(PISTEN[s.piste].length, (Math.max(0, now - s.startAt) / 1000) * 60 + 30);
        r.d = Math.max(r.d, Math.floor(Math.min(move.d, max)));
        r.at = Math.max(now, s.startAt + 1);
        break;
      }
      case "finish": {
        const r = s.runners[playerId]!;
        const c = clampFinish(s.piste, now - s.startAt, move.ms, move.missed, move.style);
        const total = c.ms + c.missed * MISS_PENALTY_MS;
        Object.assign(r, { state: "fin", d: PISTEN[s.piste].length, ms: c.ms, missed: c.missed, style: c.style, total, kmh: Math.min(260, Math.round(move.kmh)), at: now });
        const rec = s.record[s.piste];
        if (!rec || total < rec.ms) s.record[s.piste] = { id: playerId, ms: total };
        s.saves.push({ playerId, data: { piste: s.piste, ms: total } });
        if (!s.closeAt) s.closeAt = now + CLOSE_MS;
        checkEnd(s);
        break;
      }
      case "quit":
        s.runners[playerId]!.state = "out";
        checkEnd(s);
        break;
      case "end":
        s.phase = "done";
        break;
    }
    return s;
  },

  getView(s, _playerId, ctx) {
    return {
      phase: s.phase,
      rounds: s.rounds,
      round: s.round,
      piste: s.piste,
      votes: s.votes,
      startAt: s.startAt,
      closeAt: s.closeAt,
      now: ctx.now(),
      hostId: hostOf(ctx),
      runners: s.runners,
      points: s.points,
      last: s.last,
      record: s.record,
    };
  },

  getResult(s, ctx) {
    if (s.phase !== "done") return null;
    const ids = ctx.players.map((p) => p.id).filter((id) => id in s.points);
    const name = (id: string) => ctx.players.find((p) => p.id === id)?.name ?? "?";
    const top = Math.max(0, ...ids.map((id) => s.points[id] ?? 0));
    if (top <= 0) return { winners: [], message: "Niemand hat das Ziel erreicht." };
    const winners = ids.filter((id) => s.points[id] === top);
    const who = winners.map(name).join(" & ");
    if (s.round === 1) {
      const row = s.last.find((r) => r.id === winners[0]);
      return { winners, message: `${who} ${winners.length > 1 ? "gewinnen" : "gewinnt"} in ${fmtTime(row?.total ?? 0)} auf „${PISTEN[s.piste].name}“.` };
    }
    return { winners, message: `${who} ${winners.length > 1 ? "holen" : "holt"} ${top} Punkte in ${s.round} Rennen.` };
  },

  nextDeadline(s) {
    if (s.phase !== "race") return null;
    let t = s.startAt + RACE_MAX_MS;
    if (s.closeAt) t = Math.min(t, s.closeAt);
    for (const r of Object.values(s.runners)) if (r.state === "run") t = Math.min(t, staleAt(r, s.startAt));
    return t;
  },

  onTimeout(s, ctx) {
    const now = ctx.now();
    const over = now >= s.startAt + RACE_MAX_MS || (s.closeAt > 0 && now >= s.closeAt);
    for (const r of Object.values(s.runners)) if (r.state === "run" && (over || now >= staleAt(r, s.startAt))) r.state = "out";
    checkEnd(s);
    return s;
  },

  kickMove: { type: "quit" },

  carryOver(s) {
    return { rounds: s.rounds, votes: s.votes, record: s.record };
  },

  takeSaves(s) {
    const out = s.saves;
    s.saves = [];
    return out;
  },
});
