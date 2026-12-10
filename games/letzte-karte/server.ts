/**
 * „Letzte Karte“ – Ablegespiel für 2–10 Spieler.
 *
 * Spielprinzip: Jeder startet mit 7 Karten. Reihum legt man eine Karte auf den
 * Ablagestapel, die in Farbe ODER Zahl/Symbol passt – oder zieht eine Karte.
 * Wer als Erstes keine Karten mehr hat, gewinnt. Wer nur noch eine Karte hat,
 * muss vorher „Letzte Karte!“ ansagen – sonst kann er erwischt werden (+2).
 *
 * Phasen (im Zustand):
 *   prep – Host wählt Zusatzkarten + Regeln, alle lesen die Spielregeln, Host startet
 *   play – die Partie läuft
 *   done – jemand hat gewonnen (Raum geht auf „finished“)
 *
 * Geheim bleiben: Nachziehstapel und die Hände der anderen (nur Anzahl sichtbar).
 * Regel-Helfer, die auch der Client braucht, stehen in ./rules.ts.
 */
import { defineGame, type GameContext } from "../types";
import {
  CAUGHT_PENALTY,
  COLORS,
  DEFAULT_OPTIONS,
  EXTRAS,
  HAND_SIZE,
  TIMERS,
  buildDeck,
  canPlay,
  isNumber,
  penaltyOf,
  sortHand,
  type Card,
  type Color,
  type Extra,
  type Options,
  type Timer,
} from "./rules";

export type LogType =
  | "start"
  | "play"
  | "draw"
  | "penalty"
  | "pass"
  | "last"
  | "caught"
  | "timeout"
  | "win";

export interface LogEntry {
  /** laufende Nummer (für Animationen im Client) */
  n: number;
  t: LogType;
  /** wer */
  p: string;
  card?: Card;
  /** gewählte Farbe bei Farbwahl */
  color?: Color;
  /** gezogene / zusätzlich abgeworfene Karten */
  count?: number;
  /** Ziel (Handtausch, Erwischt) */
  target?: string;
}

export interface State {
  phase: "prep" | "play" | "done";
  options: Options;
  /** Spieler-IDs in Sitzreihenfolge */
  order: string[];
  hands: Record<string, Card[]>;
  /** hat (mit 2 Karten) „Letzte Karte!“ angesagt */
  called: Record<string, boolean>;
  /** hat 1 Karte ohne Ansage → kann erwischt werden, bis der nächste Zug passiert */
  exposed: Record<string, boolean>;
  draw: Card[];
  /** Ablagestapel, oberste Karte = letztes Element */
  discard: Card[];
  color: Color;
  dir: 1 | -1;
  /** Index in `order` */
  turn: number;
  /** offene Strafkarten (nur beim Stapeln) */
  pending: number;
  /** ID der gerade gezogenen Karte – darf noch gelegt werden, sonst „Weiter“ */
  drawn: number | null;
  /** Ende der Bedenkzeit (Serverzeit) oder null */
  deadline: number | null;
  winner: string | null;
  log: LogEntry[];
  seq: number;
}

export type Move =
  | { type: "stack"; value: boolean }
  | { type: "timer"; value: Timer }
  | { type: "extra"; extra: Extra; value: boolean }
  | { type: "go" }
  | { type: "play"; card: number; color?: Color; target?: string }
  | { type: "draw" }
  | { type: "pass" }
  | { type: "last" }
  | { type: "catch"; target: string };

export interface SeatView {
  id: string;
  count: number;
  /** hat „Letzte Karte!“ angesagt (bzw. ist mit 1 Karte abgesichert) */
  called: boolean;
  /** hat 1 Karte und NICHT angesagt → „Erwischt!“ möglich */
  exposed: boolean;
}

export interface View {
  phase: State["phase"];
  options: Options;
  hostId: string | null;
  seats: SeatView[];
  /** deine Hand, sortiert */
  hand: Card[];
  top: Card | null;
  color: Color;
  dir: 1 | -1;
  /** wer dran ist */
  turn: string | null;
  pending: number;
  drawCount: number;
  /** gerade gezogene Karte (nur für dich, wenn du dran bist) */
  drawn: number | null;
  /** IDs deiner Karten, die du jetzt legen darfst */
  playable: number[];
  deadline: number | null;
  serverNow: number;
  log: LogEntry[];
  winner: string | null;
}

const LOG_SIZE = 8;
/** Kleine Kulanz, damit ein Zug kurz vor Ablauf nicht am Netz scheitert */
const TIMEOUT_GRACE_MS = 800;

// ------------------------------------------------------------------ Helfer

function isHost(playerId: string, ctx: GameContext): boolean {
  return ctx.hostId ? ctx.hostId === playerId : ctx.players[0]?.id === playerId;
}

function shuffle<T>(arr: T[], ctx: GameContext): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function readOptions(raw: unknown): Options {
  const o = (raw ?? {}) as Partial<Options>;
  return {
    stack: typeof o.stack === "boolean" ? o.stack : DEFAULT_OPTIONS.stack,
    timer: TIMERS.includes(o.timer as Timer) ? (o.timer as Timer) : DEFAULT_OPTIONS.timer,
    extras: Array.isArray(o.extras) ? EXTRAS.filter((e) => o.extras!.includes(e)) : [...DEFAULT_OPTIONS.extras],
  };
}

function log(s: State, e: Omit<LogEntry, "n">): void {
  s.log.push({ n: ++s.seq, ...e });
  if (s.log.length > LOG_SIZE) s.log.splice(0, s.log.length - LOG_SIZE);
}

const top = (s: State): Card => s.discard[s.discard.length - 1];
const current = (s: State): string => s.order[s.turn];
const step = (s: State, n = 1): number => {
  const len = s.order.length;
  return (((s.turn + s.dir * n) % len) + len) % len;
};

/** Nachziehstapel leer → Ablagestapel (ohne oberste Karte) mischen */
function refill(s: State, ctx: GameContext): void {
  if (s.discard.length <= 1) return;
  const keep = s.discard.pop()!;
  s.draw = shuffle(s.discard, ctx);
  s.discard = [keep];
}

/** Karten ziehen; liefert die gezogenen Karten (evtl. weniger, wenn alles leer ist) */
function drawCards(s: State, pid: string, n: number, ctx: GameContext): Card[] {
  const got: Card[] = [];
  for (let i = 0; i < n; i++) {
    if (s.draw.length === 0) refill(s, ctx);
    const c = s.draw.pop();
    if (!c) break;
    s.hands[pid].push(c);
    got.push(c);
  }
  s.called[pid] = false;
  s.exposed[pid] = false;
  return got;
}

/** Zug an Spieler `index` übergeben (Bedenkzeit neu starten) */
function giveTurn(s: State, index: number, ctx: GameContext): void {
  s.turn = index;
  s.drawn = null;
  s.deadline = s.options.timer > 0 ? ctx.now() + s.options.timer * 1000 : null;
}

function finish(s: State, pid: string): void {
  s.phase = "done";
  s.winner = pid;
  s.deadline = null;
  s.pending = 0;
  s.drawn = null;
  log(s, { t: "win", p: pid });
}

/** Wer dran ist, nimmt die offenen Strafkarten und setzt aus */
function takePenalty(s: State, ctx: GameContext): void {
  const pid = current(s);
  const got = drawCards(s, pid, s.pending, ctx);
  log(s, { t: "penalty", p: pid, count: got.length });
  s.pending = 0;
  giveTurn(s, step(s), ctx);
}

/** „Erwischt“-Fenster schließt, sobald der nächste Zug passiert */
function closeCatchWindow(s: State): void {
  for (const id of s.order) s.exposed[id] = false;
}

function startMatch(s: State, ctx: GameContext): void {
  const deck = shuffle(buildDeck(s.options.extras), ctx);
  for (const id of s.order) {
    s.hands[id] = deck.splice(0, HAND_SIZE);
    s.called[id] = false;
    s.exposed[id] = false;
  }
  // Startkarte: die erste Zahlenkarte vom Stapel
  const i = deck.findIndex((c) => isNumber(c.k));
  const first = deck.splice(i, 1)[0];
  s.discard = [first];
  s.color = first.c as Color;
  s.draw = deck;
  s.dir = 1;
  s.pending = 0;
  s.phase = "play";
  giveTurn(s, Math.floor(ctx.random() * s.order.length), ctx);
  log(s, { t: "start", p: current(s), card: first });
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "letzte-karte",
    name: "Letzte Karte",
    description: "Farbe oder Zahl bedienen, Aktionskarten ausspielen – wer zuerst alles los ist, gewinnt. Optional mit Zusatzkarten.",
    icon: "🃏",
    thumbnail: "/letzte-karte/thumb.svg",
    minPlayers: 2,
    maxPlayers: 10,
  },

  setup(ctx) {
    return {
      phase: "prep",
      options: readOptions(ctx.carry),
      order: ctx.players.map((p) => p.id),
      hands: {},
      called: {},
      exposed: {},
      draw: [],
      discard: [],
      color: COLORS[0],
      dir: 1,
      turn: 0,
      pending: 0,
      drawn: null,
      deadline: null,
      winner: null,
      log: [],
      seq: 0,
    };
  },

  validateMove(s, pid, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    if (!s.order.includes(pid)) return "Du spielst nicht mit";

    switch (m.type) {
      case "stack":
      case "timer":
      case "extra":
      case "go": {
        if (s.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost(pid, ctx)) return "Nur der Host stellt das ein";
        if (m.type === "stack" && typeof m.value !== "boolean") return "Ungültige Einstellung";
        if (m.type === "timer" && !TIMERS.includes(m.value as Timer)) return "Ungültige Bedenkzeit";
        if (m.type === "extra" && (!EXTRAS.includes(m.extra as Extra) || typeof m.value !== "boolean")) {
          return "Unbekannte Zusatzkarte";
        }
        return null;
      }
      case "last": {
        if (s.phase !== "play") return "Das Spiel läuft nicht";
        const n = s.hands[pid].length;
        if (n === 2 && !s.called[pid]) return null;
        if (n === 1 && s.exposed[pid]) return null;
        return n <= 2 ? "Hast du schon angesagt" : "Erst wenn du nur noch 2 Karten hast";
      }
      case "catch": {
        if (s.phase !== "play") return "Das Spiel läuft nicht";
        if (typeof m.target !== "string" || !s.order.includes(m.target)) return "Unbekannter Spieler";
        if (m.target === pid) return "Dich selbst kannst du nicht erwischen";
        if (!s.exposed[m.target]) return "Zu spät – oder hat angesagt";
        return null;
      }
      case "play":
      case "draw":
      case "pass": {
        if (s.phase !== "play") return "Das Spiel läuft nicht";
        if (current(s) !== pid) return "Du bist nicht dran";
        if (m.type === "pass") return s.drawn === null ? "Erst ziehen oder eine Karte legen" : null;
        if (m.type === "draw") return s.drawn !== null ? "Du hast schon gezogen" : null;

        if (typeof m.card !== "number" || !Number.isInteger(m.card)) return "Ungültige Karte";
        const card = s.hands[pid].find((c) => c.id === m.card);
        if (!card) return "Die Karte hast du nicht";
        if (s.drawn !== null && card.id !== s.drawn) return "Du darfst nur die gezogene Karte legen";
        if (!canPlay(card, top(s), s.color, s.pending)) {
          return s.pending > 0 ? `Leg +2/+4 drauf oder nimm ${s.pending} Karten` : "Passt nicht";
        }
        if (card.c === "wild" && !COLORS.includes(m.color as Color)) return "Wähle eine Farbe";
        if (card.k === "swap" && s.hands[pid].length > 1) {
          const others = s.order.filter((id) => id !== pid);
          if (others.length > 1 && (typeof m.target !== "string" || !others.includes(m.target))) {
            return "Wähle, mit wem du tauschst";
          }
        }
        return null;
      }
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(s, pid, move, ctx) {
    switch (move.type) {
      case "stack":
        s.options.stack = move.value;
        return s;
      case "timer":
        s.options.timer = move.value;
        return s;
      case "extra": {
        const set = new Set(s.options.extras);
        if (move.value) set.add(move.extra);
        else set.delete(move.extra);
        s.options.extras = EXTRAS.filter((e) => set.has(e));
        return s;
      }
      case "go":
        startMatch(s, ctx);
        return s;

      case "last":
        if (s.hands[pid].length === 1) s.exposed[pid] = false;
        else s.called[pid] = true;
        log(s, { t: "last", p: pid });
        return s;

      case "catch": {
        const got = drawCards(s, move.target, CAUGHT_PENALTY, ctx);
        log(s, { t: "caught", p: pid, target: move.target, count: got.length });
        return s;
      }

      case "pass":
        closeCatchWindow(s);
        log(s, { t: "pass", p: pid });
        giveTurn(s, step(s), ctx);
        return s;

      case "draw": {
        closeCatchWindow(s);
        if (s.pending > 0) {
          takePenalty(s, ctx);
          return s;
        }
        const [card] = drawCards(s, pid, 1, ctx);
        log(s, { t: "draw", p: pid, count: card ? 1 : 0 });
        if (card && canPlay(card, top(s), s.color, 0)) s.drawn = card.id;
        else giveTurn(s, step(s), ctx);
        return s;
      }

      case "play": {
        closeCatchWindow(s);
        const hand = s.hands[pid];
        const card = hand.splice(hand.findIndex((c) => c.id === move.card), 1)[0];
        const calledBefore = s.called[pid];
        s.called[pid] = false;
        s.discard.push(card);
        s.color = card.c === "wild" ? move.color! : card.c;
        s.drawn = null;
        const entry: Omit<LogEntry, "n"> = { t: "play", p: pid, card };
        if (card.c === "wild") entry.color = s.color;

        if (hand.length === 0) {
          log(s, entry);
          finish(s, pid);
          return s;
        }

        const n = s.order.length;
        let next = step(s);
        let shuffled = false; // Handtausch/Wirbelsturm: keine Strafe fürs Nicht-Ansagen

        switch (card.k) {
          case "skip":
            next = step(s, 2);
            break;
          case "rev":
            s.dir = s.dir === 1 ? -1 : 1;
            next = n === 2 ? s.turn : step(s);
            break;
          case "plus2":
          case "plus4": {
            const add = penaltyOf(card.k);
            if (s.options.stack) {
              s.pending += add;
            } else {
              const victim = s.order[step(s)];
              const got = drawCards(s, victim, add, ctx);
              log(s, entry);
              log(s, { t: "penalty", p: victim, count: got.length });
              next = step(s, 2);
              giveTurn(s, next, ctx);
              return lastCardCheck(s, pid, calledBefore);
            }
            break;
          }
          case "bomb": {
            const same = hand.filter((c) => c.c === card.c);
            s.hands[pid] = hand.filter((c) => c.c !== card.c);
            // unter die Bombe legen – die Bombe bleibt oben
            s.discard.splice(s.discard.length - 1, 0, ...same);
            entry.count = same.length;
            if (s.hands[pid].length === 0) {
              log(s, entry);
              finish(s, pid);
              return s;
            }
            break;
          }
          case "all1":
            for (const id of s.order) if (id !== pid) drawCards(s, id, 1, ctx);
            break;
          case "swap": {
            const target = typeof move.target === "string" ? move.target : s.order.find((id) => id !== pid)!;
            [s.hands[pid], s.hands[target]] = [s.hands[target], s.hands[pid]];
            for (const id of [pid, target]) s.called[id] = s.exposed[id] = false;
            entry.target = target;
            shuffled = true;
            break;
          }
          case "storm": {
            const all = shuffle(s.order.flatMap((id) => s.hands[id]), ctx);
            for (const id of s.order) {
              s.hands[id] = [];
              s.called[id] = s.exposed[id] = false;
            }
            // reihum austeilen, beginnend beim nächsten Spieler
            let i = step(s);
            for (const c of all) {
              s.hands[s.order[i]].push(c);
              i = (((i + s.dir) % n) + n) % n;
            }
            shuffled = true;
            break;
          }
        }
        log(s, entry);
        giveTurn(s, next, ctx);
        return shuffled ? s : lastCardCheck(s, pid, calledBefore);
      }
    }
    return s;
  },

  getView(s, pid, ctx) {
    const hand = sortHand(s.hands[pid] ?? []);
    const myTurn = s.phase === "play" && current(s) === pid;
    const t = s.discard.length ? top(s) : null;
    const playable =
      myTurn && t
        ? hand.filter((c) => (s.drawn === null || c.id === s.drawn) && canPlay(c, t, s.color, s.pending)).map((c) => c.id)
        : [];
    return {
      phase: s.phase,
      options: s.options,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      seats: s.order.map((id) => ({
        id,
        count: s.hands[id]?.length ?? 0,
        called: !!s.called[id] || ((s.hands[id]?.length ?? 0) === 1 && !s.exposed[id]),
        exposed: !!s.exposed[id],
      })),
      hand,
      top: t,
      color: s.color,
      dir: s.dir,
      turn: s.phase === "play" ? current(s) : null,
      pending: s.pending,
      drawCount: s.draw.length,
      drawn: myTurn ? s.drawn : null,
      playable,
      deadline: s.deadline,
      serverNow: ctx.now(),
      log: s.log,
      winner: s.winner,
    };
  },

  getResult(s, ctx) {
    if (s.phase !== "done" || !s.winner) return null;
    const name = ctx.players.find((p) => p.id === s.winner)?.name ?? "Jemand";
    return { winners: [s.winner], message: `${name} hat alle Karten abgelegt!` };
  },

  nextDeadline(s) {
    return s.phase === "play" && s.deadline !== null ? s.deadline + TIMEOUT_GRACE_MS : null;
  },

  onTimeout(s, ctx) {
    if (s.phase !== "play" || s.deadline === null) return s;
    if (ctx.now() < s.deadline + TIMEOUT_GRACE_MS) return s;
    const pid = current(s);
    closeCatchWindow(s);
    log(s, { t: "timeout", p: pid });
    if (s.pending > 0) {
      takePenalty(s, ctx);
    } else if (s.drawn !== null) {
      giveTurn(s, step(s), ctx);
    } else {
      const got = drawCards(s, pid, 1, ctx);
      log(s, { t: "draw", p: pid, count: got.length });
      giveTurn(s, step(s), ctx);
    }
    return s;
  },

  carryOver(s) {
    return s.options;
  },
});

/** Nach dem Ablegen: 1 Karte übrig und nicht angesagt → kann erwischt werden */
function lastCardCheck(s: State, pid: string, calledBefore: boolean): State {
  if (s.hands[pid].length === 1) s.exposed[pid] = !calledBefore;
  return s;
}
