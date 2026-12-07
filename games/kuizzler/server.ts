/**
 * „Kuizzler“ – Quiz-Duell mit Wissens- und Schätzfragen (Server-Logik).
 *
 * Ablauf (Phase im Zustand):
 *   prep   – Jedes Handy trägt ein, wer daran mitspielt (Besitzer + beliebig viele zum
 *            Weiterreichen). Host wählt Kategorien + Zeit pro Frage und startet.
 *   play   – Alle Handys spielen GLEICHZEITIG dieselben 10 Fragen. Spielen mehrere Leute an
 *            einem Handy, kommen sie nacheinander dran (Übergabe-Bildschirm dazwischen).
 *            Punkte bleiben geheim. Jedes Handy sieht immer nur seine aktuelle Frage.
 *   reveal – Spannungs-Auswertung: Frage für Frage wachsen die Balken. Alle sehen denselben
 *            Schritt; jeder darf „Weiter“ tippen (der Schritt im Zug verhindert Doppel-Klicks).
 *   done   – Endstand (Raum geht auf „finished“).
 *
 * Geheimnisse: Lösungen + Antworten der anderen erst in der Auswertung, und auch dort nur
 * bis zum aktuell aufgedeckten Schritt (kein Vorspulen per Netzwerk-Tab).
 */
import { defineGame, type GameContext } from "../types";
import { RAW_QUESTIONS } from "./questions";
import {
  CATEGORY_IDS,
  DEFAULT_SECONDS,
  LATE_GRACE_MS,
  MAX_CONTESTANTS,
  MAX_NAME_LENGTH,
  MAX_PER_DEVICE,
  NEXT_QUESTION_DELAY_MS,
  QUESTIONS_PER_GAME,
  TIME_OPTIONS,
  categoryLabel,
  scoreAnswer,
  snapEstimate,
  sumPoints,
  type Answer,
  type CategoryId,
  type PublicQuestion,
  type RawQuestion,
  type SolvedQuestion,
} from "./rules";

// ------------------------------------------------------------------ Typen

export interface Settings {
  /** leer = komplett zufällig aus allen Kategorien */
  categories: CategoryId[];
  /** Sekunden pro Frage, 0 = entspannt */
  seconds: number;
}

export interface Contestant {
  /** "<Spieler-ID>:<Nr>" – Nr 0 ist der Handy-Besitzer */
  id: string;
  /** Spieler-ID des Handys (Raum-Spieler), an dem gespielt wird */
  device: string;
  name: string;
  /** Farbe 1–6 (→ --fun-1 … --fun-6) */
  color: number;
}

interface Cursor {
  /** Wer an diesem Handy gerade dran ist (Index in der Handy-Reihenfolge) */
  idx: number;
  /** Aktuelle Frage */
  q: number;
  /** Frage sichtbar seit (Serverzeit); null = wartet auf „Los“ (Übergabe) */
  startedAt: number | null;
  done: boolean;
}

export interface State {
  phase: "prep" | "play" | "reveal" | "done";
  settings: Settings;
  /** Handy (Spieler-ID) → weitere Namen, die an diesem Handy mitspielen */
  locals: Record<string, string[]>;
  contestants: Contestant[];
  questions: SolvedQuestion[];
  /** Teilnehmer-ID → Antwort je Frage (null = noch nicht beantwortet) */
  answers: Record<string, (Answer | null)[]>;
  cursors: Record<string, Cursor>;
  /** -1 = Intro, 0…9 = aufgedeckte Frage, 10 = Endstand */
  revealStep: number;
  /** Zuletzt gespielte Fragen (für „Nochmal spielen“ ohne Wiederholungen) */
  usedIds: string[];
}

export type Move =
  | { type: "settings"; categories: string[]; seconds: number }
  | { type: "locals"; names: string[] }
  | { type: "go" }
  | { type: "begin" }
  | { type: "answer"; q: number; value: number | null; timedOut?: boolean }
  | { type: "drop"; device: string }
  | { type: "next"; step: number }
  | { type: "skip" };

export interface ContestantInfo extends Contestant {
  answered: number;
  finished: boolean;
}

export interface RevealRound {
  question: SolvedQuestion;
  /** Teilnehmer-ID → Antwort */
  answers: Record<string, Answer>;
}

export interface View {
  phase: State["phase"];
  hostId: string | null;
  settings: Settings;
  serverNow: number;
  total: number;
  locals: Record<string, string[]>;
  contestants: ContestantInfo[];
  /** Was an DIESEM Handy los ist (nur während „play“) */
  me: {
    queue: Contestant[];
    idx: number;
    q: number;
    startedAt: number | null;
    done: boolean;
    question: PublicQuestion | null;
  } | null;
  /** Nur in „reveal“/„done“: Fragen bis zum aktuellen Schritt */
  reveal: { step: number; rounds: RevealRound[] } | null;
  /** Nur in „done“: Endstand */
  ranking: { id: string; name: string; color: number; points: number; hits: number; rank: number }[] | null;
}

interface Carry {
  settings: Settings;
  locals: Record<string, string[]>;
  usedIds: string[];
}

// ------------------------------------------------------------------ Helfer

function isHost(playerId: string, ctx: GameContext): boolean {
  return ctx.hostId ? ctx.hostId === playerId : ctx.players[0]?.id === playerId;
}

function cleanName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH) : "";
}

function readSettings(raw: unknown): Settings {
  const s = (raw ?? {}) as Partial<Settings>;
  const categories = Array.isArray(s.categories)
    ? ([...new Set(s.categories)].filter((c) => CATEGORY_IDS.includes(c)) as CategoryId[])
    : [];
  const seconds = (TIME_OPTIONS as readonly number[]).includes(s.seconds as number) ? (s.seconds as number) : DEFAULT_SECONDS;
  return { categories, seconds };
}

function shuffle<T>(arr: T[], random: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 10 Fragen: 6–7 Wissen + 3–4 Schätzen, zuletzt gespielte möglichst vermeiden */
export function pickQuestions(categories: CategoryId[], random: () => number, avoid: string[] = []): SolvedQuestion[] {
  const pool = categories.length ? RAW_QUESTIONS.filter((q) => categories.includes(q.cat)) : RAW_QUESTIONS;
  const avoidSet = new Set(avoid);
  const freshFirst = (list: RawQuestion[]) => {
    const s = shuffle(list, random);
    return [...s.filter((q) => !avoidSet.has(q.id)), ...s.filter((q) => avoidSet.has(q.id))];
  };
  const mc = freshFirst(pool.filter((q) => q.type === "mc"));
  const est = freshFirst(pool.filter((q) => q.type === "est"));
  const nEst = Math.min(est.length, 3 + Math.floor(random() * 2));
  const nMc = Math.min(mc.length, QUESTIONS_PER_GAME - nEst);
  const extra = Math.max(0, Math.min(est.length - nEst, QUESTIONS_PER_GAME - nEst - nMc));
  const picked = shuffle([...mc.slice(0, nMc), ...est.slice(0, nEst + extra)], random);
  return picked.map((raw) => {
    const base = { id: raw.id, category: categoryLabel(raw.cat), type: raw.type, text: raw.text, fact: raw.fact };
    if (raw.type === "mc") {
      const options = shuffle([raw.correct!, ...raw.wrong!], random);
      return { ...base, options, correctIndex: options.indexOf(raw.correct!) };
    }
    return {
      ...base,
      unit: raw.unit,
      min: raw.min,
      max: raw.max,
      step: raw.step,
      isYear: raw.isYear,
      answer: raw.answer,
      tolerance: raw.tolerance,
    };
  });
}

/** Frage ohne Lösung (für die Spielphase) */
function publicQuestion(q: SolvedQuestion): PublicQuestion {
  const { correctIndex, answer, tolerance, fact, ...rest } = q;
  void correctIndex;
  void answer;
  void tolerance;
  void fact;
  return rest;
}

const queueOf = (state: State, device: string) => state.contestants.filter((c) => c.device === device);

function totalContestants(state: State, ctx: GameContext): number {
  return ctx.players.reduce((n, p) => n + 1 + (state.locals[p.id]?.length ?? 0), 0);
}

/** Zum nächsten Schritt an diesem Handy: nächste Frage, nächste Person oder fertig */
function advance(state: State, device: string, now: number): void {
  const cur = state.cursors[device];
  const queue = queueOf(state, device);
  cur.q++;
  if (cur.q >= state.questions.length) {
    cur.idx++;
    cur.q = 0;
    cur.startedAt = null; // Übergabe an die nächste Person
    if (cur.idx >= queue.length) cur.done = true;
  } else {
    cur.startedAt = now + NEXT_QUESTION_DELAY_MS;
  }
  checkAllDone(state);
}

function checkAllDone(state: State): void {
  if (state.phase === "play" && Object.values(state.cursors).every((c) => c.done)) {
    state.phase = "reveal";
    state.revealStep = -1;
  }
}

function deadlineOf(state: State, cur: Cursor): number | null {
  if (state.settings.seconds <= 0 || cur.done || cur.startedAt === null) return null;
  return cur.startedAt + state.settings.seconds * 1000 + LATE_GRACE_MS;
}

function record(state: State, device: string, value: number | null, timedOut: boolean): void {
  const cur = state.cursors[device];
  const who = queueOf(state, device)[cur.idx];
  const q = state.questions[cur.q];
  const { points, hit } = scoreAnswer(q, value);
  state.answers[who.id][cur.q] = { value, timedOut, points, hit };
}

function ranking(state: State) {
  const rows = state.contestants.map((c) => {
    const list = (state.answers[c.id] ?? []).filter((a): a is Answer => a !== null);
    return { id: c.id, name: c.name, color: c.color, points: sumPoints(list), hits: list.filter((a) => a.hit).length };
  });
  rows.sort((a, b) => b.points - a.points);
  return rows.map((r) => ({ ...r, rank: rows.findIndex((x) => x.points === r.points) + 1 }));
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "kuizzler",
    name: "Kuizzler",
    description: "Quiz-Duell mit Wissens- & Schätzfragen – jeder am eigenen Handy oder Handy weiterreichen.",
    icon: "🕹️",
    thumbnail: "/kuizzler/thumb.svg",
    rules: [
      "10 Fragen: Wissensfragen mit 4 Antworten und Schätzfragen mit Regler – je näher dran, desto mehr Punkte.",
      "Alle spielen gleichzeitig auf dem eigenen Handy. Mehrere an einem Handy? Einfach Mitspieler eintragen und das Handy weiterreichen.",
      "Die Punkte bleiben geheim, bis alle fertig sind.",
      "Dann wachsen die Balken Frage für Frage – wer liegt am Ende vorn?",
    ],
    minPlayers: 1,
    maxPlayers: MAX_CONTESTANTS,
  },

  setup(ctx) {
    const carry = (ctx.carry ?? {}) as Partial<Carry>;
    const locals: Record<string, string[]> = {};
    for (const p of ctx.players) {
      const names = carry.locals?.[p.id];
      if (Array.isArray(names)) locals[p.id] = names.map(cleanName).filter(Boolean).slice(0, MAX_PER_DEVICE - 1);
    }
    return {
      phase: "prep",
      settings: readSettings(carry.settings),
      locals,
      contestants: [],
      questions: [],
      answers: {},
      cursors: {},
      revealStep: -1,
      usedIds: Array.isArray(carry.usedIds) ? carry.usedIds.filter((x) => typeof x === "string").slice(-400) : [],
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const now = ctx.now();
    switch (m.type) {
      case "settings": {
        if (state.phase !== "prep") return "Das Quiz läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host wählt die Einstellungen";
        if (!Array.isArray(m.categories) || m.categories.length > CATEGORY_IDS.length) return "Ungültige Kategorien";
        if (m.categories.some((c) => typeof c !== "string" || !CATEGORY_IDS.includes(c))) return "Unbekannte Kategorie";
        if (!(TIME_OPTIONS as readonly number[]).includes(m.seconds as number)) return "Ungültige Zeit";
        return null;
      }
      case "locals": {
        if (state.phase !== "prep") return "Das Quiz läuft schon";
        if (!Array.isArray(m.names) || m.names.length > MAX_PER_DEVICE - 1) return `Höchstens ${MAX_PER_DEVICE} Spieler pro Handy`;
        if (m.names.some((n) => typeof n !== "string" || !cleanName(n))) return "Bitte für jeden Mitspieler einen Namen eingeben";
        const others = totalContestants(state, ctx) - 1 - (state.locals[playerId]?.length ?? 0);
        if (others + 1 + m.names.length > MAX_CONTESTANTS) return `Höchstens ${MAX_CONTESTANTS} Spieler insgesamt`;
        return null;
      }
      case "go":
        if (state.phase !== "prep") return "Das Quiz läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host kann starten";
        if (totalContestants(state, ctx) > MAX_CONTESTANTS) return `Höchstens ${MAX_CONTESTANTS} Spieler insgesamt`;
        return null;
      case "begin": {
        if (state.phase !== "play") return "Gerade nicht";
        const cur = state.cursors[playerId];
        if (!cur || cur.done) return "Du bist schon fertig";
        if (cur.startedAt !== null) return null; // doppelt getippt – harmlos
        return null;
      }
      case "answer": {
        if (state.phase !== "play") return "Gerade wird nicht geantwortet";
        const cur = state.cursors[playerId];
        if (!cur || cur.done || cur.startedAt === null) return "Gerade keine Frage offen";
        if (m.q !== cur.q) return "Diese Frage ist schon vorbei";
        if (now < cur.startedAt - 400) return "Zu früh";
        const dl = deadlineOf(state, cur);
        if (dl !== null && now > dl) return "Zeit abgelaufen";
        const q = state.questions[cur.q];
        if (m.value === null) return null;
        if (typeof m.value !== "number" || !Number.isFinite(m.value)) return "Ungültige Antwort";
        if (q.type === "mc") {
          if (!Number.isInteger(m.value) || m.value < 0 || m.value >= (q.options?.length ?? 0)) return "Ungültige Antwort";
        } else if (m.value < (q.min ?? 0) || m.value > (q.max ?? 0)) {
          return "Schätzung außerhalb des Bereichs";
        }
        return null;
      }
      case "drop": {
        if (state.phase !== "play") return "Gerade nicht";
        if (!isHost(playerId, ctx)) return "Nur der Host kann das";
        const cur = typeof m.device === "string" ? state.cursors[m.device] : undefined;
        if (!cur || cur.done) return "Dieses Handy ist schon fertig";
        if (m.device === playerId) return "Du kannst dich nicht selbst rausnehmen";
        return null;
      }
      case "next":
        if (state.phase !== "reveal") return "Die Auswertung läuft nicht";
        if (!Number.isInteger(m.step)) return "Ungültiger Schritt";
        // Ein anderer war schneller → kein Fehler-Toast, einfach ignorieren
        return null;
      case "skip":
        if (state.phase !== "reveal") return "Die Auswertung läuft nicht";
        if (!isHost(playerId, ctx)) return "Nur der Host kann vorspulen";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const now = ctx.now();
    switch (move.type) {
      case "settings":
        state.settings = readSettings({ categories: move.categories, seconds: move.seconds });
        break;
      case "locals":
        state.locals[playerId] = move.names.map(cleanName);
        break;
      case "go": {
        let color = 0;
        state.contestants = [];
        for (const p of ctx.players) {
          const names = [p.name, ...(state.locals[p.id] ?? [])];
          names.forEach((name, i) => {
            state.contestants.push({ id: `${p.id}:${i}`, device: p.id, name, color: (color++ % 6) + 1 });
          });
        }
        state.questions = pickQuestions(state.settings.categories, ctx.random, state.usedIds);
        state.usedIds = [...state.usedIds, ...state.questions.map((q) => q.id)].slice(-400);
        state.answers = {};
        for (const c of state.contestants) state.answers[c.id] = state.questions.map(() => null);
        state.cursors = {};
        for (const p of ctx.players) state.cursors[p.id] = { idx: 0, q: 0, startedAt: null, done: false };
        state.phase = "play";
        state.revealStep = -1;
        break;
      }
      case "begin": {
        const cur = state.cursors[playerId];
        if (cur.startedAt === null) cur.startedAt = now + 300;
        break;
      }
      case "answer": {
        const q = state.questions[state.cursors[playerId].q];
        const value = move.value === null ? null : q.type === "est" ? snapEstimate(q, move.value) : move.value;
        record(state, playerId, value, move.timedOut === true);
        advance(state, playerId, now);
        break;
      }
      case "drop": {
        // Teilnehmer dieses Handys, die nicht fertig sind, verlassen die Runde
        const unfinished = new Set(
          queueOf(state, move.device)
            .filter((c) => state.answers[c.id].some((a) => a === null))
            .map((c) => c.id),
        );
        state.contestants = state.contestants.filter((c) => !unfinished.has(c.id));
        for (const id of unfinished) delete state.answers[id];
        state.cursors[move.device].done = true;
        state.cursors[move.device].startedAt = null;
        checkAllDone(state);
        break;
      }
      case "next":
        if (move.step === state.revealStep) {
          state.revealStep++;
          if (state.revealStep >= state.questions.length) state.phase = "done";
        }
        break;
      case "skip":
        state.revealStep = state.questions.length;
        state.phase = "done";
        break;
    }
    return state;
  },

  getView(state, playerId, ctx) {
    const answeredOf = (id: string) => (state.answers[id] ?? []).filter((a) => a !== null).length;
    const contestants = state.contestants.map((c) => {
      const answered = answeredOf(c.id);
      return { ...c, answered, finished: answered >= state.questions.length };
    });

    let me: View["me"] = null;
    const cur = state.cursors[playerId];
    if (state.phase === "play" && cur) {
      me = {
        queue: queueOf(state, playerId),
        idx: cur.idx,
        q: cur.q,
        startedAt: cur.startedAt,
        done: cur.done,
        question: !cur.done && cur.startedAt !== null ? publicQuestion(state.questions[cur.q]) : null,
      };
    }

    let reveal: View["reveal"] = null;
    if (state.phase === "reveal" || state.phase === "done") {
      const upTo = Math.min(state.revealStep, state.questions.length - 1);
      const rounds: RevealRound[] = [];
      for (let i = 0; i <= upTo; i++) {
        const answers: Record<string, Answer> = {};
        for (const c of state.contestants) {
          answers[c.id] = state.answers[c.id]?.[i] ?? { value: null, timedOut: true, points: 0, hit: false };
        }
        rounds.push({ question: state.questions[i], answers });
      }
      reveal = { step: state.revealStep, rounds };
    }

    return {
      phase: state.phase,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      settings: state.settings,
      serverNow: ctx.now(),
      total: state.questions.length || QUESTIONS_PER_GAME,
      locals: state.locals,
      contestants,
      me,
      reveal,
      ranking: state.phase === "done" ? ranking(state) : null,
    };
  },

  getResult(state) {
    if (state.phase !== "done") return null;
    const rows = ranking(state);
    if (!rows.length) return { winners: [], message: "Niemand hat zu Ende gespielt." };
    const top = rows.filter((r) => r.rank === 1);
    const winners = [...new Set(state.contestants.filter((c) => top.some((t) => t.id === c.id)).map((c) => c.device))];
    const message =
      rows.length === 1
        ? `${top[0].name}: ${top[0].points} Punkte, ${top[0].hits}/${state.questions.length} Treffer`
        : top.length === 1
          ? `🏆 ${top[0].name} gewinnt mit ${top[0].points} Punkten!`
          : `🤝 Gleichstand: ${top.map((t) => t.name).join(" & ")} mit je ${top[0].points} Punkten`;
    return { winners, message };
  },

  nextDeadline(state) {
    if (state.phase !== "play") return null;
    let next: number | null = null;
    for (const cur of Object.values(state.cursors)) {
      const d = deadlineOf(state, cur);
      if (d !== null && (next === null || d < next)) next = d;
    }
    return next;
  },

  onTimeout(state, ctx) {
    const now = ctx.now();
    for (const [device, cur] of Object.entries(state.cursors)) {
      const d = deadlineOf(state, cur);
      if (d !== null && now >= d) {
        record(state, device, null, true);
        advance(state, device, now);
      }
    }
    return state;
  },

  carryOver(state): Carry {
    return { settings: state.settings, locals: state.locals, usedIds: state.usedIds };
  },
});
