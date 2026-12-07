/**
 * „Imposter“ – Partyspiel: Alle kennen das geheime Wort, nur der Imposter nicht.
 * Jeder bekommt seine Rolle geheim auf dem EIGENEN Handy.
 *
 * Ablauf (Phase im Zustand):
 *   setup  – Host stellt Modus, Rollen, Hilfen, Timer, Kategorien ein und startet
 *   reveal – jeder schaut seine Karte an (im Modus „Fragen“: Antwort eintippen) → „Bereit“
 *   talk   – Diskussion (optional mit Timer). Ein Imposter kann sich melden und raten.
 *   vote   – geheime Abstimmung auf jedem Handy; bei Gleichstand Stichwahl, dann Los
 *   guess  – enttarnter (oder freiwilliger) Imposter rät das Wort; stimmt es nicht genau,
 *            entscheiden die Spieler, die das Wort kennen
 *   out    – jemand ist raus, das Spiel geht weiter (Host: „Weiter zu Runde N“)
 *   done   – Auflösung (Raum geht auf „finished“)
 *
 * Geheim bleiben: Rollen, Wörter/Fragen der anderen, Antworten bis alle bereit sind,
 * wer wen wählt bis zur Auszählung, eigene Wörter des Hosts (sonst kennt der Imposter
 * die Kandidaten).
 */
import { defineGame, type GameContext, type Player } from "../types";
import {
  ADD_TIME_MS,
  CUSTOM_CAT,
  MAX_ANSWER_LEN,
  MAX_CUSTOM_TEXT,
  MAX_GUESS_LEN,
  guessMatches,
  jesterAllowed,
  maxImposters,
  parseCustomWords,
  readSettings,
  settingsPatchError,
  type Mode,
  type Role,
  type Settings,
} from "./rules";
import { CATEGORIES, QUESTIONS, type Word } from "./words";

export type Phase = "setup" | "reveal" | "talk" | "vote" | "guess" | "out" | "done";
export type Winner = Role | "none";
export type Reason = "caught" | "nobody" | "stolen" | "majority" | "jester" | "none";

export interface VoteResult {
  /** Stimmen pro Ziel (`null` = „Niemand“), meiste zuerst */
  tally: { target: string | null; voters: string[] }[];
  /** Wer raus ist (`null` = „Niemand“ / noch offen bei Stichwahl) */
  picked: string | null;
  /** Gleichstand → Stichwahl folgt */
  tie: boolean;
  /** Gleichstand in der Stichwahl → das Los hat entschieden */
  byLot: boolean;
}

export interface State {
  phase: Phase;
  settings: Settings;
  mode: Mode;
  roles: Record<string, Role>;
  /** tatsächliche Zahl Imposter dieser Partie */
  impCount: number;
  word: string;
  /** Wort des Imposters (Undercover) */
  iword: string;
  hint: string;
  cat: string;
  /** Fragen-Modus: Frage der Crew / des Imposters */
  q: string;
  iq: string;
  answers: Record<string, string>;
  ready: string[];
  round: number;
  out: { id: string; round: number }[];
  starter: string | null;
  talkEnds: number | null;
  /** Restzeit, wenn pausiert */
  pausedLeft: number | null;
  talkTotal: number;
  /** Abstimmung: Wähler → Ziel ("" = Niemand) */
  votes: Record<string, string>;
  candidates: string[];
  allowNobody: boolean;
  runoff: boolean;
  lastVote: VoteResult | null;
  guess: { by: string; claimed: boolean; text: string | null } | null;
  elim: { id: string; imposter: boolean; wrongGuess: boolean } | null;
  outcome: { winner: Winner; reason: Reason; lastOut: string | null } | null;
  scores: Record<string, number>;
  gained: Record<string, number>;
  /** schon gespielte Wörter ("Kategorie|Wort") / Fragen – über „Nochmal“ hinweg */
  used: string[];
  usedQ: number[];
}

export type Move =
  | { type: "settings"; patch: Partial<Omit<Settings, "custom">> }
  | { type: "custom"; text: string }
  | { type: "start" }
  | { type: "ready"; answer?: string }
  | { type: "forceTalk" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "addTime" }
  | { type: "toVote" }
  | { type: "claim" }
  | { type: "vote"; target: string | null }
  | { type: "endVote" }
  | { type: "guess"; text: string }
  | { type: "judge"; correct: boolean }
  | { type: "skipGuess" }
  | { type: "next" };

/** Die eigene, geheime Karte */
export type Card =
  | { kind: "word"; word: string; cat: string | null; undercover: boolean }
  | { kind: "question"; question: string }
  | { kind: "imposter"; cat: string | null; hint: string | null; count: number | null }
  | { kind: "jester"; word: string | null; question: string | null };

export interface View {
  phase: Phase;
  mode: Mode;
  hostId: string | null;
  serverNow: number;
  /** Einstellungen; eigene Wörter bekommt nur der Host während der Vorbereitung */
  settings: Omit<Settings, "custom"> & { custom: Word[] | null; customCount: number };
  card: Card | null;
  ready: string[];
  round: number;
  alive: string[];
  out: { id: string; round: number }[];
  starter: string | null;
  /** lebende Imposter (null im Chaos-Modus – das weiß keiner) */
  impAlive: number | null;
  jesterAlive: boolean;
  /** Fragen-Modus ab der Diskussion: Frage der Crew + alle Antworten */
  qa: { question: string; answers: { id: string; text: string }[] } | null;
  timer: { endsAt: number | null; left: number | null; total: number } | null;
  vote: {
    candidates: string[];
    nobody: boolean;
    runoff: boolean;
    voted: string[];
    /** deine Stimme: Spieler-ID, null = Niemand, undefined = noch nicht */
    mine?: string | null;
  } | null;
  lastVote: VoteResult | null;
  guess: { by: string; claimed: boolean; text: string | null; canJudge: boolean } | null;
  elim: { id: string; imposter: boolean; wrongGuess: boolean } | null;
  final: {
    winner: Winner;
    title: string;
    text: string;
    roles: { id: string; role: Role }[];
    word: string;
    iword: string;
    cat: string;
    q: string;
    iq: string;
    answers: { id: string; text: string }[];
  } | null;
  scores: Record<string, number>;
  gained: Record<string, number>;
}

/** Was beim „Nochmal spielen“ erhalten bleibt */
interface Carry {
  settings: Settings;
  scores: Record<string, number>;
  used: string[];
  usedQ: number[];
}

// ------------------------------------------------------------------ Helfer

const isHost = (id: string, ctx: GameContext) => (ctx.hostId ? ctx.hostId === id : ctx.players[0]?.id === id);
const pick = <T>(list: T[], random: () => number): T => list[Math.floor(random() * list.length)];
const nameOf = (id: string | null, ctx: GameContext) => ctx.players.find((p) => p.id === id)?.name ?? "?";

function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const alive = (s: State, ctx: GameContext) => ctx.players.map((p) => p.id).filter((id) => !s.out.some((o) => o.id === id));
const aliveImp = (s: State, ctx: GameContext) => alive(s, ctx).filter((id) => s.roles[id] === "imposter").length;

/** Wörter aller gewählten Kategorien */
function pool(settings: Settings): (Word & { cat: string })[] {
  const out: (Word & { cat: string })[] = [];
  for (const cat of settings.cats) {
    const list = cat === CUSTOM_CAT ? settings.custom : CATEGORIES[cat];
    for (const w of list ?? []) out.push({ ...w, cat });
  }
  return out;
}

function readCarry(raw: unknown): Carry {
  const c = (raw ?? {}) as Partial<Carry>;
  const scores: Record<string, number> = {};
  if (c.scores && typeof c.scores === "object") {
    for (const [k, v] of Object.entries(c.scores)) if (typeof v === "number" && Number.isFinite(v)) scores[k] = v;
  }
  return {
    settings: readSettings(c.settings),
    scores,
    used: Array.isArray(c.used) ? c.used.filter((x) => typeof x === "string").slice(-400) : [],
    usedQ: Array.isArray(c.usedQ) ? c.usedQ.filter((x) => Number.isInteger(x)).slice(-QUESTIONS.length) : [],
  };
}

/** Prüft, ob mit diesen Einstellungen gestartet werden kann. */
function startError(s: State): string | null {
  if (s.settings.mode === "fragen") return null;
  const all = pool(s.settings);
  if (!all.length) return "Wähle mindestens eine Kategorie";
  if (s.settings.mode === "undercover" && new Set(all.map((x) => x.w)).size < 2) {
    return "Undercover braucht mindestens 2 Wörter";
  }
  return null;
}

/** Karten verteilen */
function deal(s: State, ctx: GameContext): void {
  const { random } = ctx;
  const set = s.settings;
  const n = ctx.players.length;
  s.mode = set.mode;
  s.word = s.iword = s.hint = s.cat = s.q = s.iq = "";
  if (set.mode === "fragen") {
    let free = QUESTIONS.map((_, i) => i).filter((i) => !s.usedQ.includes(i));
    if (!free.length) {
      s.usedQ = [];
      free = QUESTIONS.map((_, i) => i);
    }
    const qi = pick(free, random);
    s.usedQ.push(qi);
    [s.q, s.iq] = random() < 0.5 ? QUESTIONS[qi] : [QUESTIONS[qi][1], QUESTIONS[qi][0]];
  } else {
    const all = pool(set);
    let fresh = all.filter((x) => !s.used.includes(`${x.cat}|${x.w}`));
    if (!fresh.length) {
      s.used = s.used.filter((k) => !all.some((x) => `${x.cat}|${x.w}` === k));
      fresh = all;
    }
    const w = pick(fresh, random);
    s.used.push(`${w.cat}|${w.w}`);
    if (s.used.length > 400) s.used.splice(0, s.used.length - 400);
    s.word = w.w;
    s.hint = w.h;
    s.cat = w.cat;
    if (set.mode === "undercover") {
      let alt = all.filter((x) => x.cat === w.cat && x.w !== w.w);
      if (!alt.length) alt = all.filter((x) => x.w !== w.w);
      s.iword = pick(alt, random).w;
    }
  }
  const jester = set.jester && jesterAllowed(n);
  let imp: number;
  if (set.mode === "chaos") {
    const max = n - 1 - (jester ? 1 : 0);
    const r = random();
    imp = r < 0.15 ? 0 : r < 0.55 ? 1 : r < 0.75 ? Math.min(2, max) : Math.floor(random() * (max + 1));
  } else {
    imp = Math.min(set.imposters, maxImposters(n, jester));
  }
  s.impCount = imp;
  const order = shuffle(ctx.players.map((p) => p.id), random);
  s.roles = {};
  order.forEach((id, i) => (s.roles[id] = i < imp ? "imposter" : i === imp && jester ? "jester" : "crew"));
  s.answers = {};
  s.ready = [];
  s.round = 1;
  s.out = [];
  s.phase = "reveal";
}

function startTalk(s: State, ctx: GameContext): void {
  const al = alive(s, ctx);
  const nonImp = al.filter((id) => s.roles[id] !== "imposter");
  s.starter = ctx.random() < 0.85 && nonImp.length ? pick(nonImp, ctx.random) : pick(al, ctx.random);
  s.talkTotal = s.settings.timer * 1000;
  s.talkEnds = s.settings.timerOn ? ctx.now() + s.talkTotal : null;
  s.pausedLeft = null;
  s.guess = null;
  s.elim = null;
  s.lastVote = null;
  s.phase = "talk";
}

function startVote(s: State, ctx: GameContext, candidates: string[], allowNobody: boolean, runoff: boolean): void {
  s.phase = "vote";
  s.talkEnds = null;
  s.pausedLeft = null;
  s.votes = {};
  s.candidates = candidates;
  s.allowNobody = allowNobody;
  s.runoff = runoff;
  if (!runoff) s.lastVote = null;
  void ctx;
}

/** Stimmen auszählen und Folgen ausführen */
function tally(s: State, ctx: GameContext): void {
  const counts = new Map<string, string[]>();
  for (const [voter, target] of Object.entries(s.votes)) {
    if (!counts.has(target)) counts.set(target, []);
    counts.get(target)!.push(voter);
  }
  const rows = [...counts.entries()]
    .map(([t, voters]) => ({ target: t === "" ? null : t, voters }))
    .sort((a, b) => b.voters.length - a.voters.length);
  const best = rows[0]?.voters.length ?? 0;
  const top = rows.filter((r) => r.voters.length === best).map((r) => r.target);
  if (top.length > 1 && !s.runoff) {
    s.lastVote = { tally: rows, picked: null, tie: true, byLot: false };
    startVote(
      s,
      ctx,
      top.filter((t): t is string => t !== null),
      top.includes(null),
      true,
    );
    return;
  }
  const byLot = top.length > 1;
  const picked = byLot ? pick(top, ctx.random) : top[0];
  s.lastVote = { tally: rows, picked, tie: false, byLot };
  s.votes = {};
  s.candidates = [];
  resolvePick(s, ctx, picked);
}

function resolvePick(s: State, ctx: GameContext, picked: string | null): void {
  if (picked === null) return finish(s, aliveImp(s, ctx) === 0 ? "crew" : "imposter", "nobody", null);
  const role = s.roles[picked];
  if (role === "jester") return finish(s, "jester", "jester", picked);
  if (role === "imposter" && s.settings.lastChance) {
    s.guess = { by: picked, claimed: false, text: null };
    s.phase = "guess";
    return;
  }
  eliminate(s, ctx, picked, false);
}

function eliminate(s: State, ctx: GameContext, id: string, wrongGuess: boolean): void {
  s.out.push({ id, round: s.round });
  s.guess = null;
  s.talkEnds = null;
  s.pausedLeft = null;
  const al = alive(s, ctx);
  const ai = aliveImp(s, ctx);
  const others = al.length - ai;
  if (s.impCount > 0 && ai === 0) return finish(s, "crew", "caught", id);
  if (ai > 0 && ai >= others) return finish(s, "imposter", "majority", id);
  if (ai === 0 && al.length <= 2) return finish(s, "none", "none", id);
  s.elim = { id, imposter: s.roles[id] === "imposter", wrongGuess };
  s.phase = "out";
}

function finish(s: State, winner: Winner, reason: Reason, lastOut: string | null): void {
  s.outcome = { winner, reason, lastOut };
  s.phase = "done";
  s.talkEnds = null;
  s.pausedLeft = null;
  s.gained = {};
  for (const [id, role] of Object.entries(s.roles)) {
    const won = winner !== "none" && role === winner;
    const pts = won ? (winner === "jester" ? 2 : 1) : 0;
    s.gained[id] = pts;
    s.scores[id] = (s.scores[id] ?? 0) + pts;
  }
}

function outcomeText(s: State, ctx: GameContext): { title: string; text: string } {
  const o = s.outcome!;
  const v = nameOf(o.lastOut, ctx);
  const ai = aliveImp(s, ctx);
  switch (o.winner) {
    case "crew":
      return {
        title: "Die Crew gewinnt!",
        text:
          o.reason === "nobody"
            ? "Richtig erkannt: Es gab keinen Imposter."
            : `${v} war ${s.impCount > 1 ? "der letzte" : "der"} Imposter. Alle enttarnt in ${s.round} ${s.round === 1 ? "Runde" : "Runden"}.`,
      };
    case "imposter":
      return {
        title: s.impCount > 1 ? "Die Imposter gewinnen!" : "Der Imposter gewinnt!",
        text:
          o.reason === "stolen"
            ? `${v} hat richtig geraten und holt den Sieg.`
            : o.reason === "nobody"
              ? `Es gab doch ${ai} Imposter.`
              : `${v} war unschuldig. ${ai === 1 ? "Jetzt steht es 1 gegen 1." : "Die Imposter sind jetzt in der Überzahl."}`,
      };
    case "jester":
      return { title: "Der Jester gewinnt!", text: `${v} wollte genau das. Reingefallen!` };
    default:
      return { title: "Niemand gewinnt", text: "Es gab keinen Imposter, und jetzt sind nur noch zwei übrig." };
  }
}

function cardFor(s: State, id: string, players: Player[]): Card | null {
  const role = s.roles[id];
  if (!role) return null;
  const set = s.settings;
  if (s.mode === "undercover") {
    if (role === "jester") return { kind: "jester", word: s.word, question: null };
    return { kind: "word", word: role === "imposter" ? s.iword : s.word, cat: null, undercover: true };
  }
  if (s.mode === "fragen") {
    if (role === "jester") return { kind: "jester", word: null, question: s.q };
    return { kind: "question", question: role === "imposter" ? s.iq : s.q };
  }
  if (role === "crew") return { kind: "word", word: s.word, cat: s.cat, undercover: false };
  if (role === "jester") return { kind: "jester", word: s.word, question: null };
  void players;
  return {
    kind: "imposter",
    cat: set.showCat ? s.cat : null,
    hint: set.hint ? s.hint || "Für dieses Wort gibt es keinen Hinweis" : null,
    count: s.mode === "chaos" ? null : s.impCount,
  };
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "imposter",
    name: "Imposter",
    description: "Alle kennen das geheime Wort – nur einer nicht. Findet den Imposter!",
    icon: "🕵️",
    thumbnail: "/imposter/thumb.svg",
    minPlayers: 3,
    maxPlayers: 20,
    rules: [
      "Jeder sieht seine geheime Karte auf dem eigenen Handy: das Wort – oder „Imposter“.",
      "Reihum nennt jeder einen Begriff zum Wort. Der Imposter muss bluffen.",
      "Dann stimmt ihr geheim ab, wer rausfliegt. Ist es der Imposter, darf er noch das Wort raten.",
      "Crew gewinnt, wenn alle Imposter raus sind. Der Jester gewinnt, wenn er rausgewählt wird.",
    ],
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    const scores: Record<string, number> = {};
    for (const p of ctx.players) scores[p.id] = carry.scores[p.id] ?? 0;
    return {
      phase: "setup",
      settings: carry.settings,
      mode: carry.settings.mode,
      roles: {},
      impCount: 0,
      word: "",
      iword: "",
      hint: "",
      cat: "",
      q: "",
      iq: "",
      answers: {},
      ready: [],
      round: 1,
      out: [],
      starter: null,
      talkEnds: null,
      pausedLeft: null,
      talkTotal: 0,
      votes: {},
      candidates: [],
      allowNobody: false,
      runoff: false,
      lastVote: null,
      guess: null,
      elim: null,
      outcome: null,
      scores,
      gained: {},
      used: carry.used,
      usedQ: carry.usedQ,
    };
  },

  validateMove(s, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const host = isHost(playerId, ctx);
    const isAlive = alive(s, ctx).includes(playerId);
    switch (m.type) {
      case "settings":
        if (s.phase !== "setup") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host stellt ein";
        return settingsPatchError(m.patch);
      case "custom":
        if (s.phase !== "setup") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host stellt ein";
        if (typeof m.text !== "string" || m.text.length > MAX_CUSTOM_TEXT) return "Zu viel Text";
        return null;
      case "start":
        if (s.phase !== "setup") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host kann starten";
        return startError(s);
      case "ready":
        if (s.phase !== "reveal") return "Gerade nicht";
        if (s.ready.includes(playerId)) return "Du bist schon bereit";
        if (s.mode === "fragen") {
          if (typeof m.answer !== "string" || !m.answer.trim()) return "Tippe zuerst deine Antwort ein";
          if (m.answer.length > MAX_ANSWER_LEN) return "Antwort ist zu lang";
        }
        return null;
      case "forceTalk":
        if (s.phase !== "reveal") return "Gerade nicht";
        if (!host) return "Nur der Host kann das";
        return null;
      case "pause":
      case "resume":
      case "addTime":
        if (s.phase !== "talk" || s.talkEnds === null) return "Kein Timer aktiv";
        if (!host) return "Nur der Host steuert den Timer";
        if (m.type === "pause" && s.pausedLeft !== null) return "Schon pausiert";
        if (m.type === "resume" && s.pausedLeft === null) return "Läuft schon";
        return null;
      case "toVote":
        if (s.phase !== "talk") return "Gerade nicht";
        if (!host) return "Nur der Host startet die Abstimmung";
        return null;
      case "claim":
        if (s.phase !== "talk") return "Gerade nicht";
        if (s.mode === "undercover") return "Im Undercover-Modus nicht möglich";
        if (!isAlive) return "Du bist schon raus";
        if (s.roles[playerId] !== "imposter") return "Du bist kein Imposter 😉";
        return null;
      case "vote": {
        if (s.phase !== "vote") return "Gerade wird nicht abgestimmt";
        if (!isAlive) return "Du bist raus und stimmst nicht mit ab";
        if (m.target === null) return s.allowNobody ? null : "Bitte wähle eine Person";
        if (typeof m.target !== "string" || !s.candidates.includes(m.target)) return "Diese Person steht nicht zur Wahl";
        if (m.target === playerId) return "Du kannst nicht dich selbst wählen";
        return null;
      }
      case "endVote":
        if (s.phase !== "vote") return "Gerade wird nicht abgestimmt";
        if (!host) return "Nur der Host kann das";
        if (Object.keys(s.votes).length === 0) return "Noch hat niemand abgestimmt";
        return null;
      case "guess":
        if (s.phase !== "guess" || !s.guess) return "Gerade nicht";
        if (s.guess.by !== playerId) return "Du rätst gerade nicht";
        if (s.guess.text !== null) return "Du hast schon geraten";
        if (typeof m.text !== "string" || !m.text.trim()) return "Tippe deinen Tipp ein";
        if (m.text.length > MAX_GUESS_LEN) return "Zu lang";
        return null;
      case "judge":
        if (s.phase !== "guess" || !s.guess || s.guess.text === null) return "Gerade nicht";
        if (s.roles[playerId] === "imposter") return "Das entscheiden die anderen";
        if (typeof m.correct !== "boolean") return "Ungültige Entscheidung";
        return null;
      case "skipGuess":
        if (s.phase !== "guess" || !s.guess || s.guess.text !== null) return "Gerade nicht";
        if (!host) return "Nur der Host kann das";
        if (s.guess.by === playerId) return "Rate einfach 😉";
        return null;
      case "next":
        if (s.phase !== "out") return "Gerade nicht";
        if (!host) return "Nur der Host kann weiter";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(s, playerId, move, ctx) {
    const now = ctx.now();
    switch (move.type) {
      case "settings":
        Object.assign(s.settings, move.patch);
        break;
      case "custom":
        s.settings.custom = parseCustomWords(move.text);
        if (s.settings.custom.length && !s.settings.cats.includes(CUSTOM_CAT)) s.settings.cats.push(CUSTOM_CAT);
        if (!s.settings.custom.length) s.settings.cats = s.settings.cats.filter((c) => c !== CUSTOM_CAT);
        break;
      case "start":
        deal(s, ctx);
        break;
      case "ready":
        if (s.mode === "fragen") s.answers[playerId] = (move.answer ?? "").trim();
        s.ready.push(playerId);
        if (ctx.players.every((p) => s.ready.includes(p.id))) startTalk(s, ctx);
        break;
      case "forceTalk":
        startTalk(s, ctx);
        break;
      case "pause":
        s.pausedLeft = Math.max(0, (s.talkEnds ?? now) - now);
        break;
      case "resume":
        s.talkEnds = now + (s.pausedLeft ?? 0);
        s.pausedLeft = null;
        break;
      case "addTime":
        if (s.pausedLeft !== null) s.pausedLeft += ADD_TIME_MS;
        else s.talkEnds = Math.max(s.talkEnds ?? now, now) + ADD_TIME_MS;
        s.talkTotal = Math.max(s.talkTotal, s.pausedLeft ?? (s.talkEnds ?? now) - now);
        break;
      case "toVote":
        startVote(s, ctx, alive(s, ctx), s.mode === "chaos", false);
        break;
      case "claim":
        s.talkEnds = null;
        s.pausedLeft = null;
        s.guess = { by: playerId, claimed: true, text: null };
        s.phase = "guess";
        break;
      case "vote": {
        s.votes[playerId] = move.target ?? "";
        if (alive(s, ctx).every((id) => id in s.votes)) tally(s, ctx);
        break;
      }
      case "endVote":
        tally(s, ctx);
        break;
      case "guess": {
        const g = s.guess!;
        g.text = move.text.trim();
        const target = s.mode === "fragen" ? s.q : s.word;
        if (guessMatches(g.text, target)) finish(s, "imposter", "stolen", g.by);
        break;
      }
      case "judge": {
        const g = s.guess!;
        if (move.correct) finish(s, "imposter", "stolen", g.by);
        else eliminate(s, ctx, g.by, true);
        break;
      }
      case "skipGuess":
        eliminate(s, ctx, s.guess!.by, true);
        break;
      case "next":
        s.round++;
        startTalk(s, ctx);
        break;
    }
    return s;
  },

  getView(s, playerId, ctx) {
    const { custom, ...settings } = s.settings;
    const host = isHost(playerId, ctx);
    const al = alive(s, ctx);
    const started = s.phase !== "setup";
    const showAnswers = s.mode === "fragen" && started && s.phase !== "reveal";
    const answers = ctx.players.map((p) => ({ id: p.id, text: s.answers[p.id] ?? "" }));
    const v: View = {
      phase: s.phase,
      mode: started ? s.mode : s.settings.mode,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      serverNow: ctx.now(),
      settings: { ...settings, cats: [...settings.cats], custom: host && !started ? custom : null, customCount: custom.length },
      card: started ? cardFor(s, playerId, ctx.players) : null,
      ready: s.phase === "reveal" ? [...s.ready] : [],
      round: s.round,
      alive: al,
      out: s.out,
      starter: started ? s.starter : null,
      impAlive: !started || s.mode === "chaos" ? null : aliveImp(s, ctx),
      jesterAlive: al.some((id) => s.roles[id] === "jester"),
      qa: showAnswers ? { question: s.q, answers } : null,
      timer:
        s.phase === "talk" && s.talkEnds !== null
          ? { endsAt: s.pausedLeft === null ? s.talkEnds : null, left: s.pausedLeft, total: s.talkTotal }
          : null,
      vote:
        s.phase === "vote"
          ? {
              candidates: s.candidates,
              nobody: s.allowNobody,
              runoff: s.runoff,
              voted: Object.keys(s.votes),
              ...(playerId in s.votes ? { mine: s.votes[playerId] || null } : {}),
            }
          : null,
      lastVote: s.lastVote,
      guess: s.guess ? { ...s.guess, canJudge: s.roles[playerId] !== undefined && s.roles[playerId] !== "imposter" } : null,
      elim: s.phase === "out" ? s.elim : null,
      final: null,
      scores: s.scores,
      gained: s.phase === "done" ? s.gained : {},
    };
    if (s.phase === "done" && s.outcome) {
      v.final = {
        winner: s.outcome.winner,
        ...outcomeText(s, ctx),
        roles: ctx.players.map((p) => ({ id: p.id, role: s.roles[p.id] ?? "crew" })),
        word: s.word,
        iword: s.iword,
        cat: s.cat,
        q: s.q,
        iq: s.iq,
        answers,
      };
    }
    return v;
  },

  getResult(s, ctx) {
    if (s.phase !== "done" || !s.outcome) return null;
    const { winner } = s.outcome;
    const { title, text } = outcomeText(s, ctx);
    return {
      winners: winner === "none" ? [] : ctx.players.filter((p) => s.roles[p.id] === winner).map((p) => p.id),
      message: `${title} ${text}`,
    };
  },

  nextDeadline(s) {
    return s.phase === "talk" && s.talkEnds !== null && s.pausedLeft === null ? s.talkEnds : null;
  },

  onTimeout(s, ctx) {
    // Zeit ist um → automatisch abstimmen
    if (s.phase === "talk") startVote(s, ctx, alive(s, ctx), s.mode === "chaos", false);
    else s.talkEnds = null;
    return s;
  },

  carryOver(s): Carry {
    return { settings: s.settings, scores: s.scores, used: s.used, usedQ: s.usedQ };
  },
});
