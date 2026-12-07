/**
 * Schach – reine Regel-Engine (Zuggenerierung, Schach/Matt/Patt, Remis-Regeln, Notation).
 *
 * Wird vom Server (Zugprüfung), vom Browser (legale Zielfelder, Animationen, Zugliste)
 * und vom Bot (./bot.ts) benutzt. Rein: kein DOM, keine Cloudflare-APIs, kein Zufall,
 * keine Zeit.
 *
 * Darstellung:
 * - Brett im 0x88-Format (128 Felder, Index = Reihe * 16 + Linie). `sq & 0x88` ≠ 0 → neben dem Brett.
 *   Reihe 0 = „1“ (weiße Grundreihe), Linie 0 = „a“.
 * - Figur = Typ | (Farbe << 3): Weiß 1…6, Schwarz 9…14, 0 = leer.
 * - Ein Zug ist eine ganze Zahl (von, nach, Umwandlung, Flags) – schnell genug für den Bot.
 * - Züge zwischen Server und Browser: UCI-Text („e2e4“, „e7e8q“).
 */

export type Color = 0 | 1;
export const WHITE: Color = 0;
export const BLACK: Color = 1;

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const typeOf = (p: number): number => p & 7;
export const colorOf = (p: number): Color => (p >> 3) as Color;
export const makePiece = (type: number, color: Color): number => type | (color << 3);

export const fileOf = (s: number): number => s & 7;
export const rankOf = (s: number): number => s >> 4;
export const square = (file: number, rank: number): number => rank * 16 + file;
export const onBoard = (s: number): boolean => (s & 0x88) === 0;

export function sqName(s: number): string {
  return "abcdefgh"[fileOf(s)] + (rankOf(s) + 1);
}

export function parseSq(name: string): number {
  if (!/^[a-h][1-8]$/.test(name)) return -1;
  return square(name.charCodeAt(0) - 97, name.charCodeAt(1) - 49);
}

/** Alle 64 Felder (0x88-Indizes), a1 … h8 */
export const SQUARES: number[] = [];
for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) SQUARES.push(square(f, r));

// ------------------------------------------------------------------ Züge als Zahl

export const FLAG_CAPTURE = 1 << 17;
export const FLAG_EP = 1 << 18;
export const FLAG_CASTLE = 1 << 19;
export const FLAG_DOUBLE = 1 << 20;

export const mFrom = (m: number): number => m & 127;
export const mTo = (m: number): number => (m >> 7) & 127;
export const mPromo = (m: number): number => (m >> 14) & 7;

function encode(from: number, to: number, promo: number, flags: number): number {
  return from | (to << 7) | (promo << 14) | flags;
}

const PROMO_LETTERS = " pnbrqk";
export function moveToUci(m: number): string {
  const p = mPromo(m);
  return sqName(mFrom(m)) + sqName(mTo(m)) + (p ? PROMO_LETTERS[p] : "");
}

// ------------------------------------------------------------------ Stellung

export interface Position {
  board: Int8Array;
  turn: Color;
  /** Bits: 1 = Weiß kurz, 2 = Weiß lang, 4 = Schwarz kurz, 8 = Schwarz lang */
  castling: number;
  /** En-passant-Zielfeld oder -1 */
  ep: number;
  halfmove: number;
  fullmove: number;
  kings: [number, number];
}

export interface Undo {
  move: number;
  piece: number;
  captured: number;
  castling: number;
  ep: number;
  halfmove: number;
}

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const FEN_PIECES = "pnbrqk";

export function fromFen(fen: string): Position {
  const [placement, turn, castling, ep, half, full] = fen.trim().split(/\s+/);
  const board = new Int8Array(128);
  const kings: [number, number] = [-1, -1];
  const rows = placement.split("/");
  if (rows.length !== 8) throw new Error("FEN: 8 Reihen erwartet");
  rows.forEach((row, i) => {
    const rank = 7 - i;
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) {
        file += Number(ch);
        continue;
      }
      const t = FEN_PIECES.indexOf(ch.toLowerCase()) + 1;
      if (!t || file > 7) throw new Error("FEN: ungültige Figur");
      const color: Color = ch === ch.toLowerCase() ? BLACK : WHITE;
      const s = square(file, rank);
      board[s] = makePiece(t, color);
      if (t === KING) kings[color] = s;
      file++;
    }
    if (file !== 8) throw new Error("FEN: Reihe unvollständig");
  });
  let c = 0;
  if (castling?.includes("K")) c |= 1;
  if (castling?.includes("Q")) c |= 2;
  if (castling?.includes("k")) c |= 4;
  if (castling?.includes("q")) c |= 8;
  return {
    board,
    turn: turn === "b" ? BLACK : WHITE,
    castling: c,
    ep: ep && ep !== "-" ? parseSq(ep) : -1,
    halfmove: Number(half) || 0,
    fullmove: Number(full) || 1,
    kings,
  };
}

export function toFen(pos: Position): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = "";
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = pos.board[square(f, r)];
      if (!p) {
        empty++;
        continue;
      }
      if (empty) row += empty;
      empty = 0;
      const ch = FEN_PIECES[typeOf(p) - 1];
      row += colorOf(p) === WHITE ? ch.toUpperCase() : ch;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  let c = "";
  if (pos.castling & 1) c += "K";
  if (pos.castling & 2) c += "Q";
  if (pos.castling & 4) c += "k";
  if (pos.castling & 8) c += "q";
  return `${rows.join("/")} ${pos.turn === WHITE ? "w" : "b"} ${c || "-"} ${pos.ep >= 0 ? sqName(pos.ep) : "-"} ${pos.halfmove} ${pos.fullmove}`;
}

export function clonePos(pos: Position): Position {
  return { ...pos, board: pos.board.slice(), kings: [pos.kings[0], pos.kings[1]] };
}

// ------------------------------------------------------------------ Angriffe

const KNIGHT_D = [33, 31, 18, 14, -33, -31, -18, -14];
const KING_D = [1, -1, 16, -16, 15, 17, -15, -17];
const BISHOP_D = [15, 17, -15, -17];
const ROOK_D = [1, -1, 16, -16];

/** Wird Feld `s` von Farbe `by` angegriffen? */
export function isAttacked(pos: Position, s: number, by: Color): boolean {
  const b = pos.board;
  // Bauern: ein weißer Bauer greift schräg nach oben an → er steht unterhalb von s
  const pawn = makePiece(PAWN, by);
  const pd = by === WHITE ? -15 : 15;
  const pd2 = by === WHITE ? -17 : 17;
  if (onBoard(s + pd) && b[s + pd] === pawn) return true;
  if (onBoard(s + pd2) && b[s + pd2] === pawn) return true;
  const knight = makePiece(KNIGHT, by);
  for (const d of KNIGHT_D) {
    const t = s + d;
    if (onBoard(t) && b[t] === knight) return true;
  }
  const king = makePiece(KING, by);
  for (const d of KING_D) {
    const t = s + d;
    if (onBoard(t) && b[t] === king) return true;
  }
  const queen = makePiece(QUEEN, by);
  const bishop = makePiece(BISHOP, by);
  for (const d of BISHOP_D) {
    for (let t = s + d; onBoard(t); t += d) {
      const p = b[t];
      if (!p) continue;
      if (p === bishop || p === queen) return true;
      break;
    }
  }
  const rook = makePiece(ROOK, by);
  for (const d of ROOK_D) {
    for (let t = s + d; onBoard(t); t += d) {
      const p = b[t];
      if (!p) continue;
      if (p === rook || p === queen) return true;
      break;
    }
  }
  return false;
}

export function inCheck(pos: Position, color: Color = pos.turn): boolean {
  return isAttacked(pos, pos.kings[color], (color ^ 1) as Color);
}

// ------------------------------------------------------------------ Zuggenerierung

/** Pseudo-legale Züge (eigener König darf danach noch im Schach stehen). */
export function genPseudo(pos: Position, capturesOnly = false, out: number[] = []): number[] {
  const b = pos.board;
  const us = pos.turn;
  const them = (us ^ 1) as Color;
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) {
      s += 7;
      continue;
    }
    const p = b[s];
    if (!p || colorOf(p) !== us) continue;
    const t0 = typeOf(p);
    if (t0 === PAWN) {
      const dir = us === WHITE ? 16 : -16;
      const startRank = us === WHITE ? 1 : 6;
      const promoRank = us === WHITE ? 7 : 0;
      const t = s + dir;
      if (onBoard(t) && !b[t]) {
        if (rankOf(t) === promoRank) {
          for (const pr of [QUEEN, KNIGHT, ROOK, BISHOP]) out.push(encode(s, t, pr, 0));
        } else if (!capturesOnly) {
          out.push(encode(s, t, 0, 0));
          if (rankOf(s) === startRank && !b[t + dir]) out.push(encode(s, t + dir, 0, FLAG_DOUBLE));
        }
      }
      for (const side of [-1, 1]) {
        const c = s + dir + side;
        if (!onBoard(c)) continue;
        const q = b[c];
        if (q && colorOf(q) === them) {
          if (rankOf(c) === promoRank) {
            for (const pr of [QUEEN, KNIGHT, ROOK, BISHOP]) out.push(encode(s, c, pr, FLAG_CAPTURE));
          } else out.push(encode(s, c, 0, FLAG_CAPTURE));
        } else if (c === pos.ep && !q) {
          out.push(encode(s, c, 0, FLAG_CAPTURE | FLAG_EP));
        }
      }
      continue;
    }
    if (t0 === KNIGHT || t0 === KING) {
      for (const d of t0 === KNIGHT ? KNIGHT_D : KING_D) {
        const t = s + d;
        if (!onBoard(t)) continue;
        const q = b[t];
        if (!q) {
          if (!capturesOnly) out.push(encode(s, t, 0, 0));
        } else if (colorOf(q) === them) out.push(encode(s, t, 0, FLAG_CAPTURE));
      }
      if (t0 === KING && !capturesOnly) genCastles(pos, s, out);
      continue;
    }
    const dirs = t0 === BISHOP ? BISHOP_D : t0 === ROOK ? ROOK_D : KING_D;
    for (const d of dirs) {
      for (let t = s + d; onBoard(t); t += d) {
        const q = b[t];
        if (!q) {
          if (!capturesOnly) out.push(encode(s, t, 0, 0));
          continue;
        }
        if (colorOf(q) === them) out.push(encode(s, t, 0, FLAG_CAPTURE));
        break;
      }
    }
  }
  return out;
}

function genCastles(pos: Position, s: number, out: number[]): void {
  const us = pos.turn;
  const them = (us ^ 1) as Color;
  const b = pos.board;
  const home = us === WHITE ? 4 : 116; // e1 / e8
  if (s !== home) return;
  const kBit = us === WHITE ? 1 : 4;
  const qBit = us === WHITE ? 2 : 8;
  const rook = makePiece(ROOK, us);
  if (!(pos.castling & (kBit | qBit))) return;
  if (isAttacked(pos, s, them)) return; // aus dem Schach heraus nie
  if (pos.castling & kBit && b[s + 3] === rook && !b[s + 1] && !b[s + 2]) {
    if (!isAttacked(pos, s + 1, them) && !isAttacked(pos, s + 2, them)) out.push(encode(s, s + 2, 0, FLAG_CASTLE));
  }
  if (pos.castling & qBit && b[s - 4] === rook && !b[s - 1] && !b[s - 2] && !b[s - 3]) {
    if (!isAttacked(pos, s - 1, them) && !isAttacked(pos, s - 2, them)) out.push(encode(s, s - 2, 0, FLAG_CASTLE));
  }
}

/** Rochaderechte, die bei Bewegung von/auf ein Feld erlöschen */
const CASTLE_MASK = new Int8Array(128).fill(15);
CASTLE_MASK[0] = 15 & ~2; // a1
CASTLE_MASK[7] = 15 & ~1; // h1
CASTLE_MASK[4] = 15 & ~3; // e1
CASTLE_MASK[112] = 15 & ~8; // a8
CASTLE_MASK[119] = 15 & ~4; // h8
CASTLE_MASK[116] = 15 & ~12; // e8

/** Zug ausführen (ohne Legalitätsprüfung). Rückgabe für `unmakeMove`. */
export function makeMove(pos: Position, m: number): Undo {
  const b = pos.board;
  const from = mFrom(m);
  const to = mTo(m);
  const piece = b[from];
  const us = pos.turn;
  let captured = b[to];
  const undo: Undo = { move: m, piece, captured, castling: pos.castling, ep: pos.ep, halfmove: pos.halfmove };
  if (m & FLAG_EP) {
    const cs = to + (us === WHITE ? -16 : 16);
    captured = b[cs];
    undo.captured = captured;
    b[cs] = 0;
  }
  b[to] = piece;
  b[from] = 0;
  const promo = mPromo(m);
  if (promo) b[to] = makePiece(promo, us);
  if (typeOf(piece) === KING) {
    pos.kings[us] = to;
    if (m & FLAG_CASTLE) {
      if (to > from) {
        b[from + 1] = b[from + 3];
        b[from + 3] = 0;
      } else {
        b[from - 1] = b[from - 4];
        b[from - 4] = 0;
      }
    }
  }
  pos.castling &= CASTLE_MASK[from] & CASTLE_MASK[to];
  pos.ep = m & FLAG_DOUBLE ? (from + to) >> 1 : -1;
  pos.halfmove = typeOf(piece) === PAWN || captured ? 0 : pos.halfmove + 1;
  if (us === BLACK) pos.fullmove++;
  pos.turn = (us ^ 1) as Color;
  return undo;
}

export function unmakeMove(pos: Position, u: Undo): void {
  const b = pos.board;
  const m = u.move;
  const from = mFrom(m);
  const to = mTo(m);
  const us = (pos.turn ^ 1) as Color;
  pos.turn = us;
  if (us === BLACK) pos.fullmove--;
  pos.castling = u.castling;
  pos.ep = u.ep;
  pos.halfmove = u.halfmove;
  b[from] = u.piece;
  if (m & FLAG_EP) {
    b[to] = 0;
    b[to + (us === WHITE ? -16 : 16)] = u.captured;
  } else {
    b[to] = u.captured;
  }
  if (typeOf(u.piece) === KING) {
    pos.kings[us] = from;
    if (m & FLAG_CASTLE) {
      if (to > from) {
        b[from + 3] = b[from + 1];
        b[from + 1] = 0;
      } else {
        b[from - 4] = b[from - 1];
        b[from - 1] = 0;
      }
    }
  }
}

/** Alle legalen Züge der Seite am Zug. */
export function legalMoves(pos: Position, capturesOnly = false): number[] {
  const us = pos.turn;
  const them = (us ^ 1) as Color;
  const out: number[] = [];
  for (const m of genPseudo(pos, capturesOnly)) {
    const u = makeMove(pos, m);
    if (!isAttacked(pos, pos.kings[us], them)) out.push(m);
    unmakeMove(pos, u);
  }
  return out;
}

/** Legalen Zug zu einem UCI-Text finden (oder null). */
export function findMove(pos: Position, uci: string, legal = legalMoves(pos)): number | null {
  if (typeof uci !== "string" || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
  return legal.find((m) => moveToUci(m) === uci) ?? null;
}

// ------------------------------------------------------------------ Remis-Regeln & Notation

/** Schlüssel für Stellungswiederholung (Figuren, Zugrecht, Rochade, schlagbares e.p.) */
export function positionKey(pos: Position): string {
  let ep = "-";
  if (pos.ep >= 0) {
    // nur zählen, wenn wirklich ein Bauer en passant schlagen könnte
    const pawn = makePiece(PAWN, pos.turn);
    const back = pos.turn === WHITE ? -16 : 16;
    for (const side of [-1, 1]) {
      const s = pos.ep + back + side;
      if (onBoard(s) && pos.board[s] === pawn) ep = sqName(pos.ep);
    }
  }
  return toFen(pos).split(" ").slice(0, 3).join(" ") + " " + ep;
}

/** Zu wenig Material für ein Matt (K–K, K+Leichtfigur–K, K+L–K+L gleichfarbig) */
export function insufficientMaterial(pos: Position): boolean {
  const minors: { type: number; shade: number }[] = [];
  for (const s of SQUARES) {
    const p = pos.board[s];
    if (!p) continue;
    const t = typeOf(p);
    if (t === KING) continue;
    if (t === PAWN || t === ROOK || t === QUEEN) return false;
    minors.push({ type: t, shade: (fileOf(s) + rankOf(s)) & 1 });
  }
  if (minors.length <= 1) return true;
  return minors.every((m) => m.type === BISHOP && m.shade === minors[0].shade);
}

const SAN_LETTERS = ["", "", "S", "L", "T", "D", "K"]; // deutsche Figurenbuchstaben

/** Zug in Kurznotation (deutsch: S, L, T, D, K; Rochade 0-0 / 0-0-0). Vor dem Ausführen aufrufen. */
export function toSan(pos: Position, m: number, legal = legalMoves(pos)): string {
  const from = mFrom(m);
  const to = mTo(m);
  const t = typeOf(pos.board[from]);
  let san: string;
  if (m & FLAG_CASTLE) {
    san = to > from ? "0-0" : "0-0-0";
  } else if (t === PAWN) {
    san = (m & FLAG_CAPTURE ? "abcdefgh"[fileOf(from)] + "x" : "") + sqName(to);
    if (mPromo(m)) san += "=" + SAN_LETTERS[mPromo(m)];
  } else {
    const rivals = legal.filter(
      (o) => o !== m && mTo(o) === to && mFrom(o) !== from && typeOf(pos.board[mFrom(o)]) === t,
    );
    let dis = "";
    if (rivals.length) {
      const sameFile = rivals.some((o) => fileOf(mFrom(o)) === fileOf(from));
      const sameRank = rivals.some((o) => rankOf(mFrom(o)) === rankOf(from));
      if (!sameFile) dis = "abcdefgh"[fileOf(from)];
      else if (!sameRank) dis = String(rankOf(from) + 1);
      else dis = sqName(from);
    }
    san = SAN_LETTERS[t] + dis + (m & FLAG_CAPTURE ? "x" : "") + sqName(to);
  }
  const u = makeMove(pos, m);
  if (inCheck(pos)) san += legalMoves(pos).length ? "+" : "#";
  unmakeMove(pos, u);
  return san;
}

// ------------------------------------------------------------------ Partie nachspielen

export type Outcome = "checkmate" | "stalemate" | "insufficient" | "fifty" | "repetition";

/** Ein gespielter Zug mit allem, was die UI für Anzeige und Animation braucht. */
export interface MoveRecord {
  uci: string;
  san: string;
  from: number;
  to: number;
  /** Figur vor dem Zug */
  piece: number;
  /** Geschlagene Figur (0 = keine) */
  captured: number;
  promo: number;
  castle: boolean;
  ep: boolean;
  check: boolean;
  color: Color;
}

export interface Game {
  pos: Position;
  records: MoveRecord[];
  /** Stellungsschlüssel ab Startstellung (Länge = Züge + 1) */
  keys: string[];
  /** Legale Züge in der aktuellen Stellung */
  legal: number[];
  check: boolean;
  /** Regelbedingtes Ende oder null */
  outcome: Outcome | null;
  /** Gewinner bei Matt */
  winner: Color | null;
}

/** Status der aktuellen Stellung bestimmen (Matt, Patt, Remis-Regeln). */
export function evaluateStatus(game: Game): void {
  const pos = game.pos;
  game.legal = legalMoves(pos);
  game.check = inCheck(pos);
  game.outcome = null;
  game.winner = null;
  if (!game.legal.length) {
    game.outcome = game.check ? "checkmate" : "stalemate";
    if (game.check) game.winner = (pos.turn ^ 1) as Color;
  } else if (insufficientMaterial(pos)) game.outcome = "insufficient";
  else if (pos.halfmove >= 100) game.outcome = "fifty";
  else {
    const key = game.keys[game.keys.length - 1];
    if (game.keys.filter((k) => k === key).length >= 3) game.outcome = "repetition";
  }
}

export function newGame(fen = START_FEN): Game {
  const pos = fromFen(fen);
  const game: Game = { pos, records: [], keys: [positionKey(pos)], legal: [], check: false, outcome: null, winner: null };
  evaluateStatus(game);
  return game;
}

/** Einen legalen Zug (UCI) anhängen. Rückgabe: Fehlermeldung oder null. */
export function playUci(game: Game, uci: string): string | null {
  if (game.outcome) return "Die Partie ist vorbei";
  const m = findMove(game.pos, uci, game.legal);
  if (m === null) return "Dieser Zug ist nicht erlaubt";
  const pos = game.pos;
  const san = toSan(pos, m, game.legal);
  const piece = pos.board[mFrom(m)];
  const color = pos.turn;
  const u = makeMove(pos, m);
  game.keys.push(positionKey(pos));
  evaluateStatus(game);
  game.records.push({
    uci,
    san,
    from: mFrom(m),
    to: mTo(m),
    piece,
    captured: u.captured,
    promo: mPromo(m),
    castle: !!(m & FLAG_CASTLE),
    ep: !!(m & FLAG_EP),
    check: game.check,
    color,
  });
  return null;
}

/** Ganze Zugfolge ab Startstellung nachspielen. Wirft bei einem ungültigen Zug. */
export function replay(moves: readonly string[]): Game {
  const game = newGame();
  for (const uci of moves) {
    const err = playUci(game, uci);
    if (err) throw new Error(`${uci}: ${err}`);
  }
  return game;
}

/** Figurenwert für Anzeige (geschlagene Figuren, Materialvorteil) */
export const PIECE_POINTS = [0, 1, 3, 3, 5, 9, 0];
