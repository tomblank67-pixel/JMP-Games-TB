/**
 * „TomTelefono“ – Stille Post mit Malen und Schreiben.
 *
 * Jeder Spieler hat ein Album. Schritt 0: Jeder schreibt einen Satz in sein eigenes Album.
 * Danach wandern alle Alben gleichzeitig einen Platz weiter (Album a → Platz (a + Schritt) % n):
 * Wer einen Satz bekommt, malt ihn – wer ein Bild bekommt, sieht NUR dieses Bild und beschreibt es.
 * Im Daumenkino malt jeder das nächste Bild eines kleinen Trickfilms (Vorbild schimmert durch).
 *
 * Phasen (im Zustand):
 *   prep – Host wählt Modus und Zeiten, dann „Los“
 *   play – Runden; weiter, sobald alle fertig sind, die Zeit abläuft oder der Host überspringt
 *   show – Auflösung: Host bzw. Album-Besitzer deckt Eintrag für Eintrag auf, alle sehen dasselbe
 *   done – Galerie: alle Alben frei durchblättern (Raum ist „finished“)
 *
 * Geheim bleibt: alles in fremden Alben bis zur Show. Während des Spiels sieht ein Spieler nur
 * den letzten Eintrag des Albums, das er gerade bearbeitet (im Daumenkino zusätzlich das Thema).
 * Zeichnungen stecken nie in der View – nur ein Asset-Schlüssel mit Hash (→ getAsset).
 */
import { defineGame, type GameContext } from "../types";
import {
  DRAW_TIMES,
  GRACE_MS,
  MAX_TEXT,
  WRITE_TIMES,
  albumFor,
  cleanText,
  hashString,
  imageError,
  imageKey,
  imageLimit,
  kindAt,
  parseImageKey,
  stepCount,
  stepSeconds,
  workerSeat,
  type Kind,
  type Mode,
} from "./rules";
import { PROMPTS } from "./words";

export type Phase = "prep" | "play" | "show" | "done";

export interface Entry {
  by: string;
  kind: Kind;
  text: string;
  /** Daten-URL der Zeichnung oder null */
  img: string | null;
  hash: string | null;
  /** Nichts abgegeben (Zeit um / Spieler weg) */
  missing: boolean;
  /** Vom Spiel ergänzt (Zufalls-Satz, wiederholtes Daumenkino-Bild) */
  auto: boolean;
}

export interface Album {
  owner: string;
  /** Länge = steps; null = noch nicht abgegeben */
  entries: (Entry | null)[];
}

export interface State {
  phase: Phase;
  mode: Mode;
  /** Zeichenzeit in s (0 = unbegrenzt) */
  drawSec: number;
  writeSec: number;
  /** Spieler-IDs in Sitzreihenfolge – Album i gehört order[i] */
  order: string[];
  steps: number;
  step: number;
  albums: Album[];
  /** Wer im aktuellen Schritt fertig ist */
  ready: string[];
  /** Größte erlaubte Bildgröße (Zeichen) */
  maxChars: number;
  /** Angezeigtes Ende des Schritts (Serverzeit) oder 0 = unbegrenzt */
  endsAt: number;
  /** Notbremse auch ohne Zeitlimit (falls jemand nie fertig wird) */
  hardEnd: number;
  /** Chaos-Modus: vorgegebene Start-Idee pro Spieler */
  suggest: Record<string, string>;
  /** Show: aktuelles Album, Anzahl aufgedeckter Einträge */
  show: { album: number; shown: number };
}

export type Move =
  | { type: "settings"; mode?: Mode; drawSec?: number; writeSec?: number }
  | { type: "go" }
  | { type: "submit"; step: number; text?: string; img?: string | null }
  | { type: "unready"; step: number }
  | { type: "skip" }
  | { type: "next" }
  | { type: "back" }
  | { type: "finish" };

/** Ein Eintrag, wie ihn der Browser sieht – Bild nur als Asset-Schlüssel */
export interface PubEntry {
  by: string;
  kind: Kind;
  text: string;
  img: string | null;
  missing: boolean;
  auto: boolean;
}

export interface PubAlbum {
  owner: string;
  entries: PubEntry[];
}

export interface Task {
  step: number;
  kind: Kind;
  /** Vorheriger Eintrag des Albums (null in Schritt 0) */
  prev: PubEntry | null;
  /** Daumenkino: das Thema des Films */
  title: string | null;
  /** Meine Abgabe in diesem Schritt (z. B. nach Neuladen) */
  mine: PubEntry | null;
  /** Chaos-Modus: vorgegebene Start-Idee */
  suggest: string | null;
}

export interface View {
  phase: Phase;
  hostId: string | null;
  mode: Mode;
  drawSec: number;
  writeSec: number;
  order: string[];
  serverNow: number;
  endsAt: number;
  steps: number;
  step: number;
  ready: string[];
  maxChars: number;
  task: Task | null;
  /** Show: Alben bis einschließlich des aktuellen (aktuelles nur aufgedeckt); Galerie: alle */
  albums: PubAlbum[];
  show: {
    album: number;
    shown: number;
    /** Wer als Nächstes dran ist (für „… schreibt“-Blase) */
    nextBy: string | null;
    nextKind: Kind | null;
    /** Zum Vorladen des nächsten Bildes */
    nextImg: string | null;
  } | null;
}

interface Carry {
  mode: Mode;
  drawSec: number;
  writeSec: number;
}

/** Notbremse für „unbegrenzt“ */
const HARD_LIMIT_MS = 10 * 60_000;

const MODES: Mode[] = ["klassik", "chaos", "daumenkino"];

function isHost(playerId: string, ctx: GameContext): boolean {
  return ctx.hostId ? ctx.hostId === playerId : ctx.players[0]?.id === playerId;
}

function readCarry(raw: unknown): Carry {
  const c = (raw ?? {}) as Partial<Carry>;
  return {
    mode: MODES.includes(c.mode as Mode) ? (c.mode as Mode) : "klassik",
    drawSec: DRAW_TIMES.includes(c.drawSec as number) ? (c.drawSec as number) : 60,
    writeSec: WRITE_TIMES.includes(c.writeSec as number) ? (c.writeSec as number) : 45,
  };
}

const pick = <T>(list: T[], random: () => number): T => list[Math.floor(random() * list.length)];

/** Welches Album bearbeitet dieser Spieler gerade? (-1 = keins) */
function myAlbum(state: State, playerId: string): number {
  const seat = state.order.indexOf(playerId);
  return seat < 0 ? -1 : albumFor(seat, state.step, state.order.length);
}

function pub(e: Entry, album: number, step: number): PubEntry {
  return {
    by: e.by,
    kind: e.kind,
    text: e.text,
    img: e.img && e.hash ? imageKey(album, step, e.hash) : null,
    missing: e.missing,
    auto: e.auto,
  };
}

function pubAlbum(state: State, album: number, count: number): PubAlbum {
  const a = state.albums[album];
  const entries: PubEntry[] = [];
  for (let s = 0; s < Math.min(count, a.entries.length); s++) {
    const e = a.entries[s];
    if (e) entries.push(pub(e, album, s));
  }
  return { owner: a.owner, entries };
}

// ------------------------------------------------------------------ Ablauf

function startStep(state: State, ctx: GameContext): void {
  const kind = kindAt(state.mode, state.step);
  const sec = stepSeconds(state.mode, kind, state.drawSec, state.writeSec);
  const now = ctx.now();
  state.ready = [];
  state.endsAt = sec > 0 ? now + sec * 1000 : 0;
  state.hardEnd = now + HARD_LIMIT_MS;
}

/** Schritt beenden: Fehlendes ergänzen, Alben weiterreichen (bzw. Show starten). */
function finishStep(state: State, ctx: GameContext): void {
  const n = state.order.length;
  const kind = kindAt(state.mode, state.step);
  for (let a = 0; a < n; a++) {
    const album = state.albums[a];
    const by = state.order[workerSeat(a, state.step, n)];
    const cur = album.entries[state.step];
    if (cur && !cur.missing) continue;
    const prev = state.step > 0 ? album.entries[state.step - 1] : null;
    if (kind === "text") {
      if (state.step === 0) {
        // Ohne Start-Satz gäbe es nichts zu malen → Zufalls-Idee einsetzen
        const text = state.suggest[by] ?? pick(PROMPTS, ctx.random);
        album.entries[state.step] = { by, kind, text, img: null, hash: null, missing: false, auto: true };
      } else {
        album.entries[state.step] = { by, kind, text: "", img: null, hash: null, missing: true, auto: false };
      }
    } else if (state.mode === "daumenkino" && prev?.kind === "draw" && prev.img) {
      // Daumenkino: Bild bleibt einfach stehen, der Film läuft weiter
      album.entries[state.step] = { by, kind, text: "", img: prev.img, hash: prev.hash, missing: false, auto: true };
    } else {
      album.entries[state.step] = { by, kind, text: "", img: null, hash: null, missing: true, auto: false };
    }
  }
  state.step++;
  if (state.step >= state.steps) {
    state.phase = "show";
    state.ready = [];
    state.endsAt = 0;
    state.hardEnd = 0;
    state.show = { album: 0, shown: 1 };
  } else {
    startStep(state, ctx);
  }
}

function showNext(state: State): void {
  const { album, shown } = state.show;
  if (shown < state.steps) {
    // Daumenkino: nach dem Thema kommt gleich der ganze Film
    state.show.shown = state.mode === "daumenkino" ? state.steps : shown + 1;
  } else if (album < state.albums.length - 1) {
    state.show = { album: album + 1, shown: 1 };
  } else {
    state.phase = "done";
  }
}

function showBack(state: State): void {
  const { album, shown } = state.show;
  if (shown > 1) state.show.shown = state.mode === "daumenkino" ? 1 : shown - 1;
  else if (album > 0) state.show = { album: album - 1, shown: state.steps };
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "tomtelefono",
    name: "TomTelefono",
    description: "Stille Post mit Malen: Satz → Bild → Satz … und am Ende lacht der ganze Gruppenchat.",
    icon: "📞",
    thumbnail: "/tomtelefono/thumb.svg",
    minPlayers: 3,
    maxPlayers: 12,
    rules: [
      "Jeder schreibt einen absurden Satz in sein Album.",
      "Die Alben wandern weiter: Satz bekommen → malen. Bild bekommen → beschreiben, was du siehst.",
      "Du siehst immer nur den letzten Eintrag – Missverständnisse ausdrücklich erwünscht!",
      "Zum Schluss deckt ihr alle Alben gemeinsam auf, wie in einem verrückten Gruppenchat.",
    ],
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    return {
      phase: "prep",
      mode: carry.mode,
      drawSec: carry.drawSec,
      writeSec: carry.writeSec,
      order: ctx.players.map((p) => p.id),
      steps: 0,
      step: 0,
      albums: [],
      ready: [],
      maxChars: 0,
      endsAt: 0,
      hardEnd: 0,
      suggest: {},
      show: { album: 0, shown: 0 },
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    switch (m.type) {
      case "settings":
        if (state.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host stellt das ein";
        if (m.mode !== undefined && !MODES.includes(m.mode as Mode)) return "Unbekannter Modus";
        if (m.drawSec !== undefined && !DRAW_TIMES.includes(m.drawSec as number)) return "Ungültige Zeichenzeit";
        if (m.writeSec !== undefined && !WRITE_TIMES.includes(m.writeSec as number)) return "Ungültige Schreibzeit";
        return null;
      case "go":
        if (state.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost(playerId, ctx)) return "Nur der Host kann starten";
        return null;
      case "submit": {
        if (state.phase !== "play") return "Gerade wird nicht gespielt";
        if (m.step !== state.step) return "Diese Runde ist schon vorbei";
        if (myAlbum(state, playerId) < 0) return "Du spielst nicht mit";
        if (state.ready.includes(playerId)) return "Du bist schon fertig";
        if (kindAt(state.mode, state.step) === "text") {
          if (typeof m.text !== "string") return "Bitte einen Satz schreiben";
          if (m.text.length > MAX_TEXT * 2) return "Der Satz ist zu lang";
          return null;
        }
        if (m.img === null) return null; // leeres Bild ist erlaubt
        return imageError(m.img, state.maxChars);
      }
      case "unready":
        if (state.phase !== "play") return "Gerade wird nicht gespielt";
        if (m.step !== state.step) return "Diese Runde ist schon vorbei";
        if (!state.ready.includes(playerId)) return "Du bist noch nicht fertig";
        if (state.endsAt && ctx.now() >= state.endsAt) return "Die Zeit ist um";
        return null;
      case "skip":
        if (state.phase !== "play") return "Gerade wird nicht gespielt";
        if (!isHost(playerId, ctx)) return "Nur der Host kann die Runde beenden";
        return null;
      case "next":
        if (state.phase !== "show") return "Gerade läuft keine Show";
        if (!isHost(playerId, ctx) && state.albums[state.show.album]?.owner !== playerId) {
          return "Nur der Host oder der Album-Besitzer blättert weiter";
        }
        return null;
      case "back":
      case "finish":
        if (state.phase !== "show") return "Gerade läuft keine Show";
        if (!isHost(playerId, ctx)) return "Nur der Host kann das";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    switch (move.type) {
      case "settings":
        if (move.mode !== undefined) state.mode = move.mode;
        if (move.drawSec !== undefined) state.drawSec = move.drawSec;
        if (move.writeSec !== undefined) state.writeSec = move.writeSec;
        break;
      case "go": {
        const n = state.order.length;
        state.phase = "play";
        state.steps = stepCount(state.mode, n);
        state.step = 0;
        state.maxChars = imageLimit(state.mode, n);
        state.albums = state.order.map((owner) => ({ owner, entries: Array.from({ length: state.steps }, () => null) }));
        state.suggest = {};
        if (state.mode === "chaos") {
          const pool = PROMPTS.slice();
          for (const id of state.order) {
            const i = Math.floor(ctx.random() * pool.length);
            state.suggest[id] = pool.splice(i, 1)[0] ?? pick(PROMPTS, ctx.random);
          }
        }
        startStep(state, ctx);
        break;
      }
      case "submit": {
        const a = myAlbum(state, playerId);
        const kind = kindAt(state.mode, state.step);
        let entry: Entry;
        if (kind === "text") {
          const text = cleanText(move.text ?? "");
          entry = { by: playerId, kind, text, img: null, hash: null, missing: !text, auto: false };
        } else {
          const img = move.img ?? null;
          entry = { by: playerId, kind, text: "", img, hash: img ? hashString(img) : null, missing: !img, auto: false };
        }
        state.albums[a].entries[state.step] = entry;
        state.ready.push(playerId);
        if (state.order.every((id) => state.ready.includes(id))) finishStep(state, ctx);
        break;
      }
      case "unready":
        state.ready = state.ready.filter((id) => id !== playerId);
        break;
      case "skip":
        finishStep(state, ctx);
        break;
      case "next":
        showNext(state);
        break;
      case "back":
        showBack(state);
        break;
      case "finish":
        state.phase = "done";
        break;
    }
    return state;
  },

  getView(state, playerId, ctx) {
    let task: Task | null = null;
    if (state.phase === "play") {
      const a = myAlbum(state, playerId);
      if (a >= 0) {
        const album = state.albums[a];
        const prevE = state.step > 0 ? album.entries[state.step - 1] : null;
        const mineE = album.entries[state.step];
        const first = album.entries[0];
        task = {
          step: state.step,
          kind: kindAt(state.mode, state.step),
          prev: prevE ? pub(prevE, a, state.step - 1) : null,
          title: state.mode === "daumenkino" && state.step > 0 && first ? first.text : null,
          mine: mineE && mineE.by === playerId ? pub(mineE, a, state.step) : null,
          suggest: state.step === 0 ? (state.suggest[playerId] ?? null) : null,
        };
      }
    }

    let albums: PubAlbum[] = [];
    let show: View["show"] = null;
    if (state.phase === "show") {
      const { album, shown } = state.show;
      for (let a = 0; a < album; a++) albums.push(pubAlbum(state, a, state.steps));
      albums.push(pubAlbum(state, album, shown));
      const next = shown < state.steps ? state.albums[album].entries[shown] : null;
      show = {
        album,
        shown,
        nextBy: next?.by ?? null,
        nextKind: next?.kind ?? null,
        nextImg: next?.img && next.hash ? imageKey(album, shown, next.hash) : null,
      };
    } else if (state.phase === "done") {
      albums = state.albums.map((_, a) => pubAlbum(state, a, state.steps));
    }

    return {
      phase: state.phase,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      mode: state.mode,
      drawSec: state.drawSec,
      writeSec: state.writeSec,
      order: state.order,
      serverNow: ctx.now(),
      endsAt: state.endsAt,
      steps: state.steps,
      step: state.step,
      ready: state.ready,
      maxChars: state.maxChars,
      task,
      albums,
      show,
    };
  },

  getResult(state) {
    if (state.phase !== "done") return null;
    const drawings = state.albums.reduce((n, a) => n + a.entries.filter((e) => e?.img).length, 0);
    return {
      winners: [],
      title: "📞 Aufgelegt!",
      message: `${state.albums.length} Alben, ${drawings} Kunstwerke – unten könnt ihr alles nochmal durchblättern und speichern.`,
    };
  },

  nextDeadline(state) {
    if (state.phase !== "play") return null;
    return state.endsAt ? Math.min(state.endsAt + GRACE_MS, state.hardEnd || Infinity) : state.hardEnd || null;
  },

  onTimeout(state, ctx) {
    if (state.phase === "play") finishStep(state, ctx);
    return state;
  },

  carryOver(state): Carry {
    return { mode: state.mode, drawSec: state.drawSec, writeSec: state.writeSec };
  },

  getAsset(state, key) {
    const k = parseImageKey(key);
    if (!k) return null;
    const e = state.albums[k.album]?.entries[k.step];
    return e?.img && e.hash === k.hash ? e.img : null;
  },
});
