/**
 * „Werwolf“ – Partyspiel für Treffen in einer Runde.
 * Die App verteilt geheime Rollenkarten und moderiert die Nacht; diskutiert und
 * abgestimmt wird am Tag live im Raum.
 *
 * Phasen (im Zustand):
 *   prep    – Host stellt Modus, Rollen, Abstimmung ein und startet
 *   reveal  – jeder schaut seine Karte an (gedrückt halten) → „Bereit“
 *   night   – App-Modus: Schritte Amor (nur 1. Nacht) → Werwölfe → Seherin → Hexe
 *   hunter  – der Jäger ist ausgeschieden und reißt noch jemanden mit
 *   day     – Morgen: wer ist gestorben, wer lebt; Diskussion live im Raum
 *   vote    – digitale Abstimmung (optional, sonst trägt der Host das Ergebnis ein)
 *   verdict – wer wurde verbannt → Host: „Es wird Nacht“
 *   leiter  – Spielleiter-Modus: ein Mensch moderiert, die App verwaltet Karten + Status
 *   done    – Sieg + Aufdeckung aller Rollen (Raum geht auf „finished“)
 *
 * Geheim bleiben: Rollen (außer eigener; Rudel kennt sich), Opfer der Nacht (nur Hexe),
 * Seher-Ergebnisse (nur Seherin), Liebespaar (nur die beiden), wer wie abstimmt (bis zur
 * Auszählung). Schritte toter Rollen laufen mit einer Schein-Dauer weiter, damit niemand
 * am Tempo erkennt, wer schon tot ist.
 */
import { defineGame, type GameContext } from "../types";
import {
  FAKE_MIN_MS,
  FAKE_SPAN_MS,
  HUNTER_MS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  STEP_MS,
  WIN_TEXT,
  buildDeck,
  checkWinner,
  nightSteps,
  patchError,
  readSettings,
  topTargets,
  type NightStep,
  type RoleId,
  type Settings,
  type Winner,
} from "./rules";

export type Phase = "prep" | "reveal" | "night" | "hunter" | "day" | "vote" | "verdict" | "leiter" | "done";
export type Cause = "wolf" | "gift" | "liebe" | "jaeger" | "dorf" | "leiter";

export interface Death {
  id: string;
  round: number;
  /** am Tag (öffentlich) oder in der Nacht gestorben */
  day: boolean;
  cause: Cause;
}

export interface Seen {
  target: string;
  wolf: boolean;
  round: number;
}

export interface Tally {
  /** "" = Niemand */
  target: string;
  voters: string[];
}

export interface State {
  phase: Phase;
  settings: Settings;
  roles: Record<string, RoleId>;
  /** Spielleiter (nur Modus „leiter“) */
  leader: string | null;
  ready: string[];
  alive: string[];
  deaths: Death[];
  /** Nummer der aktuellen/letzten Nacht */
  round: number;
  steps: NightStep[];
  stepIdx: number;
  /** Zeitlimit des aktuellen Schritts (Nacht/Jäger) */
  stepEnds: number | null;
  /** Rolle des Schritts ist tot/ohne Aktion → nur Schein-Dauer */
  stepFake: boolean;
  lovers: [string, string] | null;
  wolfVotes: Record<string, string>;
  victim: string | null;
  healed: boolean;
  poisoned: string | null;
  seerPick: string | null;
  seen: Seen[];
  potions: { heal: boolean; poison: boolean };
  /** Tode seit Beginn der Nacht bzw. seit der Verbannung */
  news: string[];
  /** Wähler → Ziel ("" = Niemand) */
  votes: Record<string, string>;
  verdict: { id: string | null; tally: Tally[] | null } | null;
  /** Jäger, die noch schießen dürfen */
  hunterQueue: string[];
  hunter: { id: string; then: "day" | "verdict" } | null;
  /** Spielleiter-Modus: Stimmung auf allen Handys */
  time: "night" | "day";
  outcome: { winner: Winner } | null;
}

export type Move =
  | { type: "settings"; patch: Partial<Settings> }
  | { type: "start" }
  | { type: "ready" }
  | { type: "forceStart" }
  | { type: "amor"; a: string; b: string }
  | { type: "wolf"; target: string }
  | { type: "seer"; target: string }
  | { type: "seerDone" }
  | { type: "witch"; heal: boolean; poison: string | null }
  | { type: "hunter"; target: string | null }
  | { type: "toVote" }
  | { type: "vote"; target: string }
  | { type: "endVote" }
  | { type: "banish"; target: string | null }
  | { type: "night" }
  | { type: "ltime"; night: boolean }
  | { type: "lkill"; id: string; alive: boolean }
  | { type: "lend"; winner: Winner };

/** Was der Spieler gerade tun soll (nur seine eigene Aufgabe) */
export type Action =
  | { kind: "amor"; targets: string[] }
  | { kind: "wolves"; targets: string[]; votes: Record<string, string> }
  | { kind: "seherin"; targets: string[]; pick: Seen | null }
  | { kind: "hexe"; victim: string | null; heal: boolean; poison: boolean; targets: string[] }
  | { kind: "hunter"; targets: string[] };

export interface PublicDeath {
  id: string;
  round: number;
  day: boolean;
  /** öffentlich bekannter Grund (nachts nur „nacht“) */
  how: "nacht" | "dorf" | "jaeger" | "liebe" | "leiter";
  role: RoleId | null;
}

export interface View {
  phase: Phase;
  settings: Settings;
  hostId: string | null;
  leader: string | null;
  serverNow: number;
  round: number;
  /** Welche Rollen im Spiel sind (öffentlich) */
  deck: Partial<Record<RoleId, number>>;
  me: {
    role: RoleId | null;
    alive: boolean;
    /** Mitwölfe (nur für Wölfe) */
    pack: string[];
    lover: string | null;
    seen: Seen[];
    potions: { heal: boolean; poison: boolean } | null;
  };
  alive: string[];
  deaths: PublicDeath[];
  ready: string[];
  step: NightStep | null;
  act: Action | null;
  /** Tode der letzten Nacht (Tag) bzw. Folgetode der Verbannung (verdict) */
  news: string[];
  vote: { voters: string[]; voted: string[]; mine?: string } | null;
  verdict: { id: string | null; tally: Tally[] | null } | null;
  hunter: { id: string } | null;
  time: "night" | "day";
  /** nur für den Spielleiter */
  lead: { roles: Record<string, RoleId>; suggest: Winner | null } | null;
  /** Geisterblick für Ausgeschiedene (falls erlaubt) */
  ghost: Record<string, RoleId> | null;
  final: {
    winner: Winner;
    title: string;
    text: string;
    roles: { id: string; role: RoleId; alive: boolean; lover: boolean }[];
  } | null;
}

// ------------------------------------------------------------------ Helfer

const isHostId = (id: string, ctx: GameContext) => (ctx.hostId ? ctx.hostId === id : ctx.players[0]?.id === id);
const nameOf = (id: string | null, ctx: GameContext) => ctx.players.find((p) => p.id === id)?.name ?? "?";
const isStr = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 16;

function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const isWolf = (s: State) => (id: string) => s.roles[id] === "wolf";
const aliveWith = (s: State, role: RoleId) => s.alive.filter((id) => s.roles[id] === role);
const mixedLovers = (s: State) => !!s.lovers && isWolf(s)(s.lovers[0]) !== isWolf(s)(s.lovers[1]);

/** Wer im aktuellen Nachtschritt handelt (leer = Schein-Schritt) */
function actorsOf(s: State, step: NightStep): string[] {
  switch (step) {
    case "amor":
      return aliveWith(s, "amor");
    case "wolves":
      return aliveWith(s, "wolf");
    case "seherin":
      return aliveWith(s, "seherin");
    case "hexe":
      return s.potions.heal || s.potions.poison ? aliveWith(s, "hexe") : [];
  }
}

const currentStep = (s: State): NightStep | null => (s.phase === "night" ? (s.steps[s.stepIdx] ?? null) : null);

/** Spieler ausscheiden lassen (inkl. Liebeskummer, Jäger merken) */
function kill(s: State, id: string, cause: Cause, day: boolean): void {
  if (!s.alive.includes(id)) return;
  s.alive = s.alive.filter((x) => x !== id);
  s.deaths.push({ id, round: s.round, day, cause });
  s.news.push(id);
  if (s.roles[id] === "jaeger" && s.settings.mode === "app") s.hunterQueue.push(id);
  if (s.lovers?.includes(id)) {
    const other = s.lovers[0] === id ? s.lovers[1] : s.lovers[0];
    kill(s, other, "liebe", day);
  }
}

function finish(s: State, winner: Winner): void {
  s.outcome = { winner };
  s.phase = "done";
  s.stepEnds = null;
  s.hunter = null;
  s.hunterQueue = [];
}

/** Nach Toden: Jäger schießen lassen, Sieg prüfen, sonst weiter zu `then` */
function settle(s: State, ctx: GameContext, then: "day" | "verdict"): void {
  const w = checkWinner(s.alive, isWolf(s), s.lovers);
  // Kein Wolf mehr bzw. niemand mehr da → Jägerschuss ändert nichts
  if (w === "dorf" || w === "none") return finish(s, w);
  while (s.hunterQueue.length) {
    const id = s.hunterQueue.shift()!;
    if (!s.alive.some((x) => x !== id)) continue;
    s.phase = "hunter";
    s.hunter = { id, then };
    s.stepEnds = ctx.now() + HUNTER_MS;
    return;
  }
  s.hunter = null;
  s.stepEnds = null;
  if (w) return finish(s, w);
  if (then === "day") {
    s.phase = "day";
    s.votes = {};
  } else {
    s.phase = "verdict";
  }
}

function startNight(s: State, ctx: GameContext): void {
  s.round += 1;
  s.phase = "night";
  s.steps = nightSteps(Object.values(s.roles), s.round === 1);
  s.stepIdx = -1;
  s.victim = null;
  s.healed = false;
  s.poisoned = null;
  s.seerPick = null;
  s.wolfVotes = {};
  s.news = [];
  s.votes = {};
  s.verdict = null;
  nextStep(s, ctx);
}

function nextStep(s: State, ctx: GameContext): void {
  s.stepIdx += 1;
  const step = s.steps[s.stepIdx];
  if (!step) return dawn(s, ctx);
  s.wolfVotes = {};
  s.seerPick = null;
  const actors = actorsOf(s, step);
  s.stepFake = actors.length === 0;
  s.stepEnds = ctx.now() + (s.stepFake ? FAKE_MIN_MS + Math.floor(ctx.random() * FAKE_SPAN_MS) : STEP_MS[step]);
}

function dawn(s: State, ctx: GameContext): void {
  s.stepEnds = null;
  s.news = [];
  if (s.victim && !s.healed) kill(s, s.victim, "wolf", false);
  if (s.poisoned) kill(s, s.poisoned, "gift", false);
  settle(s, ctx, "day");
}

function banish(s: State, ctx: GameContext, target: string | null, tally: Tally[] | null): void {
  s.news = [];
  s.verdict = { id: target, tally };
  s.votes = {};
  if (target) kill(s, target, "dorf", true);
  // Die verbannte Person selbst steht im Urteil, nicht in den Folgetoden
  s.news = s.news.filter((id) => id !== target);
  settle(s, ctx, "verdict");
}

function countVotes(s: State, ctx: GameContext): void {
  const rows = new Map<string, string[]>();
  for (const [voter, t] of Object.entries(s.votes)) {
    if (!rows.has(t)) rows.set(t, []);
    rows.get(t)!.push(voter);
  }
  const tally = [...rows.entries()]
    .map(([target, voters]) => ({ target, voters }))
    .sort((a, b) => b.voters.length - a.voters.length);
  const { top } = topTargets(s.votes);
  const target = top.length === 1 && top[0] !== "" ? top[0] : null;
  banish(s, ctx, target, tally);
}

function finalText(s: State, ctx: GameContext): { title: string; text: string } {
  const w = s.outcome?.winner ?? "none";
  const nights = s.round <= 1 ? "einer Nacht" : `${s.round} Nächten`;
  switch (w) {
    case "dorf":
      return { title: WIN_TEXT.dorf, text: `Alle Werwölfe sind enttarnt – nach ${nights} kehrt Ruhe ein.` };
    case "wolf":
      return { title: WIN_TEXT.wolf, text: `Nach ${nights} heult nur noch das Rudel den Mond an.` };
    case "paar": {
      const [a, b] = s.lovers ?? [null, null];
      return { title: WIN_TEXT.paar, text: `${nameOf(a, ctx)} & ${nameOf(b, ctx)} haben gegen alle zusammengehalten.` };
    }
    default:
      return { title: WIN_TEXT.none, text: "Im Dorf brennt kein Licht mehr." };
  }
}

function winnersOf(s: State, ctx: GameContext): string[] {
  const w = s.outcome?.winner ?? "none";
  const ids = ctx.players.map((p) => p.id).filter((id) => s.roles[id]);
  const mixed: string[] = mixedLovers(s) && s.lovers ? [...s.lovers] : [];
  switch (w) {
    case "paar":
      return s.lovers ? [...s.lovers] : [];
    case "wolf":
      return ids.filter((id) => s.roles[id] === "wolf" && !mixed.includes(id));
    case "dorf":
      return ids.filter((id) => s.roles[id] !== "wolf" && !mixed.includes(id));
    default:
      return [];
  }
}

function actionFor(s: State, id: string): Action | null {
  if (s.phase === "hunter") {
    return s.hunter?.id === id ? { kind: "hunter", targets: s.alive.filter((x) => x !== id) } : null;
  }
  const step = currentStep(s);
  if (!step || s.stepFake || !s.alive.includes(id)) return null;
  if (!actorsOf(s, step).includes(id)) return null;
  switch (step) {
    case "amor":
      return { kind: "amor", targets: [...s.alive] };
    case "wolves":
      return { kind: "wolves", targets: s.alive.filter((x) => s.roles[x] !== "wolf"), votes: { ...s.wolfVotes } };
    case "seherin": {
      const pick = s.seerPick ? (s.seen.find((x) => x.target === s.seerPick && x.round === s.round) ?? null) : null;
      return { kind: "seherin", targets: s.alive.filter((x) => x !== id), pick };
    }
    case "hexe":
      return {
        kind: "hexe",
        victim: s.victim,
        heal: s.potions.heal,
        poison: s.potions.poison,
        targets: s.alive.filter((x) => x !== id),
      };
  }
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "werwolf",
    name: "Werwolf",
    description: "Geheime Rollen, stille Nächte, hitzige Tage: Findet die Werwölfe in eurer Runde!",
    icon: "🐺",
    thumbnail: "/werwolf/thumb.svg",
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    rules: [
      "Für Treffen in einer Runde: Jeder sieht seine geheime Rollenkarte nur, solange er sie gedrückt hält.",
      "Nachts führt die App durch die Schritte: Werwölfe wählen ein Opfer, Seherin und Hexe nutzen ihre Kräfte.",
      "Am Tag legt ihr die Handys weg, diskutiert live und verbannt gemeinsam einen Verdächtigen.",
      "Das Dorf gewinnt, wenn alle Werwölfe weg sind – die Wölfe, sobald sie in der Überzahl sind.",
    ],
  },

  setup(ctx) {
    return {
      phase: "prep",
      settings: readSettings(ctx.carry),
      roles: {},
      leader: null,
      ready: [],
      alive: [],
      deaths: [],
      round: 0,
      steps: [],
      stepIdx: 0,
      stepEnds: null,
      stepFake: false,
      lovers: null,
      wolfVotes: {},
      victim: null,
      healed: false,
      poisoned: null,
      seerPick: null,
      seen: [],
      potions: { heal: true, poison: true },
      news: [],
      votes: {},
      verdict: null,
      hunterQueue: [],
      hunter: null,
      time: "night",
      outcome: null,
    };
  },

  validateMove(s, pid, raw, ctx) {
    if (!raw || typeof raw !== "object") return "Ungültiger Zug";
    const m = raw as Record<string, unknown>;
    const host = isHostId(pid, ctx);
    const alive = s.alive.includes(pid);
    const act = actionFor(s, pid);
    const target = (t: unknown, list: string[]) => (isStr(t) && list.includes(t) ? null : "Ungültiges Ziel");

    switch (m.type) {
      case "settings":
        if (s.phase !== "prep") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host stellt ein";
        return patchError(m.patch);
      case "start": {
        if (s.phase !== "prep") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host startet";
        const deck = buildDeck(s.settings, ctx.players.length);
        return typeof deck === "string" ? deck : null;
      }
      case "ready":
        if (s.phase !== "reveal") return "Gerade nicht";
        if (!s.roles[pid]) return "Du hast keine Karte";
        return s.ready.includes(pid) ? "Schon bereit" : null;
      case "forceStart":
        if (s.phase !== "reveal") return "Gerade nicht";
        return host ? null : "Nur der Host";
      case "amor":
        if (act?.kind !== "amor") return "Du bist gerade nicht dran";
        if (m.a === m.b) return "Wähle zwei verschiedene Spieler";
        return target(m.a, act.targets) ?? target(m.b, act.targets);
      case "wolf":
        if (act?.kind !== "wolves") return "Du bist gerade nicht dran";
        return target(m.target, act.targets);
      case "seer":
        if (act?.kind !== "seherin") return "Du bist gerade nicht dran";
        if (act.pick) return "Du hast heute schon geschaut";
        return target(m.target, act.targets);
      case "seerDone":
        return act?.kind === "seherin" && act.pick ? null : "Gerade nicht";
      case "witch":
        if (act?.kind !== "hexe") return "Du bist gerade nicht dran";
        if (typeof m.heal !== "boolean") return "Ungültiger Zug";
        if (m.heal && (!act.heal || !act.victim)) return "Heilen geht gerade nicht";
        if (m.poison !== null) {
          if (!act.poison) return "Dein Gift ist aufgebraucht";
          return target(m.poison, act.targets);
        }
        return null;
      case "hunter":
        if (act?.kind !== "hunter") return "Du bist gerade nicht dran";
        return m.target === null ? null : target(m.target, act.targets);
      case "toVote":
        if (s.phase !== "day" || s.settings.vote !== "digital") return "Gerade nicht";
        return host ? null : "Nur der Host";
      case "vote":
        if (s.phase !== "vote") return "Gerade wird nicht abgestimmt";
        if (!alive) return "Ausgeschiedene stimmen nicht mit";
        if (m.target === "") return null;
        if (m.target === pid) return "Nicht dich selbst";
        return target(m.target, s.alive);
      case "endVote":
        if (s.phase !== "vote") return "Gerade nicht";
        return host ? null : "Nur der Host";
      case "banish":
        if (s.phase !== "day") return "Gerade nicht";
        if (!host) return "Nur der Host trägt ein";
        return m.target === null ? null : target(m.target, s.alive);
      case "night":
        if (s.phase !== "verdict") return "Gerade nicht";
        return host ? null : "Nur der Host";
      case "ltime":
        if (s.phase !== "leiter" || pid !== s.leader) return "Nur der Spielleiter";
        return typeof m.night === "boolean" ? null : "Ungültiger Zug";
      case "lkill":
        if (s.phase !== "leiter" || pid !== s.leader) return "Nur der Spielleiter";
        if (typeof m.alive !== "boolean") return "Ungültiger Zug";
        return target(m.id, Object.keys(s.roles));
      case "lend":
        if (s.phase !== "leiter" || pid !== s.leader) return "Nur der Spielleiter";
        return m.winner === "dorf" || m.winner === "wolf" || m.winner === "paar" || m.winner === "none"
          ? null
          : "Ungültiger Zug";
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(s, pid, m, ctx) {
    switch (m.type) {
      case "settings":
        s.settings = readSettings({ ...s.settings, ...m.patch });
        break;
      case "start": {
        const deck = shuffle(buildDeck(s.settings, ctx.players.length) as RoleId[], ctx.random);
        const leader = s.settings.mode === "leiter" ? (ctx.hostId ?? ctx.players[0].id) : null;
        const ids = ctx.players.map((p) => p.id).filter((id) => id !== leader);
        s.leader = leader;
        s.roles = {};
        ids.forEach((id, i) => (s.roles[id] = deck[i]));
        s.alive = [...ids];
        s.deaths = [];
        s.ready = [];
        s.round = 0;
        s.lovers = null;
        s.seen = [];
        s.potions = { heal: true, poison: true };
        s.time = "night";
        s.phase = "reveal";
        break;
      }
      case "ready":
        s.ready.push(pid);
        if (Object.keys(s.roles).every((id) => s.ready.includes(id))) {
          if (s.settings.mode === "leiter") {
            s.phase = "leiter";
            s.round = 1;
          }
          else startNight(s, ctx);
        }
        break;
      case "forceStart":
        if (s.settings.mode === "leiter") {
            s.phase = "leiter";
            s.round = 1;
          }
        else startNight(s, ctx);
        break;
      case "amor":
        s.lovers = [m.a, m.b];
        nextStep(s, ctx);
        break;
      case "wolf": {
        s.wolfVotes[pid] = m.target;
        const pack = aliveWith(s, "wolf");
        const votes = pack.map((id) => s.wolfVotes[id]);
        if (votes.every((t) => t && t === votes[0])) {
          s.victim = votes[0];
          nextStep(s, ctx);
        }
        break;
      }
      case "seer":
        s.seerPick = m.target;
        s.seen.push({ target: m.target, wolf: s.roles[m.target] === "wolf", round: s.round });
        break;
      case "seerDone":
        nextStep(s, ctx);
        break;
      case "witch":
        if (m.heal) {
          s.potions.heal = false;
          s.healed = true;
        }
        if (m.poison) {
          s.potions.poison = false;
          s.poisoned = m.poison;
        }
        nextStep(s, ctx);
        break;
      case "hunter": {
        const then = s.hunter!.then;
        s.hunter = null;
        // Der Schuss fällt vor aller Augen → öffentlich
        if (m.target) kill(s, m.target, "jaeger", true);
        settle(s, ctx, then);
        break;
      }
      case "toVote":
        s.phase = "vote";
        s.votes = {};
        break;
      case "vote":
        s.votes[pid] = m.target;
        if (s.alive.every((id) => id in s.votes)) countVotes(s, ctx);
        break;
      case "endVote":
        countVotes(s, ctx);
        break;
      case "banish":
        banish(s, ctx, m.target, null);
        break;
      case "night":
        startNight(s, ctx);
        break;
      case "ltime":
        s.time = m.night ? "night" : "day";
        if (m.night) s.round += 1;
        break;
      case "lkill":
        if (m.alive) {
          if (!s.alive.includes(m.id)) s.alive.push(m.id);
          s.deaths = s.deaths.filter((d) => d.id !== m.id);
        } else if (s.alive.includes(m.id)) {
          s.alive = s.alive.filter((x) => x !== m.id);
          s.deaths.push({ id: m.id, round: s.round, day: s.time === "day", cause: "leiter" });
        }
        break;
      case "lend":
        finish(s, m.winner);
        break;
    }
    return s;
  },

  getView(s, pid, ctx) {
    const role = s.roles[pid] ?? null;
    const done = s.phase === "done";
    const reveal = s.settings.revealDead || done;
    const deck: Partial<Record<RoleId, number>> = {};
    for (const r of Object.values(s.roles)) deck[r] = (deck[r] ?? 0) + 1;
    const dead = !!role && !s.alive.includes(pid) && s.phase !== "prep" && s.phase !== "reveal";
    const lover = s.lovers?.includes(pid) ? (s.lovers[0] === pid ? s.lovers[1] : s.lovers[0]) : null;
    const isLeader = s.leader === pid;
    const allRoles = isLeader || (dead && s.settings.ghosts) ? { ...s.roles } : null;
    const inVote = s.phase === "vote";

    const v: View = {
      phase: s.phase,
      settings: s.settings,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      leader: s.leader,
      serverNow: ctx.now(),
      round: s.round,
      deck,
      me: {
        role,
        alive: !!role && s.alive.includes(pid),
        pack: role === "wolf" ? Object.keys(s.roles).filter((id) => id !== pid && s.roles[id] === "wolf") : [],
        lover,
        seen: role === "seherin" ? s.seen.map((x) => ({ ...x })) : [],
        potions: role === "hexe" ? { ...s.potions } : null,
      },
      alive: [...s.alive],
      deaths: s.deaths.map((d) => ({
        id: d.id,
        round: d.round,
        day: d.day,
        how: d.cause === "leiter" ? "leiter" : d.day ? (d.cause === "wolf" || d.cause === "gift" ? "nacht" : d.cause) : "nacht",
        role: reveal || allRoles ? s.roles[d.id] : null,
      })) as PublicDeath[],
      ready: [...s.ready],
      step: currentStep(s),
      act: actionFor(s, pid),
      news: s.phase === "day" || s.phase === "verdict" || s.phase === "hunter" ? [...s.news] : [],
      vote: inVote
        ? {
            voters: [...s.alive],
            voted: Object.keys(s.votes),
            ...(pid in s.votes ? { mine: s.votes[pid] } : {}),
          }
        : null,
      verdict: s.phase === "verdict" || (s.phase === "hunter" && s.hunter?.then === "verdict") ? s.verdict : null,
      hunter: s.phase === "hunter" && s.hunter ? { id: s.hunter.id } : null,
      time: s.settings.mode === "leiter" ? s.time : s.phase === "night" ? "night" : "day",
      lead: isLeader
        ? { roles: { ...s.roles }, suggest: checkWinner(s.alive, isWolf(s), null) }
        : null,
      ghost: allRoles && !isLeader ? allRoles : null,
      final: null,
    };
    if (done) {
      v.final = {
        winner: s.outcome?.winner ?? "none",
        ...finalText(s, ctx),
        roles: ctx.players
          .filter((p) => s.roles[p.id])
          .map((p) => ({ id: p.id, role: s.roles[p.id], alive: s.alive.includes(p.id), lover: !!s.lovers?.includes(p.id) })),
      };
    }
    return v;
  },

  getResult(s, ctx) {
    if (s.phase !== "done" || !s.outcome) return null;
    const { title, text } = finalText(s, ctx);
    return { winners: winnersOf(s, ctx), message: `${title} ${text}`, title: s.outcome.winner === "none" ? title : undefined };
  },

  nextDeadline(s) {
    return s.phase === "night" || s.phase === "hunter" ? s.stepEnds : null;
  },

  onTimeout(s, ctx) {
    if (s.phase === "hunter") {
      // Jäger hat nicht geschossen → Schuss verfällt
      const then = s.hunter?.then ?? "day";
      s.hunter = null;
      settle(s, ctx, then);
      return s;
    }
    const step = currentStep(s);
    if (!step) {
      s.stepEnds = null;
      return s;
    }
    if (step === "wolves" && !s.stepFake) {
      const votes: Record<string, string> = {};
      for (const id of aliveWith(s, "wolf")) if (s.wolfVotes[id]) votes[id] = s.wolfVotes[id];
      const { top } = topTargets(votes);
      s.victim = top.length ? top[Math.floor(ctx.random() * top.length)] : null;
    }
    nextStep(s, ctx);
    return s;
  },

  carryOver(s) {
    return s.settings;
  },
});

