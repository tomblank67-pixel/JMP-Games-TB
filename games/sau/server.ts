/**
 * „Unter aller Sau“ – Partyspiel mit Lückensätzen und Memes (3–16 Spieler).
 *
 * Ablauf (Phase im Zustand):
 *   prep   – Host stellt Modus, Pakete, Meme-Anteil, Bedenkzeit ein; sein Browser lädt die
 *            Meme-Kiste und gibt sie als Liste von Verweisen ins Spiel (Move "pool")
 *   pick   – alle (im Richter-Modus: alle außer dem Richter) legen verdeckt ihre Karte(n)
 *   reveal – Host bzw. Richter deckt die Antworten anonym nacheinander auf (Vorlesen!)
 *   vote   – Abstimmung (nicht für sich selbst) bzw. der Richter wählt
 *   result – Punkte, wer was gelegt hat → „Nächste Runde“ (oder Endstand)
 *   done   – Spielende (Raum geht auf „finished“)
 *
 * Geheim bleiben: die Hände der anderen, wer was gelegt hat (bis zur Auflösung),
 * wer wofür gestimmt hat, die Stapel.
 */
import { defineGame, type GameContext } from "../types";
import { CAPTIONS, PACK_CARDS, REACTIONS } from "./cards";
import {
  CAPTION_EXTRA,
  DEFAULT_SETTINGS,
  EMPTY_POOL,
  HAND_SIZE,
  JOKER_EVERY,
  JOKER_MAX_LEN,
  MEME_ROUND_SHARE,
  NAME_TOKEN,
  REACTION_SHARE,
  VOTE_MS,
  memeAllowed,
  needed,
  readPool,
  readSettings,
  settingsPatchError,
  shuffle,
  textQuestion,
  withName,
  type Answer,
  type HandCard,
  type Played,
  type Pool,
  type Question,
  type Settings,
} from "./rules";
import { cleanCardText } from "../../shared/kiste";

export type Phase = "prep" | "pick" | "reveal" | "vote" | "result" | "done";

export interface Win {
  round: number;
  q: Question;
  cards: Played[];
  by: string;
}

export interface State {
  phase: Phase;
  settings: Settings;
  pool: Pool;
  round: number;
  judge: string | null;
  question: Question | null;
  hands: Record<string, HandCard[]>;
  nextId: number;
  /** Stapel: Texte (Insider-Karten noch mit {name}), JOKER = Joker-Karte */
  qDeck: string[];
  aDeck: string[];
  mDeck: string[];
  /** Bildunterschriften (Meme-Runden) und Reaktionsfragen */
  capDeck: string[];
  rDeck: string[];
  /** gelegte Karten dieser Runde: Spieler → Karten */
  subs: Record<string, Played[]>;
  /** Reihenfolge beim Aufdecken (Spieler-IDs, gemischt) */
  order: string[];
  shown: number;
  /** Stimmen: Wähler → Index in `order` */
  votes: Record<string, number>;
  pickEnds: number | null;
  voteEnds: number | null;
  winners: string[];
  final: boolean;
  scores: Record<string, number>;
  swapUsed: string[];
  history: Win[];
}

export type Move =
  | { type: "settings"; patch: Partial<Settings> }
  | { type: "pool"; pool: Pool }
  | { type: "start" }
  | { type: "play"; ids: number[]; texts?: (string | null)[]; free?: string }
  | { type: "swap" }
  | { type: "next" }
  | { type: "vote"; index: number }
  | { type: "force" };

/** Eine aufgedeckte Antwort (anonym bis zur Auflösung) */
export interface ShownSub {
  cards: Played[];
  mine: boolean;
}

export interface View {
  phase: Phase;
  hostId: string | null;
  serverNow: number;
  settings: Settings;
  /** Was im Pool liegt (Anzahlen) – Inhalte braucht niemand außer dem Server */
  poolInfo: { uploads: number; imgflip: number; qs: number; as: number };
  round: number;
  judge: string | null;
  question: Question | null;
  hand: HandCard[];
  /** Wer in dieser Runde legen muss / schon gelegt hat */
  pickers: string[];
  submitted: string[];
  /** deine gelegten Karten dieser Runde */
  mine: Played[] | null;
  canSwap: boolean;
  pickEnds: number | null;
  voteEnds: number | null;
  /** aufgedeckte Antworten (reveal/vote), Gesamtzahl */
  shown: ShownSub[];
  total: number;
  voted: string[];
  myVote: number | null;
  /** Auflösung (result/done) */
  reveal: { by: string; cards: Played[]; votes: number; win: boolean }[] | null;
  winners: string[];
  final: boolean;
  scores: Record<string, number>;
  history: Win[];
}

const JOKER = "\u0001";

// ------------------------------------------------------------------ Helfer

const isHost = (id: string, ctx: GameContext) => (ctx.hostId ? ctx.hostId === id : ctx.players[0]?.id === id);
const nameOf = (id: string, ctx: GameContext) => ctx.players.find((p) => p.id === id)?.name ?? "?";
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

function pickers(s: State, ctx: GameContext): string[] {
  return ctx.players.map((p) => p.id).filter((id) => id !== s.judge);
}

/** Alle Texte und Memes aus den gewählten Quellen */
function sources(s: State) {
  const qs: string[] = [];
  const as: string[] = [];
  for (const id of s.settings.packs) {
    qs.push(...PACK_CARDS[id].q);
    as.push(...PACK_CARDS[id].a);
  }
  if (s.settings.useCustom) {
    qs.push(...s.pool.qs);
    as.push(...s.pool.as);
  }
  const memes = [...(s.settings.useUploads ? s.pool.uploads : []), ...(s.settings.useImgflip ? s.pool.imgflip : [])];
  return { qs, as, memes };
}

function randomOtherName(ctx: GameContext, not: string | null): string {
  const others = ctx.players.filter((p) => p.id !== not);
  const list = others.length ? others : ctx.players;
  return list[Math.floor(ctx.random() * list.length)]?.name ?? "Jemand";
}

function drawText(s: State, ctx: GameContext, holder: string): Answer {
  if (s.aDeck.length === 0) {
    const { as } = sources(s);
    const deck = [...as];
    if (s.settings.jokers) for (let i = 0; i < Math.max(1, Math.floor(as.length / JOKER_EVERY)); i++) deck.push(JOKER);
    s.aDeck = shuffle(deck, ctx.random);
  }
  const raw = s.aDeck.pop() ?? JOKER;
  if (raw === JOKER) return { joker: true };
  return { text: raw.includes(NAME_TOKEN) ? withName(raw, randomOtherName(ctx, holder)) : raw };
}

function drawMeme(s: State, ctx: GameContext): string | null {
  if (s.mDeck.length === 0) {
    const { memes } = sources(s);
    if (memes.length === 0) return null;
    s.mDeck = shuffle(memes, ctx.random);
  }
  return s.mDeck.pop() ?? null;
}

function drawQuestion(s: State, ctx: GameContext): Question {
  const { memes } = sources(s);
  if (memes.length > 0 && ctx.random() < MEME_ROUND_SHARE[s.settings.memeRounds]) {
    const meme = drawMeme(s, ctx);
    if (meme) return { meme };
  }
  if (memes.length > 0 && s.settings.memeHand > 0 && ctx.random() < REACTION_SHARE) {
    if (!s.rDeck?.length) {
      const insider = s.settings.packs.includes("insider");
      s.rDeck = shuffle(REACTIONS.filter((r) => insider || !r.includes(NAME_TOKEN)), ctx.random);
    }
    const raw = s.rDeck.pop();
    if (raw) return textQuestion(raw.includes(NAME_TOKEN) ? withName(raw, randomOtherName(ctx, null)) : raw);
  }
  if (s.qDeck.length === 0) s.qDeck = shuffle(sources(s).qs, ctx.random);
  const raw = s.qDeck.pop() ?? "___";
  return textQuestion(raw.includes(NAME_TOKEN) ? withName(raw, randomOtherName(ctx, null)) : raw);
}

const isCap = (c: HandCard) => "cap" in c && !!c.cap;

function refillHand(s: State, ctx: GameContext, id: string): void {
  const hand = (s.hands[id] ??= []);
  const normal = () => hand.filter((c) => !isCap(c)).length;
  const memeTarget = sources(s).memes.length ? s.settings.memeHand : 0;
  let memes = hand.filter((c) => "meme" in c).length;
  while (memes < memeTarget && normal() < HAND_SIZE) {
    const meme = drawMeme(s, ctx);
    if (!meme) break;
    hand.push({ id: s.nextId++, meme });
    memes++;
  }
  while (normal() < HAND_SIZE) hand.push({ id: s.nextId++, ...drawText(s, ctx, id) });
}

/** Meme-Runde: ein paar Bildunterschriften dazu (vorne auf der Hand) */
function dealCaptions(s: State, ctx: GameContext, id: string): void {
  if (!s.question || !("meme" in s.question)) return;
  const caps: HandCard[] = [];
  for (let i = 0; i < CAPTION_EXTRA; i++) {
    if (!s.capDeck?.length) s.capDeck = shuffle(CAPTIONS, ctx.random);
    caps.push({ id: s.nextId++, text: s.capDeck.pop()!, cap: true });
  }
  s.hands[id] = [...caps, ...(s.hands[id] ?? [])];
}

function startRound(s: State, ctx: GameContext): void {
  s.round++;
  s.judge = s.settings.mode === "judge" ? ctx.players[(s.round - 1) % ctx.players.length].id : null;
  s.question = drawQuestion(s, ctx);
  s.subs = {};
  s.order = [];
  s.shown = 0;
  s.votes = {};
  s.winners = [];
  s.voteEnds = null;
  s.pickEnds = s.settings.pickTime > 0 ? ctx.now() + s.settings.pickTime * 1000 : null;
  for (const p of ctx.players) {
    // Bildunterschriften gelten nur für ihre Meme-Runde
    s.hands[p.id] = (s.hands[p.id] ?? []).filter((c) => !isCap(c));
    refillHand(s, ctx, p.id);
    if (p.id !== s.judge) dealCaptions(s, ctx, p.id);
  }
  s.phase = "pick";
}

function endPick(s: State, ctx: GameContext): void {
  s.pickEnds = null;
  s.order = shuffle(Object.keys(s.subs), ctx.random);
  s.shown = 0;
  if (s.order.length === 0) resolve(s, ctx, []);
  else s.phase = "reveal";
}

function startVote(s: State, ctx: GameContext): void {
  if (s.order.length === 1) return resolve(s, ctx, [s.order[0]]);
  s.phase = "vote";
  s.votes = {};
  s.voteEnds = s.settings.pickTime > 0 ? ctx.now() + VOTE_MS : null;
}

/** Abstimmung auszählen: meiste Stimmen gewinnen (Gleichstand → alle), 0 Stimmen → niemand */
function tally(s: State): string[] {
  const counts = s.order.map((_, i) => Object.values(s.votes).filter((v) => v === i).length);
  const max = Math.max(0, ...counts);
  return max === 0 ? [] : s.order.filter((_, i) => counts[i] === max);
}

function resolve(s: State, ctx: GameContext, winners: string[]): void {
  s.phase = "result";
  s.voteEnds = null;
  s.pickEnds = null;
  s.winners = winners;
  for (const id of winners) {
    s.scores[id] = (s.scores[id] ?? 0) + 1;
    if (s.question && s.subs[id]) s.history.push({ round: s.round, q: s.question, cards: s.subs[id], by: id });
  }
  s.final = Math.max(0, ...Object.values(s.scores)) >= s.settings.target;
}

function allVoted(s: State, ctx: GameContext): boolean {
  return ctx.players.every((p) => p.id in s.votes);
}

function readCarry(raw: unknown): { settings: Settings; pool: Pool } {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pool = readPool(c.pool);
  return { settings: readSettings(c.settings), pool: typeof pool === "string" ? { ...EMPTY_POOL } : pool };
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "sau",
    name: "Unter aller Sau",
    description: "Lückensätze, Memes und bodenlose Antworten. Die schlimmste Karte gewinnt. Ab 18.",
    icon: "🐷",
    thumbnail: "/sau/thumb.svg",
    minPlayers: 3,
    maxPlayers: 16,
    rules: [
      "Jeder hat 10 Karten. Eine Frage oder ein Meme kommt auf den Tisch.",
      "Leg verdeckt deine lustigste (oder schlimmste) Antwort. Bei Memes wird sie zur Bildunterschrift.",
      "Die Antworten werden anonym aufgedeckt und vorgelesen.",
      "Abstimmung: Alle wählen die beste Antwort, nur nicht die eigene. Oder: ein Richter entscheidet.",
      "Wer zuerst das Punkte-Ziel erreicht, gewinnt. Eigene Memes und Karten kommen aus der Meme-Kiste.",
    ],
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry);
    return {
      phase: "prep",
      settings: carry.settings ?? { ...DEFAULT_SETTINGS },
      pool: carry.pool,
      round: 0,
      judge: null,
      question: null,
      hands: {},
      nextId: 1,
      qDeck: [],
      aDeck: [],
      mDeck: [],
      capDeck: [],
      rDeck: [],
      subs: {},
      order: [],
      shown: 0,
      votes: {},
      pickEnds: null,
      voteEnds: null,
      winners: [],
      final: false,
      scores: Object.fromEntries(ctx.players.map((p) => [p.id, 0])),
      swapUsed: [],
      history: [],
    };
  },

  validateMove(s, pid, move, ctx) {
    if (!move || typeof move !== "object") return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const host = isHost(pid, ctx);
    switch (m.type) {
      case "settings":
        if (s.phase !== "prep") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host stellt ein";
        return settingsPatchError(m.patch);
      case "pool": {
        if (s.phase !== "prep") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host lädt die Kiste";
        const pool = readPool(m.pool);
        return typeof pool === "string" ? pool : null;
      }
      case "start": {
        if (s.phase !== "prep") return "Das Spiel läuft schon";
        if (!host) return "Nur der Host kann starten";
        const { qs, as, memes } = sources(s);
        if (qs.length === 0 && !(memes.length && s.settings.memeRounds > 0)) return "Wähl mindestens ein Paket mit Fragen";
        if (as.length < ctx.players.length * HAND_SIZE + 10) return "Zu wenig Antwortkarten – wähl mehr Pakete";
        return null;
      }
      case "play": {
        if (s.phase !== "pick" || !s.question) return "Gerade wird nicht gelegt";
        if (s.judge === pid) return "Du bist diese Runde der Richter";
        if (s.subs[pid]) return "Du hast schon gelegt";
        const ids = m.ids;
        if (m.free !== undefined) {
          if (!("meme" in s.question) || !s.settings.memeFree) return "Eigenen Text gibt's nur in Meme-Runden";
          if (!Array.isArray(ids) || ids.length !== 0) return "Entweder Karte oder eigener Text";
          return cleanCardText(m.free, JOKER_MAX_LEN).length > 0 ? null : "Schreib eine Bildunterschrift";
        }
        const n = needed(s.question);
        if (!Array.isArray(ids) || ids.length !== n || !ids.every(isInt) || new Set(ids).size !== n) {
          return n === 1 ? "Wähl genau eine Karte" : `Wähl genau ${n} Karten`;
        }
        const texts = m.texts;
        if (texts !== undefined && (!Array.isArray(texts) || texts.length > n)) return "Ungültiger Zug";
        const hand = s.hands[pid] ?? [];
        for (let i = 0; i < n; i++) {
          const card = hand.find((c) => c.id === ids[i]);
          if (!card) return "Diese Karte hast du nicht";
          if ("meme" in card && !memeAllowed(s.question)) {
            return "meme" in s.question ? "Auf ein Meme gehört Text" : "Memes passen nur auf Fragen mit einer Lücke";
          }
          if ("joker" in card) {
            const t = cleanCardText((texts as unknown[] | undefined)?.[i], JOKER_MAX_LEN);
            if (t.length < 1) return "Schreib etwas auf deinen Joker";
          }
        }
        return null;
      }
      case "swap": {
        if (s.phase !== "pick") return "Tauschen geht nur beim Legen";
        if (s.subs[pid]) return "Du hast schon gelegt";
        if (s.swapUsed.includes(pid)) return "Du hast schon getauscht";
        if ((s.scores[pid] ?? 0) < 1) return "Tauschen kostet einen Punkt";
        return null;
      }
      case "next":
        if (s.phase !== "reveal" && s.phase !== "result") return "Gerade nicht möglich";
        if (!host && pid !== s.judge) return s.judge ? "Das macht der Richter" : "Das macht der Host";
        return null;
      case "vote": {
        if (s.phase !== "vote") return "Gerade wird nicht abgestimmt";
        if (!isInt(m.index) || m.index < 0 || m.index >= s.order.length) return "Ungültige Wahl";
        if (s.settings.mode === "judge") return pid === s.judge ? null : "Nur der Richter wählt";
        if (pid in s.votes) return "Du hast schon abgestimmt";
        if (s.order[m.index] === pid) return "Nicht für dich selbst stimmen 😏";
        return null;
      }
      case "force":
        if (!host) return "Nur der Host";
        if (s.phase !== "pick" && s.phase !== "vote") return "Gerade nicht möglich";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(s, pid, move, ctx) {
    switch (move.type) {
      case "settings":
        s.settings = readSettings({ ...s.settings, ...move.patch });
        s.qDeck = [];
        s.aDeck = [];
        s.mDeck = [];
        break;
      case "pool": {
        const pool = readPool(move.pool);
        if (typeof pool !== "string") s.pool = pool;
        s.qDeck = [];
        s.aDeck = [];
        s.mDeck = [];
        break;
      }
      case "start":
        startRound(s, ctx);
        break;
      case "play": {
        const hand = s.hands[pid];
        if (move.free !== undefined) {
          s.subs[pid] = [{ text: cleanCardText(move.free, JOKER_MAX_LEN), joker: true }];
          if (pickers(s, ctx).every((id) => s.subs[id])) endPick(s, ctx);
          break;
        }
        const played: Played[] = move.ids.map((id, i) => {
          const card = hand.find((c) => c.id === id)!;
          if ("meme" in card) return { meme: card.meme };
          if ("joker" in card) return { text: cleanCardText(move.texts?.[i], JOKER_MAX_LEN), joker: true };
          return { text: card.text };
        });
        s.hands[pid] = hand.filter((c) => !move.ids.includes(c.id));
        s.subs[pid] = played;
        if (pickers(s, ctx).every((id) => s.subs[id])) endPick(s, ctx);
        break;
      }
      case "swap":
        s.swapUsed.push(pid);
        s.scores[pid] = (s.scores[pid] ?? 0) - 1;
        s.hands[pid] = [];
        refillHand(s, ctx, pid);
        dealCaptions(s, ctx, pid);
        break;
      case "next":
        if (s.phase === "reveal") {
          s.shown = Math.min(s.order.length, s.shown + 1);
          if (s.shown >= s.order.length) startVote(s, ctx);
        } else if (s.phase === "result") {
          if (s.final) s.phase = "done";
          else startRound(s, ctx);
        }
        break;
      case "vote":
        if (s.settings.mode === "judge") {
          resolve(s, ctx, [s.order[move.index]]);
        } else {
          s.votes[pid] = move.index;
          if (allVoted(s, ctx)) resolve(s, ctx, tally(s));
        }
        break;
      case "force":
        if (s.phase === "pick") endPick(s, ctx);
        else if (s.settings.mode === "judge") resolve(s, ctx, [s.order[Math.floor(ctx.random() * s.order.length)]]);
        else resolve(s, ctx, tally(s));
        break;
    }
    return s;
  },

  getView(s, pid, ctx) {
    const reveal =
      s.phase === "result" || s.phase === "done"
        ? s.order.map((by, i) => ({
            by,
            cards: s.subs[by] ?? [],
            votes: Object.values(s.votes).filter((v) => v === i).length,
            win: s.winners.includes(by),
          }))
        : null;
    const shownCount = s.phase === "reveal" ? s.shown : s.phase === "vote" ? s.order.length : 0;
    return {
      phase: s.phase,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      serverNow: ctx.now(),
      settings: s.settings,
      poolInfo: { uploads: s.pool.uploads.length, imgflip: s.pool.imgflip.length, qs: s.pool.qs.length, as: s.pool.as.length },
      round: s.round,
      judge: s.judge,
      question: s.question,
      hand: s.hands[pid] ?? [],
      pickers: s.phase === "prep" ? [] : pickers(s, ctx),
      submitted: Object.keys(s.subs),
      mine: s.subs[pid] ?? null,
      canSwap: s.phase === "pick" && !s.subs[pid] && !s.swapUsed.includes(pid) && (s.scores[pid] ?? 0) >= 1,
      pickEnds: s.pickEnds,
      voteEnds: s.voteEnds,
      shown: s.order.slice(0, shownCount).map((by) => ({ cards: s.subs[by], mine: by === pid })),
      total: s.order.length,
      voted: s.settings.mode === "vote" ? Object.keys(s.votes) : [],
      myVote: s.votes[pid] ?? null,
      reveal,
      winners: s.winners,
      final: s.final,
      scores: s.scores,
      history: s.phase === "done" || s.phase === "result" ? s.history : [],
    };
  },

  getResult(s, ctx) {
    if (s.phase !== "done") return null;
    const max = Math.max(0, ...Object.values(s.scores));
    const winners = ctx.players.map((p) => p.id).filter((id) => (s.scores[id] ?? 0) === max && max > 0);
    const names = winners.map((id) => nameOf(id, ctx)).join(" & ");
    return {
      winners,
      message: winners.length ? `${names} ${winners.length > 1 ? "sind" : "ist"} die größte Sau (${max} Punkte) 🐷` : "Keiner war versaut genug.",
    };
  },

  nextDeadline(s) {
    if (s.phase === "pick") return s.pickEnds;
    if (s.phase === "vote") return s.voteEnds;
    return null;
  },

  onTimeout(s, ctx) {
    if (s.phase === "pick" && s.pickEnds !== null && ctx.now() >= s.pickEnds) endPick(s, ctx);
    else if (s.phase === "vote" && s.voteEnds !== null && ctx.now() >= s.voteEnds) {
      if (s.settings.mode === "judge") resolve(s, ctx, [s.order[Math.floor(ctx.random() * s.order.length)]]);
      else resolve(s, ctx, tally(s));
    }
    return s;
  },

  carryOver(s) {
    return { settings: s.settings, pool: s.pool };
  },
});
