/**
 * „Mensch ärgere dich nicht“ – 2 bis 6 Spieler, Bots, Pass & Play, Modus „Mystery-Chaos“.
 *
 * Ablauf (Phase im Zustand):
 *   prep – Host wählt Modus (Klassisch / Mystery-Chaos) und Brett (Auto / 4er / 6er) und
 *          füllt mit Bots 🤖 oder Gästen am eigenen Handy 📱 (Pass & Play) auf.
 *   play – reihum würfeln und ziehen. Bots (und Spieler, die zu lange nichts tun) ziehen
 *          über den Raum-Alarm (nextDeadline/onTimeout) – auch ohne offene Verbindung.
 *   done – jemand hat alle 4 Figuren im Ziel (Raum geht auf „finished“).
 *
 * Es gibt keine geheimen Infos (alle sehen das ganze Brett). Der Würfel wird nur auf dem
 * Server geworfen. Jede Änderung wird als `Fx` protokolliert, damit alle Clients
 * dieselben Animationen (Würfeln, Hüpfen, Rauswerfen, Mystery) abspielen.
 */
import { defineGame, type GameContext } from "../types";
import { armColor, armsFor } from "./board";
import {
  MYSTERY_KINDS,
  PIECES,
  allHome,
  botChoice,
  fieldOf,
  fxTotal,
  isStartField,
  landing,
  legalMoves,
  occupantAt,
  posAt,
  rollsAllowed,
  spotOf,
  trackLen,
  type Arms,
  type Fx,
  type Hop,
  type Mode,
  type MoveOption,
  type MysteryKind,
  type Piece,
  type SeatCore,
} from "./rules";

export type SeatKind = "player" | "local" | "bot";

export interface Seat extends SeatCore {
  name: string;
  /** Farbindex 1…6 → var(--fun-N) */
  color: number;
  kind: SeatKind;
  /** Spieler-ID, die für diesen Platz würfelt (Bot: null) */
  owner: string | null;
}

/** Zusätzlicher Platz aus der Vorbereitung */
export interface Extra {
  kind: "bot" | "local";
  name: string;
  owner: string | null;
}

export type BoardChoice = 0 | 4 | 6;

export interface State {
  phase: "prep" | "play" | "done";
  mode: Mode;
  /** 0 = automatisch (bis 4 Spieler 4er-Brett, sonst 6er) */
  board: BoardChoice;
  extras: Extra[];
  arms: Arms;
  /** Sitzplätze in Zugreihenfolge (= Arm-Reihenfolge, im Uhrzeigersinn) */
  seats: Seat[];
  turn: number;
  dice: number | null;
  awaiting: "roll" | "move";
  /** verbleibende Würfe in diesem Zugabschnitt */
  tries: number;
  legal: MoveOption[];
  /** Mystery-Würfel: globale Laufweg-Felder */
  blocks: number[];
  turns: number;
  nextSpawn: number;
  fx: Fx[];
  seq: number;
  /** Zeitpunkt, zu dem der Bot zieht bzw. ein untätiger Spieler automatisch gezogen wird */
  actAt: number | null;
  winner: number | null;
}

export type Move =
  | { type: "mode"; mode: Mode }
  | { type: "board"; size: BoardChoice }
  | { type: "add"; kind: "bot" | "local"; name?: string }
  | { type: "remove"; index: number }
  | { type: "start" }
  | { type: "roll" }
  | { type: "move"; piece: number };

export interface LineupEntry {
  name: string;
  kind: SeatKind;
  /** Index in `extras` (nur bei Bots/Gästen) */
  extra: number | null;
}

export interface View {
  phase: State["phase"];
  mode: Mode;
  board: BoardChoice;
  hostId: string | null;
  /** Vorbereitung: wer mitspielt */
  lineup: LineupEntry[];
  arms: Arms;
  seats: Seat[];
  turn: number;
  dice: number | null;
  awaiting: State["awaiting"];
  tries: number;
  legal: MoveOption[];
  blocks: number[];
  fx: Fx[];
  seq: number;
  serverNow: number;
  actAt: number | null;
  winner: number | null;
}

interface Carry {
  mode: Mode;
  board: BoardChoice;
  extras: Extra[];
}

export const MAX_SEATS = 6;
/** So lange wartet ein Bot nach den Animationen */
const BOT_THINK_MS = 500;
/** Nach so langer Untätigkeit zieht der Server für den Spieler */
export const IDLE_MS = 40_000;
const MAX_BLOCKS = 3;
const FX_KEEP = 40;
const NAME_MAX = 16;

const BOT_NAMES = ["Robo-Rudi", "Bot Berta", "Kurbel-Klaus", "Tüftel-Trude", "Blech-Bernd", "Chip-Charlotte"];

function isHost(playerId: string, ctx: GameContext): boolean {
  return ctx.hostId ? ctx.hostId === playerId : ctx.players[0]?.id === playerId;
}

function cleanName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) : "";
}

function readCarry(raw: unknown, ctx: GameContext): Carry {
  const c = (raw ?? {}) as Partial<Carry>;
  const extras = Array.isArray(c.extras)
    ? c.extras
        .filter((e): e is Extra => !!e && (e.kind === "bot" || e.kind === "local") && typeof e.name === "string")
        // Gäste gehören zu einem Spieler – ist der nicht mehr dabei, fliegt der Gast raus
        .filter((e) => e.kind === "bot" || ctx.players.some((p) => p.id === e.owner))
        .slice(0, Math.max(0, MAX_SEATS - ctx.players.length))
    : [];
  return {
    mode: c.mode === "chaos" ? "chaos" : "classic",
    board: c.board === 4 || c.board === 6 ? c.board : 0,
    extras,
  };
}

function lineup(state: State, ctx: GameContext): LineupEntry[] {
  return [
    ...ctx.players.map((p) => ({ name: p.name, kind: "player" as const, extra: null })),
    ...state.extras.map((e, i) => ({ name: e.name, kind: e.kind, extra: i })),
  ];
}

// ------------------------------------------------------------------ Zustandsänderungen

type NoSeq<T> = T extends unknown ? Omit<T, "seq"> : never;

function emit(state: State, fx: NoSeq<Fx>): void {
  state.seq++;
  state.fx.push({ ...fx, seq: state.seq } as Fx);
  if (state.fx.length > FX_KEEP) state.fx.splice(0, state.fx.length - FX_KEEP);
}

function spot(state: State, si: number, pi: number, pos = state.seats[si].pieces[pi].pos) {
  return spotOf(state.seats[si].arm, pi, pos, state.arms);
}

function sendHome(state: State, si: number, pi: number, by: number): void {
  const from = spot(state, si, pi);
  const p = state.seats[si].pieces[pi];
  p.pos = -1;
  p.shield = false;
  emit(state, { k: "capture", seat: si, piece: pi, by, from, to: spot(state, si, pi) });
}

/** Zug ausführen (inkl. Schlagen) und als Animation protokollieren */
function walk(state: State, si: number, o: MoveOption, style: "hop" | "turbo" | "slide"): void {
  const p = state.seats[si].pieces[o.piece];
  const path = [spot(state, si, o.piece)];
  if (p.pos < 0) path.push(spot(state, si, o.piece, 0));
  else {
    const dir = o.to >= p.pos ? 1 : -1;
    for (let s = p.pos + dir; dir > 0 ? s <= o.to : s >= o.to; s += dir) path.push(spot(state, si, o.piece, s));
  }
  emit(state, { k: "move", seat: si, piece: o.piece, path, style });
  if (o.capture) sendHome(state, o.capture.seat, o.capture.piece, si);
  p.pos = o.to;
}

function freeFields(state: State): number[] {
  const out: number[] = [];
  for (let f = 0; f < trackLen(state.arms); f++) {
    if (!occupantAt(state.seats, f, state.arms) && !state.blocks.includes(f)) out.push(f);
  }
  return out;
}

function pick<T>(list: T[], ctx: GameContext): T {
  return list[Math.floor(ctx.random() * list.length)];
}

function spawnBlock(state: State, ctx: GameContext): void {
  const free = freeFields(state).filter((f) => !isStartField(f));
  if (!free.length) return;
  const field = pick(free, ctx);
  state.blocks.push(field);
  emit(state, { k: "spawn", field });
}

/** Mystery-Würfel ausgelöst. Rückgabe: Extrawurf? */
function mystery(state: State, ctx: GameContext, si: number, pi: number): boolean {
  const L = trackLen(state.arms);
  const seat = state.seats[si];
  const piece = seat.pieces[pi];
  const ev: MysteryKind = pick(MYSTERY_KINDS, ctx);
  const at = spot(state, si, pi);

  switch (ev) {
    case "teleport": {
      emit(state, { k: "mystery", seat: si, piece: pi, ev, at });
      const myField = fieldOf(seat.arm, piece.pos, state.arms);
      const victims: { seat: number; piece: number }[] = [];
      state.seats.forEach((s, i) => {
        if (i === si) return;
        s.pieces.forEach((p, j) => {
          if (p.pos >= 0 && p.pos < L && !p.shield) victims.push({ seat: i, piece: j });
        });
      });
      if (victims.length && ctx.random() < 0.45) {
        // Platztausch mit einer gegnerischen Figur
        const v = pick(victims, ctx);
        const other = state.seats[v.seat];
        const vp = other.pieces[v.piece];
        const vField = fieldOf(other.arm, vp.pos, state.arms);
        const hops: Hop[] = [
          { seat: si, piece: pi, from: at, to: `t${vField}` },
          { seat: v.seat, piece: v.piece, from: `t${vField}`, to: at },
        ];
        piece.pos = posAt(seat.arm, vField, state.arms);
        vp.pos = posAt(other.arm, myField, state.arms);
        emit(state, { k: "teleport", hops });
      } else {
        const free = freeFields(state);
        if (!free.length) break;
        const f = pick(free, ctx);
        piece.pos = posAt(seat.arm, f, state.arms);
        emit(state, { k: "teleport", hops: [{ seat: si, piece: pi, from: at, to: `t${f}` }] });
      }
      return false;
    }
    case "turbo": {
      const n = 3 + Math.floor(ctx.random() * 3);
      emit(state, { k: "mystery", seat: si, piece: pi, ev, at, n });
      for (let s = n; s >= 1; s--) {
        const o = landing(state.seats, si, pi, piece.pos, piece.pos + s, state.arms);
        if (o) {
          walk(state, si, o, "turbo");
          return false;
        }
      }
      emit(state, { k: "fizzle", seat: si });
      return false;
    }
    case "banana": {
      emit(state, { k: "mystery", seat: si, piece: pi, ev, at, n: 3 });
      for (let to = Math.max(0, piece.pos - 3); to < piece.pos; to++) {
        const o = landing(state.seats, si, pi, piece.pos, to, state.arms);
        if (o) {
          walk(state, si, o, "slide");
          return false;
        }
      }
      emit(state, { k: "fizzle", seat: si });
      return false;
    }
    case "extra":
      emit(state, { k: "mystery", seat: si, piece: pi, ev, at });
      return true;
    case "shield":
      emit(state, { k: "mystery", seat: si, piece: pi, ev, at });
      piece.shield = true;
      emit(state, { k: "shield", seat: si, piece: pi });
      return false;
    case "storm": {
      const dir = ctx.random() < 0.5 ? 1 : -1;
      emit(state, { k: "mystery", seat: si, piece: pi, ev, at, dir });
      storm(state, dir);
      return false;
    }
  }
  return false;
}

/**
 * Wirbelsturm: alle Figuren auf dem Laufweg rücken 1 Feld vor bzw. zurück.
 * Wer blockiert ist (Startfeld rückwärts, besetztes Ziel), bleibt stehen –
 * und wer auf ihn rücken würde, ebenfalls (Kettenreaktion, bis nichts mehr kollidiert).
 */
function storm(state: State, dir: number): void {
  const L = trackLen(state.arms);
  interface Mv {
    seat: number;
    piece: number;
    from: number;
    to: number;
  }
  const moves: Mv[] = [];
  state.seats.forEach((s, si) =>
    s.pieces.forEach((p, pi) => {
      if (p.pos < 0 || p.pos >= L) return;
      let to = p.pos + dir;
      if (to < 0) to = p.pos;
      if (to === L && s.pieces.some((q) => q.pos === L)) to = p.pos;
      moves.push({ seat: si, piece: pi, from: p.pos, to });
    }),
  );
  const fieldOfMv = (m: Mv, pos: number) => (pos >= L ? -1 : fieldOf(state.seats[m.seat].arm, pos, state.arms));
  for (let changed = true; changed; ) {
    changed = false;
    const blocked = new Set(moves.filter((m) => m.to === m.from).map((m) => fieldOfMv(m, m.from)));
    for (const m of moves) {
      if (m.to !== m.from && m.to < L && blocked.has(fieldOfMv(m, m.to))) {
        m.to = m.from;
        changed = true;
      }
    }
  }
  const hops: Hop[] = [];
  for (const m of moves) {
    if (m.to === m.from) continue;
    hops.push({ seat: m.seat, piece: m.piece, from: spot(state, m.seat, m.piece, m.from), to: spot(state, m.seat, m.piece, m.to) });
    state.seats[m.seat].pieces[m.piece].pos = m.to;
  }
  emit(state, { k: "storm", dir, hops });
}

function startTurn(state: State, ctx: GameContext, si: number): void {
  state.turn = si;
  const seat = state.seats[si];
  for (const p of seat.pieces) p.shield = false; // Schild hält eine Runde
  state.turns++;
  if (state.mode === "chaos" && state.blocks.length < MAX_BLOCKS && state.turns >= state.nextSpawn) {
    spawnBlock(state, ctx);
    state.nextSpawn = state.turns + 2 + Math.floor(ctx.random() * 3);
  }
  state.dice = null;
  state.legal = [];
  state.awaiting = "roll";
  state.tries = rollsAllowed(state.seats, si, state.arms);
  emit(state, { k: "turn", seat: si, tries: state.tries });
}

function nextTurn(state: State, ctx: GameContext): void {
  startTurn(state, ctx, (state.turn + 1) % state.seats.length);
}

/** Nochmal würfeln (nach einer 6 oder Extrawurf) */
function rollAgain(state: State): void {
  state.awaiting = "roll";
  state.legal = [];
  state.tries = Math.max(1, rollsAllowed(state.seats, state.turn, state.arms));
}

function doRoll(state: State, ctx: GameContext): void {
  const value = 1 + Math.floor(ctx.random() * 6);
  state.dice = value;
  state.tries--;
  emit(state, { k: "roll", seat: state.turn, value, tries: state.tries });
  const opts = legalMoves(state.seats, state.turn, value, state.arms);
  if (opts.length) {
    state.awaiting = "move";
    state.legal = opts;
    return;
  }
  state.legal = [];
  if (value === 6 || state.tries > 0) {
    emit(state, { k: "nomove", seat: state.turn, again: true });
    if (value === 6) rollAgain(state);
    else state.awaiting = "roll";
    return;
  }
  emit(state, { k: "nomove", seat: state.turn, again: false });
  nextTurn(state, ctx);
}

function doMove(state: State, ctx: GameContext, o: MoveOption): void {
  const si = state.turn;
  const seat = state.seats[si];
  walk(state, si, o, "hop");
  let again = state.dice === 6;
  const p = seat.pieces[o.piece];
  if (state.mode === "chaos" && p.pos < trackLen(state.arms)) {
    const idx = state.blocks.indexOf(fieldOf(seat.arm, p.pos, state.arms));
    if (idx >= 0) {
      state.blocks.splice(idx, 1);
      if (mystery(state, ctx, si, o.piece)) again = true;
    }
  }
  // Mystery-Ereignisse können auch andere ins Ziel schieben (Wirbelsturm) → alle prüfen, Ziehender zuerst
  const order = [si, ...state.seats.map((_, i) => i).filter((i) => i !== si)];
  const winner = order.find((i) => allHome(state.seats[i], state.arms));
  if (winner !== undefined) {
    state.phase = "done";
    state.winner = winner;
    state.legal = [];
    emit(state, { k: "win", seat: winner });
    return;
  }
  if (again) rollAgain(state);
  else nextTurn(state, ctx);
}

/** Nach jedem Schritt: wann zieht der Bot bzw. wann verfällt die Bedenkzeit? */
function schedule(state: State, ctx: GameContext, fromSeq: number): void {
  if (state.phase !== "play") {
    state.actAt = null;
    return;
  }
  const anim = fxTotal(state.fx.filter((f) => f.seq > fromSeq));
  const bot = state.seats[state.turn].kind === "bot";
  state.actAt = ctx.now() + anim + (bot ? BOT_THINK_MS : IDLE_MS);
}

/** Ein Schritt „wie ein Bot“: würfeln oder den besten Zug wählen */
function autoStep(state: State, ctx: GameContext): void {
  if (state.awaiting === "roll") doRoll(state, ctx);
  else {
    const o = botChoice(state.seats, state.turn, state.legal, state.arms, state.blocks, ctx.random);
    doMove(state, ctx, o);
  }
}

function newPieces(): Piece[] {
  return Array.from({ length: PIECES }, () => ({ pos: -1, shield: false }));
}

function begin(state: State, ctx: GameContext): void {
  const entries = [
    ...ctx.players.map((p) => ({ name: p.name, kind: "player" as SeatKind, owner: p.id as string | null })),
    ...state.extras.map((e) => ({ name: e.name, kind: e.kind as SeatKind, owner: e.owner })),
  ];
  const n = entries.length;
  const arms: Arms = state.board === 6 || n > 4 ? 6 : 4;
  const armList = armsFor(arms, n);
  state.arms = arms;
  state.seats = entries.map((e, i) => ({
    ...e,
    arm: armList[i],
    color: armColor(arms, armList[i]),
    pieces: newPieces(),
  }));
  state.phase = "play";
  state.blocks = [];
  state.turns = 0;
  state.nextSpawn = 2;
  state.fx = [];
  if (state.mode === "chaos") {
    spawnBlock(state, ctx);
    spawnBlock(state, ctx);
  }
  startTurn(state, ctx, Math.floor(ctx.random() * n));
}

// ------------------------------------------------------------------ Spiel-Definition

export default defineGame<State, Move, View>({
  meta: {
    id: "madn",
    name: "Ärger-Dich", // bewusst nicht der Markenname des Originals
    description: "Der Klassiker im Burgengarten – 2 bis 6 Spieler, mit Bots und Mystery-Chaos.",
    icon: "🎲",
    thumbnail: "/madn/thumb.svg",
    rules: [
      "Würfle eine 6, um eine Figur aus deiner Burg aufs Startfeld zu holen – dann nochmal würfeln.",
      "Ohne Figur auf dem Weg hast du 3 Versuche. Nach jeder 6 darfst du nochmal.",
      "Landest du auf einem Gegner, fliegt er zurück in seine Burg. Kannst du schlagen, musst du!",
      "Wer als Erstes alle 4 Figuren ins Ziel bringt, gewinnt. Im Ziel wird nicht übersprungen.",
      "Mystery-Chaos: ❓-Würfel auf dem Brett lösen Teleport, Turbo, Bananenschale & Co. aus.",
      "Allein? Füge Bots hinzu. Freunde ohne Handy spielen als 📱 Gast an deinem Gerät mit.",
    ],
    minPlayers: 1,
    maxPlayers: MAX_SEATS,
  },

  setup(ctx) {
    const carry = readCarry(ctx.carry, ctx);
    return {
      phase: "prep",
      mode: carry.mode,
      board: carry.board,
      extras: carry.extras,
      arms: 4,
      seats: [],
      turn: 0,
      dice: null,
      awaiting: "roll",
      tries: 0,
      legal: [],
      blocks: [],
      turns: 0,
      nextSpawn: 0,
      fx: [],
      seq: 0,
      actAt: null,
      winner: null,
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Ungültiger Zug";
    const m = move as Record<string, unknown>;
    const total = ctx.players.length + state.extras.length;
    switch (m.type) {
      case "mode":
      case "board":
      case "add":
      case "remove":
      case "start":
        if (state.phase !== "prep") return "Das Spiel läuft schon";
        if (!isHost(playerId, ctx)) return "Das entscheidet der Host";
        if (m.type === "mode") return m.mode === "classic" || m.mode === "chaos" ? null : "Unbekannter Modus";
        if (m.type === "board") return m.size === 0 || m.size === 4 || m.size === 6 ? null : "Unbekanntes Brett";
        if (m.type === "add") {
          if (m.kind !== "bot" && m.kind !== "local") return "Unbekannter Mitspieler";
          if (total >= MAX_SEATS) return `Höchstens ${MAX_SEATS} Mitspieler`;
          if (m.name !== undefined && typeof m.name !== "string") return "Ungültiger Name";
          return null;
        }
        if (m.type === "remove") {
          if (typeof m.index !== "number" || !Number.isInteger(m.index)) return "Ungültig";
          return m.index >= 0 && m.index < state.extras.length ? null : "Diesen Mitspieler gibt es nicht";
        }
        return total >= 2 ? null : "Mindestens 2 Mitspieler – füg einen Bot hinzu!";
      case "roll":
      case "move": {
        if (state.phase !== "play") return "Das Spiel läuft nicht";
        const seat = state.seats[state.turn];
        if (!seat || seat.owner !== playerId) return seat?.kind === "bot" ? "Der Bot ist dran" : "Du bist nicht dran";
        if (m.type === "roll") return state.awaiting === "roll" ? null : "Erst ziehen, dann würfeln";
        if (state.awaiting !== "move") return "Erst würfeln!";
        if (typeof m.piece !== "number" || !Number.isInteger(m.piece)) return "Ungültige Figur";
        return state.legal.some((o) => o.piece === m.piece) ? null : "Diese Figur kann nicht ziehen";
      }
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const fromSeq = state.seq;
    switch (move.type) {
      case "mode":
        state.mode = move.mode;
        break;
      case "board":
        state.board = move.size;
        break;
      case "add": {
        const taken = new Set([...ctx.players.map((p) => p.name), ...state.extras.map((e) => e.name)]);
        let name = cleanName(move.name);
        if (!name) {
          if (move.kind === "bot") name = BOT_NAMES.find((b) => !taken.has(b)) ?? `Bot ${state.extras.length + 1}`;
          else for (let i = 1; !name || taken.has(name); i++) name = `Gast ${i}`;
        }
        state.extras.push({ kind: move.kind, name, owner: move.kind === "local" ? playerId : null });
        break;
      }
      case "remove":
        state.extras.splice(move.index, 1);
        break;
      case "start":
        begin(state, ctx);
        break;
      case "roll":
        doRoll(state, ctx);
        break;
      case "move": {
        const o = state.legal.find((x) => x.piece === move.piece);
        if (o) doMove(state, ctx, o);
        break;
      }
    }
    schedule(state, ctx, fromSeq);
    return state;
  },

  getView(state, _playerId, ctx) {
    return {
      phase: state.phase,
      mode: state.mode,
      board: state.board,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      lineup: lineup(state, ctx),
      arms: state.arms,
      seats: state.seats,
      turn: state.turn,
      dice: state.dice,
      awaiting: state.awaiting,
      tries: state.tries,
      legal: state.legal,
      blocks: state.blocks,
      fx: state.fx,
      seq: state.seq,
      serverNow: ctx.now(),
      actAt: state.actAt,
      winner: state.winner,
    };
  },

  getResult(state) {
    if (state.phase !== "done" || state.winner === null) return null;
    const seat = state.seats[state.winner];
    const who = seat.kind === "bot" ? `🤖 ${seat.name}` : seat.name;
    return {
      winners: seat.kind === "player" && seat.owner ? [seat.owner] : [],
      message: `${who} hat alle Figuren im Ziel – gewonnen! 🏰`,
    };
  },

  nextDeadline(state) {
    return state.phase === "play" ? state.actAt : null;
  },

  onTimeout(state, ctx) {
    const fromSeq = state.seq;
    if (state.phase === "play") autoStep(state, ctx);
    schedule(state, ctx, fromSeq);
    return state;
  },

  carryOver(state): Carry {
    return { mode: state.mode, board: state.board, extras: state.extras };
  },
});
