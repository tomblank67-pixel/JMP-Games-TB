/**
 * „Stadt, Land, Fluss“ – Partyspiel mit frei wählbaren (auch eigenen) Kategorien.
 *
 * Ablauf (Phase im Zustand):
 *   prep    – Kategorien-Manager + Einstellungen (Host); Mitspieler dürfen Kategorien vorschlagen
 *   spin    – Buchstabe wird gezogen (Animation im Browser, SPIN_MS)
 *   write   – alle schreiben gleichzeitig; Timer und/oder „STOPP!“ → Endspurt
 *   collect – kurze Nachfrist: Browser schicken ihre letzten Eingaben
 *   review  – Kategorie für Kategorie: alle Antworten aufgedeckt, Zweifel (Mehrheit streicht),
 *             ⭐ für lustige Antworten, „Passt“ → nächste Kategorie
 *   board   – Zwischenstand mit Runden-Zuwachs (Host: nächste Runde)
 *   done    – Siegerpodest + beste Antworten (Raum geht auf „finished“)
 *
 * Geheim bleiben: die Antworten der anderen bis zur Auswertung (während des Schreibens
 * sieht jeder von den anderen nur, wie viele Felder sie schon gefüllt haben).
 */
import { defineGame, type GameContext } from "../types";
import {
  ANSWER_MAX_LEN,
  COLLECT_MS,
  MAX_ACTIVE,
  MAX_CATS,
  MIN_ACTIVE,
  PRESETS,
  PRESET_IDS,
  SPIN_MS,
  cleanCatName,
  letterPool,
  normalize,
  readCats,
  readSettings,
  scoreCategory,
  settingsPatchError,
  vetoesNeeded,
  type Cat,
  type PresetId,
  type Settings,
  type Status,
} from "./rules";

export type Phase = "prep" | "spin" | "write" | "collect" | "review" | "board" | "done";

export interface Best {
  text: string;
  by: string;
  cat: string;
  letter: string;
  likes: number;
  pts: number;
}

export interface State {
  phase: Phase;
  settings: Settings;
  cats: Cat[];
  nextId: number;
  /** Kategorien dieser Partie (beim Start festgelegt) */
  active: string[];
  round: number;
  letter: string;
  used: string[];
  spinEnds: number | null;
  /** Ende der Schreibphase (null = Stopp-Modus ohne Stopp) */
  endsAt: number | null;
  stopBy: string | null;
  collectEnds: number | null;
  answers: Record<string, string[]>;
  /** wer in der Nachfrist schon geliefert hat */
  submitted: string[];
  /** aktuelle Kategorie in der Auswertung */
  idx: number;
  /** Zweifler bzw. Sterne pro Spieler (Antwort der aktuellen Kategorie) */
  vetoes: Record<string, string[]>;
  likes: Record<string, string[]>;
  ready: string[];
  /** Punkte pro Spieler und Kategorie dieser Runde */
  pts: Record<string, number[]>;
  status: Record<string, Status[]>;
  scores: Record<string, number>;
  gained: Record<string, number>;
  best: Best[];
}

export type SettingsPatch = Partial<Settings>;

export type Move =
  | { type: "settings"; patch: SettingsPatch }
  | { type: "addCat"; name: string }
  | { type: "toggleCat"; id: number }
  | { type: "delCat"; id: number }
  | { type: "preset"; preset: PresetId }
  | { type: "start" }
  | { type: "answers"; answers: string[] }
  | { type: "stop"; answers: string[] }
  | { type: "veto"; target: string; on: boolean }
  | { type: "like"; target: string; on: boolean }
  | { type: "ready" }
  | { type: "next" };

export interface ReviewEntry {
  id: string;
  text: string;
  status: Status;
  group: number;
  pts: number;
  vetoes: string[];
  likes: number;
  liked: boolean;
}

export interface SheetRow {
  id: string;
  answers: { text: string; pts: number; status: Status }[];
}

export interface View {
  phase: Phase;
  hostId: string | null;
  serverNow: number;
  settings: Settings;
  cats: Cat[];
  active: string[];
  round: number;
  rounds: number;
  letter: string | null;
  used: string[];
  spinEnds: number | null;
  write: {
    endsAt: number | null;
    stopBy: string | null;
    /** eigene Antworten (für Neuladen mitten in der Runde) */
    mine: string[];
    /** gefüllte Felder pro Spieler */
    filled: Record<string, number>;
  } | null;
  review: {
    idx: number;
    entries: ReviewEntry[];
    ready: string[];
    need: number;
  } | null;
  scores: Record<string, number>;
  gained: Record<string, number>;
  sheet: SheetRow[] | null;
  best: Best[] | null;
}

interface Carry {
  settings: Settings;
  cats: Cat[];
}

// ------------------------------------------------------------------ Helfer

const isHost = (id: string, ctx: GameContext) => (ctx.hostId ? ctx.hostId === id : ctx.players[0]?.id === id);
const ids = (ctx: GameContext) => ctx.players.map((p) => p.id);

function cleanAnswers(raw: unknown, n: number): string[] | null {
  if (!Array.isArray(raw) || raw.length !== n) return null;
  if (!raw.every((a) => typeof a === "string" && a.length <= ANSWER_MAX_LEN * 2)) return null;
  return raw.map((a: string) => a.replace(/\s+/g, " ").trim().slice(0, ANSWER_MAX_LEN));
}

function startRound(s: State, ctx: GameContext): void {
  let pool = letterPool(s.settings).filter((l) => !s.used.includes(l));
  if (!pool.length) {
    s.used = [];
    pool = letterPool(s.settings);
  }
  s.letter = pool[Math.floor(ctx.random() * pool.length)];
  s.used.push(s.letter);
  s.answers = {};
  for (const id of ids(ctx)) s.answers[id] = s.active.map(() => "");
  s.submitted = [];
  s.stopBy = null;
  s.endsAt = null;
  s.collectEnds = null;
  s.spinEnds = ctx.now() + SPIN_MS;
  s.phase = "spin";
}

function startWrite(s: State, ctx: GameContext): void {
  s.phase = "write";
  s.spinEnds = null;
  s.endsAt = s.settings.timer > 0 ? ctx.now() + s.settings.timer * 1000 : null;
}

function startCollect(s: State, ctx: GameContext): void {
  s.phase = "collect";
  s.endsAt = null;
  s.collectEnds = ctx.now() + COLLECT_MS;
}

function startReview(s: State, ctx: GameContext): void {
  s.phase = "review";
  s.collectEnds = null;
  s.idx = 0;
  s.pts = {};
  s.status = {};
  for (const id of ids(ctx)) {
    s.pts[id] = s.active.map(() => 0);
    s.status[id] = s.active.map((): Status => "empty");
  }
  openCategory(s);
}

function openCategory(s: State): void {
  s.vetoes = {};
  s.likes = {};
  s.ready = [];
}

function scored(s: State, ctx: GameContext) {
  return scoreCategory(
    ids(ctx).map((id) => ({ id, text: s.answers[id]?.[s.idx] ?? "" })),
    s.letter,
    (id) => s.vetoes[id]?.length ?? 0,
    ctx.players.length,
  );
}

/** Aktuelle Kategorie festschreiben, weiter zur nächsten bzw. Rundenende */
function closeCategory(s: State, ctx: GameContext): void {
  const cat = s.active[s.idx];
  for (const r of scored(s, ctx)) {
    s.pts[r.id][s.idx] = r.pts;
    s.status[r.id][s.idx] = r.status;
    const likes = s.likes[r.id]?.length ?? 0;
    if (r.status === "ok" && (likes > 0 || r.pts === 20)) {
      s.best.push({ text: r.text, by: r.id, cat, letter: s.letter, likes, pts: r.pts });
    }
  }
  if (s.best.length > 80) {
    s.best.sort((a, b) => b.likes - a.likes || b.pts - a.pts);
    s.best.length = 80;
  }
  if (s.idx < s.active.length - 1) {
    s.idx++;
    openCategory(s);
    return;
  }
  // Runde vorbei
  s.gained = {};
  for (const id of ids(ctx)) {
    const g = s.pts[id].reduce((a, b) => a + b, 0);
    s.gained[id] = g;
    s.scores[id] = (s.scores[id] ?? 0) + g;
  }
  s.phase = s.round >= s.settings.rounds ? "done" : "board";
}

function filledCount(list: string[] | undefined): number {
  return (list ?? []).filter((a) => a.trim()).length;
}

function readCarry(raw: unknown): Carry {
  const c = (raw ?? {}) as Partial<Carry>;
  return { settings: readSettings(c.settings), cats: readCats(c.cats) };
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "stadtland",
    name: "Stadt, Land, Fluss",
    description: "Der Klassiker mit eigenen Kategorien: Buchstabe ziehen, schreiben, STOPP!",
    icon: "📝",
    thumbnail: "/stadtland/thumb.svg",
    minPlayers: 2,
    maxPlayers: 12,
    rules: [
      "Der Host stellt Kategorien zusammen – Klassiker, Party-Sets oder eure eigenen.",
      "Ein Buchstabe wird gezogen. Alle füllen gleichzeitig ihre Kategorien aus.",
      "Wer alles hat, drückt STOPP! – dann bleiben allen anderen nur noch ein paar Sekunden.",
      "Gemeinsam auswerten: 20 Punkte für die einzige Antwort, 10 für eine eigene, 5 für doppelte. Zweifelt die Mehrheit, zählt sie nicht.",
    ],
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    const scores: Record<string, number> = {};
    for (const id of ids(ctx)) scores[id] = 0;
    return {
      phase: "prep",
      settings: carry.settings,
      cats: carry.cats,
      nextId: Math.max(0, ...carry.cats.map((c) => c.id)) + 1,
      active: [],
      round: 0,
      letter: "",
      used: [],
      spinEnds: null,
      endsAt: null,
      stopBy: null,
      collectEnds: null,
      answers: {},
      submitted: [],
      idx: 0,
      vetoes: {},
      likes: {},
      ready: [],
      pts: {},
      status: {},
      scores,
      gained: {},
      best: [],
    };
  },

  validateMove(s, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const host = isHost(playerId, ctx);
    const inPrep = () => (s.phase !== "prep" ? "Das Spiel läuft schon" : null);
    const target = () => {
      if (s.phase !== "review") return "Gerade wird nicht ausgewertet";
      if (typeof m.target !== "string" || !ids(ctx).includes(m.target)) return "Unbekannter Spieler";
      if (m.target === playerId) return "Nicht bei deiner eigenen Antwort";
      if (typeof m.on !== "boolean") return "Ungültiger Zug";
      return null;
    };
    switch (m.type) {
      case "settings":
        if (!host) return "Nur der Host stellt ein";
        return inPrep() ?? settingsPatchError(m.patch);
      case "addCat": {
        const err = inPrep();
        if (err) return err;
        if (!host && !s.settings.suggest) return "Nur der Host fügt Kategorien hinzu";
        if (typeof m.name !== "string") return "Ungültiger Name";
        const name = cleanCatName(m.name);
        if (!normalize(name)) return "Gib einen Namen ein";
        if (s.cats.some((c) => normalize(c.name) === normalize(name))) return "Diese Kategorie gibt es schon";
        if (s.cats.length >= MAX_CATS) return "Die Liste ist voll – lösch erst eine";
        if (!host && s.cats.filter((c) => c.by === playerId).length >= 5) return "Höchstens 5 Vorschläge pro Person";
        return null;
      }
      case "toggleCat": {
        const err = inPrep();
        if (err) return err;
        if (!host) return "Nur der Host wählt Kategorien";
        const c = s.cats.find((x) => x.id === m.id);
        if (!c) return "Unbekannte Kategorie";
        if (!c.on && s.cats.filter((x) => x.on).length >= MAX_ACTIVE) return `Höchstens ${MAX_ACTIVE} Kategorien pro Runde`;
        return null;
      }
      case "delCat": {
        const err = inPrep();
        if (err) return err;
        const c = s.cats.find((x) => x.id === m.id);
        if (!c) return "Unbekannte Kategorie";
        if (!host && c.by !== playerId) return "Nur der Host kann das löschen";
        return null;
      }
      case "preset":
        if (!host) return "Nur der Host wählt Kategorien";
        return inPrep() ?? (PRESET_IDS.includes(m.preset as PresetId) ? null : "Unbekanntes Set");
      case "start": {
        const err = inPrep();
        if (err) return err;
        if (!host) return "Nur der Host kann starten";
        const n = s.cats.filter((c) => c.on).length;
        if (n < MIN_ACTIVE) return `Wähle mindestens ${MIN_ACTIVE} Kategorien`;
        if (n > MAX_ACTIVE) return `Höchstens ${MAX_ACTIVE} Kategorien`;
        return null;
      }
      case "answers":
        if (s.phase !== "write" && s.phase !== "collect") return "Die Schreibphase ist vorbei";
        return cleanAnswers(m.answers, s.active.length) ? null : "Ungültige Antworten";
      case "stop": {
        if (s.phase !== "write") return "Gerade nicht";
        if (s.stopBy) return "Es wurde schon STOPP gerufen";
        const a = cleanAnswers(m.answers, s.active.length);
        if (!a) return "Ungültige Antworten";
        if (s.settings.stopAll && !host && a.some((x) => !x)) return "Fülle erst alle Felder aus";
        if (!host && a.every((x) => !x)) return "Schreib erst etwas";
        return null;
      }
      case "veto":
      case "like": {
        const err = target();
        if (err) return err;
        const text = s.answers[m.target as string]?.[s.idx] ?? "";
        if (!text.trim()) return "Da steht nichts";
        return null;
      }
      case "ready":
        if (s.phase !== "review") return "Gerade nicht";
        if (s.ready.includes(playerId)) return null;
        return null;
      case "next":
        if (s.phase !== "review" && s.phase !== "board") return "Gerade nicht";
        if (!host) return "Nur der Host kann weiter";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(s, playerId, move, ctx) {
    const host = isHost(playerId, ctx);
    switch (move.type) {
      case "settings":
        Object.assign(s.settings, move.patch);
        break;
      case "addCat": {
        const on = host && s.cats.filter((c) => c.on).length < MAX_ACTIVE;
        s.cats.push({ id: s.nextId++, name: cleanCatName(move.name), on, by: host ? null : playerId });
        break;
      }
      case "toggleCat": {
        const c = s.cats.find((x) => x.id === move.id)!;
        c.on = !c.on;
        c.by = null; // vom Host angenommen
        break;
      }
      case "delCat":
        s.cats = s.cats.filter((x) => x.id !== move.id);
        break;
      case "preset": {
        const names = PRESETS[move.preset].cats;
        const keys = names.map(normalize);
        for (const c of s.cats) c.on = keys.includes(normalize(c.name));
        for (const name of names) {
          if (!s.cats.some((c) => normalize(c.name) === normalize(name))) {
            s.cats.push({ id: s.nextId++, name, on: true, by: null });
          }
        }
        // eingebaute Sets vorne, in Set-Reihenfolge
        s.cats.sort((a, b) => {
          const ia = keys.indexOf(normalize(a.name));
          const ib = keys.indexOf(normalize(b.name));
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        });
        if (s.cats.length > MAX_CATS) s.cats = s.cats.filter((c, i) => c.on || i < MAX_CATS);
        break;
      }
      case "start":
        s.active = s.cats.filter((c) => c.on).map((c) => c.name);
        s.round = 1;
        startRound(s, ctx);
        break;
      case "answers":
        s.answers[playerId] = cleanAnswers(move.answers, s.active.length)!;
        if (s.phase === "collect") {
          if (!s.submitted.includes(playerId)) s.submitted.push(playerId);
          if (ids(ctx).every((id) => s.submitted.includes(id))) startReview(s, ctx);
        }
        break;
      case "stop": {
        s.answers[playerId] = cleanAnswers(move.answers, s.active.length)!;
        s.stopBy = playerId;
        const end = ctx.now() + s.settings.endspurt * 1000;
        s.endsAt = s.endsAt === null ? end : Math.min(s.endsAt, end);
        break;
      }
      case "veto":
      case "like": {
        const map = move.type === "veto" ? s.vetoes : s.likes;
        const list = (map[move.target] ??= []).filter((id) => id !== playerId);
        if (move.on) list.push(playerId);
        map[move.target] = list;
        break;
      }
      case "ready":
        if (!s.ready.includes(playerId)) s.ready.push(playerId);
        if (ids(ctx).every((id) => s.ready.includes(id))) closeCategory(s, ctx);
        break;
      case "next":
        if (s.phase === "review") closeCategory(s, ctx);
        else {
          s.round++;
          startRound(s, ctx);
        }
        break;
    }
    return s;
  },

  getView(s, playerId, ctx) {
    const pl = ids(ctx);
    const v: View = {
      phase: s.phase,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      serverNow: ctx.now(),
      settings: { ...s.settings },
      cats: s.cats.map((c) => ({ ...c })),
      active: [...s.active],
      round: s.round,
      rounds: s.settings.rounds,
      letter: s.phase === "prep" ? null : s.letter,
      used: [...s.used],
      spinEnds: s.phase === "spin" ? s.spinEnds : null,
      write: null,
      review: null,
      scores: { ...s.scores },
      gained: s.phase === "board" || s.phase === "done" ? { ...s.gained } : {},
      sheet: null,
      best: null,
    };
    if (s.phase === "spin" || s.phase === "write" || s.phase === "collect") {
      const filled: Record<string, number> = {};
      for (const id of pl) filled[id] = filledCount(s.answers[id]);
      v.write = {
        endsAt: s.phase === "collect" ? null : s.endsAt,
        stopBy: s.stopBy,
        mine: [...(s.answers[playerId] ?? s.active.map(() => ""))],
        filled,
      };
    }
    if (s.phase === "review") {
      v.review = {
        idx: s.idx,
        entries: scored(s, ctx).map((r) => ({
          ...r,
          vetoes: [...(s.vetoes[r.id] ?? [])],
          likes: s.likes[r.id]?.length ?? 0,
          liked: (s.likes[r.id] ?? []).includes(playerId),
        })),
        ready: [...s.ready],
        need: vetoesNeeded(ctx.players.length),
      };
    }
    if (s.phase === "board" || s.phase === "done") {
      v.sheet = pl.map((id) => ({
        id,
        answers: s.active.map((_, i) => ({
          text: s.answers[id]?.[i] ?? "",
          pts: s.pts[id]?.[i] ?? 0,
          status: s.status[id]?.[i] ?? "empty",
        })),
      }));
    }
    if (s.phase === "done") {
      const liked = s.best.filter((b) => b.likes > 0).sort((a, b) => b.likes - a.likes || b.pts - a.pts);
      v.best = (liked.length ? liked : s.best.filter((b) => b.pts === 20)).slice(0, 6);
    }
    return v;
  },

  getResult(s, ctx) {
    if (s.phase !== "done") return null;
    const top = Math.max(...ctx.players.map((p) => s.scores[p.id] ?? 0));
    const winners = top > 0 ? ctx.players.filter((p) => (s.scores[p.id] ?? 0) === top).map((p) => p.id) : [];
    const names = ctx.players.filter((p) => winners.includes(p.id)).map((p) => p.name);
    return {
      winners,
      message:
        winners.length === 0
          ? "Niemand hat gepunktet – nochmal?"
          : winners.length === 1
            ? `${names[0]} gewinnt mit ${top} Punkten!`
            : `Gleichstand mit ${top} Punkten: ${names.join(" & ")}`,
    };
  },

  nextDeadline(s) {
    if (s.phase === "spin") return s.spinEnds;
    if (s.phase === "write") return s.endsAt;
    if (s.phase === "collect") return s.collectEnds;
    return null;
  },

  onTimeout(s, ctx) {
    if (s.phase === "spin") startWrite(s, ctx);
    else if (s.phase === "write") startCollect(s, ctx);
    else if (s.phase === "collect") startReview(s, ctx);
    return s;
  },

  carryOver(s): Carry {
    return { settings: s.settings, cats: s.cats };
  },
});
