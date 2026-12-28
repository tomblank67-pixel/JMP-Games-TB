/**
 * „StöffStöff“ – Fechten mit Knetmännchen (1–4 Spieler + Bots), Server-Logik.
 *
 * Ablauf: prep (Host wählt Modus/Karte, alle wählen Waffe + Frisur) → play → done
 *
 * Der Kampf läuft mit 60 Schritten pro Sekunde – das kann ein Durable Object nicht rechnen.
 * Deshalb rechnen ALLE Browser denselben Kampf (logic.ts) aus denselben Tastendrücken, die per
 * Relay laufen (client-netz.ts). Ein Browser gibt den Takt vor (`leader`): Er legt fest, welche
 * Taste in welchem Schritt gilt, und meldet das Ergebnis als Zug. Hier auf dem Server liegen
 * Aufstellung, Punktestand, Taktgeber und Sieg:
 *   score – neuer Punktestand; der Server entscheidet selbst, ob das Ziel erreicht ist
 *   ziel  – Rennen gewonnen
 *   lead  – Taktgeber wechselt (Handy weggelegt, Verbindung weg); `epoch` schützt vor alten Meldungen
 */
import { defineGame, type GameContext, type GameResult } from "../types";
import {
  DEFAULT_LOOK,
  SEATS,
  arrange,
  configError,
  defaultConfig,
  leaders,
  lineup,
  lookError,
  mergeConfig,
  plaetze,
  pointsOf,
  teamOf,
  type Config,
  type Fig,
  type Look,
  type Seats,
} from "./rules";

/** Zeit zwischen „Los“ und dem ersten Schritt (3, 2, 1) */
export const START_DELAY_MS = 3600;
/** So schnell darf der Taktgeber höchstens wechseln */
const LEAD_GAP_MS = 800;

export interface Match {
  /** Startwert für den Zufall – für alle gleich */
  seed: number;
  figs: Fig[];
  team: number[] | null;
  startAt: number;
}

export interface State {
  phase: "prep" | "play" | "done";
  config: Config;
  seats: Seats;
  looks: Record<string, Look>;
  match: Match | null;
  score: number[];
  /** Spieler, dessen Browser den Takt vorgibt */
  leader: string;
  epoch: number;
  leadAt: number;
  /** Figuren, die gewonnen haben ([] = Gleichstand) */
  winners: number[];
}

export type Move =
  | { type: "config"; config: Partial<Config> }
  | { type: "seat"; seat: number }
  | { type: "mix" }
  | { type: "look"; look: Look }
  | { type: "go" }
  | { type: "score"; epoch: number; score: number[] }
  | { type: "ziel"; epoch: number; win: number }
  | { type: "lead"; epoch: number; to: string }
  | { type: "end" }
  | { type: "quit" };

export interface View extends Omit<State, "leadAt"> {
  hostId: string;
  /** Serverzeit beim Erzeugen der Sicht */
  now: number;
}

function hostOf(ctx: GameContext): string {
  return ctx.hostId && ctx.players.some((p) => p.id === ctx.hostId) ? ctx.hostId : (ctx.players[0]?.id ?? "");
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

const plays = (s: State, id: string): boolean => !!s.match?.figs.some((f) => f.id === id);

function readCarry(raw: unknown, players: number): Pick<State, "config" | "seats" | "looks"> | null {
  const c = raw as { config?: unknown; seats?: unknown; looks?: unknown } | null;
  if (!c || typeof c !== "object" || !Array.isArray(c.seats) || !c.looks || typeof c.looks !== "object") return null;
  const base = defaultConfig(players);
  let config = base;
  if (configError(c.config, 0, base) === null) config = mergeConfig(base, c.config as Partial<Config>);
  // Andere Zahl an Leuten als beim letzten Mal → passender Modus, der Rest bleibt eingestellt
  if (players !== c.seats.filter((s) => typeof s === "string").length) config = { ...config, wer: base.wer };
  if (players > plaetze(config)) config = { ...config, modus: "arena", wer: base.wer };
  const looks: Record<string, Look> = {};
  for (const [id, l] of Object.entries(c.looks)) if (lookError(l) === null) looks[id] = l as Look;
  return { config, seats: c.seats.map((s) => (typeof s === "string" ? s : null)), looks };
}

function finish(s: State, winners: number[]): void {
  s.phase = "done";
  s.winners = winners;
}

export default defineGame<State, Move, View>({
  meta: {
    id: "wurmfutter",
    name: "StöffStöff",
    description: "Knetmännchen fechten mit Degen, Bogen, Lasso und Stoß-Handschuhen – zu zweit, zu dritt, zu viert oder 2 gegen 2.",
    icon: "🤺",
    thumbnail: "/wurmfutter/thumb.webp",
    rules: [
      "Ein Stich tötet. Danach bist du sofort wieder drin.",
      "Dein Schild hält zwei Treffer. Langes Blocken macht es müde.",
      "Angreifen geht auch in der Luft – mit jeder Waffe.",
      "In der Luft nochmal springen: Flugkick. Er haut nur um. Wer liegt oder keine Waffe hat, ist hin.",
      "Bei 2 gegen 2 kannst du deinen Partner umhauen, aber nicht töten.",
      "Im Hexenwald auf den leuchtenden Pilz springen: Vielleicht wirst du zum Gnom.",
      "Freie Plätze übernehmen Bots.",
    ],
    minPlayers: 1,
    maxPlayers: SEATS,
  },

  setup(ctx) {
    const ids = ctx.players.map((p) => p.id);
    const carry = readCarry(ctx.carry, ids.length);
    const config = carry?.config ?? defaultConfig(ids.length);
    const looks: Record<string, Look> = {};
    for (const id of ids) looks[id] = carry?.looks[id] ?? { ...DEFAULT_LOOK };
    return {
      phase: "prep",
      config,
      seats: arrange(carry?.seats ?? [], ids, plaetze(config)),
      looks,
      match: null,
      score: [],
      leader: hostOf(ctx),
      epoch: 0,
      leadAt: 0,
      winners: [],
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (!move || typeof move !== "object") return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const isHost = playerId === hostOf(ctx);
    const prep = state.phase === "prep";
    switch (m.type) {
      case "config":
        if (!isHost) return "Das darf nur der Host";
        if (!prep) return "Nur vor dem Start möglich";
        return configError(m.config, state.seats.filter((s) => s !== null).length, state.config);
      case "seat":
        if (!prep) return "Nur vor dem Start möglich";
        if (!isInt(m.seat, 0, plaetze(state.config) - 1)) return "Ungültiger Platz";
        if (!state.seats.includes(playerId)) return "Du spielst nicht mit";
        return state.seats[m.seat] === null || state.seats[m.seat] === playerId ? null : "Der Platz ist besetzt";
      case "mix":
        if (!isHost) return "Das darf nur der Host";
        return prep ? null : "Nur vor dem Start möglich";
      case "look":
        return prep ? lookError(m.look) : "Nur vor dem Start möglich";
      case "go":
        if (!isHost) return "Nur der Host kann starten";
        return prep ? null : "Läuft schon";
      case "score": {
        if (!isInt(m.epoch, 0, 1e9)) return "Ungültiger Zug";
        if (state.phase !== "play" || m.epoch !== state.epoch || playerId !== state.leader) return null; // veraltet → ignorieren
        const s = m.score;
        if (!Array.isArray(s) || s.length !== state.match!.figs.length || !s.every((v) => isInt(v, 0, 99_999))) return "Ungültiger Punktestand";
        // Grob aufs Mögliche begrenzen: mehr als vier Treffer pro Sekunde schafft niemand
        const seconds = Math.max(0, ctx.now() - state.match!.startAt) / 1000;
        return s.reduce((a, v) => a + (v as number), 0) <= 4 + seconds * 4 ? null : "Ungültiger Punktestand";
      }
      case "ziel":
        if (!isInt(m.epoch, 0, 1e9) || !isInt(m.win, 0, 1)) return "Ungültiger Zug";
        return state.phase === "play" && state.config.modus !== "rennen" ? "Hier gibt es kein Ziel" : null;
      case "lead":
        if (!isInt(m.epoch, 0, 1e9) || typeof m.to !== "string") return "Ungültiger Zug";
        if (state.phase !== "play" || m.epoch !== state.epoch) return null; // schon gewechselt → ignorieren
        return plays(state, playerId) && plays(state, m.to) ? null : "Du spielst nicht mit";
      case "end":
        if (!isHost) return "Das darf nur der Host";
        return state.phase === "play" ? null : "Das Spiel läuft nicht";
      case "quit":
        return state.phase === "done" ? "Das Spiel läuft nicht" : null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const current = (epoch: number) => state.phase === "play" && epoch === state.epoch;
    switch (move.type) {
      case "config": {
        state.config = mergeConfig(state.config, move.config);
        state.seats = arrange(state.seats, state.seats.filter((s) => s !== null), plaetze(state.config));
        return state;
      }
      case "seat":
        state.seats = state.seats.map((s, i) => (i === move.seat ? playerId : s === playerId ? null : s));
        return state;
      case "mix": {
        const n = plaetze(state.config);
        const list = state.seats.slice(0, n);
        for (let i = n - 1; i > 0; i--) {
          const k = Math.floor(ctx.random() * (i + 1));
          [list[i], list[k]] = [list[k], list[i]];
        }
        state.seats = [...list, ...Array<null>(SEATS - n).fill(null)];
        return state;
      }
      case "look":
        state.looks[playerId] = { waffe: move.look.waffe, haar: move.look.haar };
        return state;
      case "go": {
        const figs = lineup(state.config, state.seats, state.looks);
        const host = hostOf(ctx);
        state.match = {
          seed: 1 + Math.floor(ctx.random() * 1e9),
          figs,
          team: teamOf(state.config, figs),
          startAt: ctx.now() + START_DELAY_MS,
        };
        state.score = figs.map(() => 0);
        state.leader = plays(state, host) ? host : (figs.find((f) => f.id !== null)?.id ?? "");
        state.epoch = 1;
        state.leadAt = ctx.now();
        state.winners = [];
        state.phase = "play";
        return state;
      }
      case "score": {
        if (!current(move.epoch) || playerId !== state.leader) return state;
        state.score = [...move.score];
        const goal = state.config.modus === "arena" ? state.config.punkte : 0;
        if (goal > 0 && state.score.some((_, i) => pointsOf(state.score, state.match!.team, i) >= goal)) {
          finish(state, leaders(state.score, state.match!.team));
        }
        return state;
      }
      case "ziel":
        if (current(move.epoch) && playerId === state.leader) finish(state, [move.win]);
        return state;
      case "lead":
        if (!current(move.epoch) || move.to === state.leader || ctx.now() - state.leadAt < LEAD_GAP_MS) return state;
        state.leader = move.to;
        state.leadAt = ctx.now();
        state.epoch++;
        return state;
      case "end":
        finish(state, state.config.modus === "rennen" ? [] : leaders(state.score, state.match!.team));
        return state;
      case "quit": {
        state.seats = state.seats.map((s) => (s === playerId ? null : s));
        if (state.phase !== "play") return state;
        for (const f of state.match!.figs) if (f.id === playerId) f.id = null; // ein Bot übernimmt
        const next = state.match!.figs.find((f) => f.id !== null)?.id;
        if (!next) finish(state, []);
        else if (state.leader === playerId) {
          state.leader = next;
          state.leadAt = ctx.now();
          state.epoch++;
        }
        return state;
      }
    }
  },

  getView(state, _playerId, ctx) {
    const { leadAt: _leadAt, ...rest } = state;
    return { ...rest, hostId: hostOf(ctx), now: ctx.now() };
  },

  getResult(state, ctx): GameResult | null {
    if (state.phase !== "done") return null;
    const { match, winners } = state;
    if (!match || !winners.length) return { winners: [] };
    const name = (i: number) => {
      const id = match.figs[i]?.id;
      return id === null || id === undefined ? "Bot" : (ctx.players.find((p) => p.id === id)?.name ?? "?");
    };
    const ids = winners.flatMap((i) => match.figs[i]?.id ?? []);
    const text =
      state.config.modus === "rennen"
        ? `🪱 ${name(winners[0])} ist zuerst beim Wurm!`
        : winners.length > 1
          ? `🤺 ${name(winners[0])} und ${name(winners[1])} gewinnen!`
          : `🤺 ${name(winners[0])} gewinnt!`;
    return { winners: ids, message: text, ...(ids.length ? {} : { title: "Verloren!" }) };
  },

  kickMove: { type: "quit" } satisfies Move,

  carryOver(state) {
    return { config: state.config, seats: state.seats, looks: state.looks };
  },
});
