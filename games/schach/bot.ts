/**
 * Schach – Bot (Bewertung + Alpha-Beta-Suche). Rein: Zufall und Zeit kommen als Parameter.
 *
 * Der Bot rechnet im Browser des Menschen, der gegen ihn spielt (der Worker hat im
 * kostenlosen Plan zu wenig CPU-Zeit für eine Suche). Der Server prüft jeden Bot-Zug
 * trotzdem auf Legalität. Der Server nutzt hier nur `evaluateFor` (Remis-Angebot an den Bot).
 *
 * Stufen:
 *   easy   – 1 Halbzug + Schlagabtausch, viel Zufall, manchmal übersehene Schläge
 *   medium – 3 Halbzüge + Schlagabtausch, etwas Zufall
 *   hard   – iterative Vertiefung mit Zeitbudget, Killer-/History-Heuristik
 */
import {
  BISHOP,
  BLACK,
  FLAG_CAPTURE,
  KING,
  PAWN,
  WHITE,
  colorOf,
  fileOf,
  genPseudo,
  inCheck,
  isAttacked,
  makeMove,
  mFrom,
  mPromo,
  mTo,
  rankOf,
  typeOf,
  unmakeMove,
  SQUARES,
  type Color,
  type Position,
} from "./engine";

export type Level = "easy" | "medium" | "hard";

// ------------------------------------------------------------------ Bewertung

const VALUE = [0, 100, 320, 330, 500, 900, 0];

// Felder-Tabellen aus Sicht von Weiß, Zeile 0 = 8. Reihe (wie man das Brett liest)
// prettier-ignore
const PST: number[][] = [
  [],
  [ // Bauer
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 25, 25, 10,  5,  5,
     0,  0,  0, 20, 20,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-20,-20, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0],
  [ // Springer
   -50,-40,-30,-30,-30,-30,-40,-50,
   -40,-20,  0,  0,  0,  0,-20,-40,
   -30,  0, 10, 15, 15, 10,  0,-30,
   -30,  5, 15, 20, 20, 15,  5,-30,
   -30,  0, 15, 20, 20, 15,  0,-30,
   -30,  5, 10, 15, 15, 10,  5,-30,
   -40,-20,  0,  5,  5,  0,-20,-40,
   -50,-40,-30,-30,-30,-30,-40,-50],
  [ // Läufer
   -20,-10,-10,-10,-10,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5, 10, 10,  5,  0,-10,
   -10,  5,  5, 10, 10,  5,  5,-10,
   -10,  0, 10, 10, 10, 10,  0,-10,
   -10, 10, 10, 10, 10, 10, 10,-10,
   -10,  5,  0,  0,  0,  0,  5,-10,
   -20,-10,-10,-10,-10,-10,-10,-20],
  [ // Turm
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 10, 10, 10, 10, 10, 10,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0],
  [ // Dame
   -20,-10,-10, -5, -5,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5,  5,  5,  5,  0,-10,
    -5,  0,  5,  5,  5,  5,  0, -5,
     0,  0,  5,  5,  5,  5,  0, -5,
   -10,  5,  5,  5,  5,  5,  0,-10,
   -10,  0,  5,  0,  0,  0,  0,-10,
   -20,-10,-10, -5, -5,-10,-10,-20],
  [ // König (Mittelspiel)
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -20,-30,-30,-40,-40,-30,-30,-20,
   -10,-20,-20,-20,-20,-20,-20,-10,
    20, 20,  0,  0,  0,  0, 20, 20,
    20, 30, 10,  0,  0, 10, 30, 20],
];
// prettier-ignore
const KING_END = [
   -50,-40,-30,-20,-20,-30,-40,-50,
   -30,-20,-10,  0,  0,-10,-20,-30,
   -30,-10, 20, 30, 30, 20,-10,-30,
   -30,-10, 30, 40, 40, 30,-10,-30,
   -30,-10, 30, 40, 40, 30,-10,-30,
   -30,-10, 20, 30, 30, 20,-10,-30,
   -30,-30,  0,  0,  0,  0,-30,-30,
   -50,-30,-30,-30,-30,-30,-30,-50];
const PASSED = [0, 5, 10, 20, 35, 60, 100, 0];
const PHASE_W = [0, 0, 1, 1, 2, 4, 0];

function pstIndex(s: number, color: Color): number {
  const r = rankOf(s);
  return (color === WHITE ? 7 - r : r) * 8 + fileOf(s);
}

/** Statische Bewertung in Centipawns aus Sicht von Weiß. */
export function evaluateWhite(pos: Position): number {
  const b = pos.board;
  let mid = 0;
  let phase = 0;
  const kingIdx = [0, 0];
  const bishops = [0, 0];
  const material = [0, 0];
  // Bauern je Linie (für Freibauern)
  // je Farbe und Linie: niedrigste bzw. höchste Reihe eines Bauern
  const pawnMin = [new Array(8).fill(9), new Array(8).fill(9)];
  const pawnMax = [new Array(8).fill(-1), new Array(8).fill(-1)];
  for (const s of SQUARES) {
    const p = b[s];
    if (!p) continue;
    const t = typeOf(p);
    const c = colorOf(p);
    const sign = c === WHITE ? 1 : -1;
    if (t === KING) {
      kingIdx[c] = pstIndex(s, c);
      continue;
    }
    phase += PHASE_W[t];
    material[c] += VALUE[t];
    mid += sign * (VALUE[t] + PST[t][pstIndex(s, c)]);
    if (t === BISHOP) bishops[c]++;
    if (t === PAWN) {
      const f = fileOf(s);
      const r = rankOf(s);
      pawnMin[c][f] = Math.min(pawnMin[c][f], r);
      pawnMax[c][f] = Math.max(pawnMax[c][f], r);
    }
  }
  phase = Math.min(phase, 24);
  let score = mid;
  // König: Mittelspiel- und Endspieltabelle je nach Spielphase mischen
  for (const c of [WHITE, BLACK] as Color[]) {
    const k = (PST[KING][kingIdx[c]] * phase + KING_END[kingIdx[c]] * (24 - phase)) / 24;
    score += c === WHITE ? k : -k;
    if (bishops[c] >= 2) score += c === WHITE ? 30 : -30;
  }
  // Freibauern (wichtiger im Endspiel)
  const endW = 1 + (24 - phase) / 16;
  for (let f = 0; f < 8; f++) {
    const wr = pawnMax[WHITE][f];
    if (wr >= 0) {
      let free = true;
      for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff++) if (pawnMax[BLACK][ff] > wr) free = false;
      if (free) score += PASSED[wr] * endW;
    }
    const br = pawnMin[BLACK][f];
    if (br <= 7) {
      let free = true;
      for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff++) if (pawnMin[WHITE][ff] < br) free = false;
      if (free) score -= PASSED[7 - br] * endW;
    }
  }
  // Mattführung im Endspiel: gegnerischen König an den Rand drängen, eigenen König nähern
  if (phase <= 8 && Math.abs(material[WHITE] - material[BLACK]) >= 300) {
    const strong: Color = material[WHITE] > material[BLACK] ? WHITE : BLACK;
    const weakK = pos.kings[strong ^ 1];
    const strongK = pos.kings[strong];
    const centerDist = Math.max(3 - fileOf(weakK), fileOf(weakK) - 4) + Math.max(3 - rankOf(weakK), rankOf(weakK) - 4);
    const kingDist = Math.abs(fileOf(weakK) - fileOf(strongK)) + Math.abs(rankOf(weakK) - rankOf(strongK));
    const mop = centerDist * 12 + (14 - kingDist) * 5;
    score += strong === WHITE ? mop : -mop;
  }
  return Math.round(score);
}

/** Bewertung aus Sicht der Seite am Zug. */
function evaluate(pos: Position): number {
  const e = evaluateWhite(pos);
  return pos.turn === WHITE ? e : -e;
}

// ------------------------------------------------------------------ Suche

const MATE = 100000;
const INF = 1000000;

interface SearchOptions {
  level: Level;
  random: () => number;
  now: () => number;
  /** Zeitbudget (ms) für „hard“ */
  budgetMs?: number;
}

class Abort extends Error {}

/** Suche mit Zustand (Killer, History, Zeit). */
class Searcher {
  nodes = 0;
  deadline = Infinity;
  killers: number[][] = [];
  history = new Int32Array(128 * 128);
  qsearchOn = true;

  constructor(private now: () => number) {}

  private score(pos: Position, m: number, ply: number, best: number): number {
    if (m === best) return 1e9;
    if (m & FLAG_CAPTURE) {
      const victim = typeOf(pos.board[mTo(m)]) || PAWN;
      const attacker = typeOf(pos.board[mFrom(m)]);
      return 1e8 + VALUE[victim] * 10 - VALUE[attacker] / 10;
    }
    if (mPromo(m)) return 9e7 + VALUE[mPromo(m)];
    const k = this.killers[ply];
    if (k && (k[0] === m || k[1] === m)) return 8e7;
    return this.history[(mFrom(m) << 7) | mTo(m)];
  }

  order(pos: Position, moves: number[], ply: number, best = -1): number[] {
    const scored = moves.map((m) => ({ m, s: this.score(pos, m, ply, best) }));
    scored.sort((a, b) => b.s - a.s);
    return scored.map((x) => x.m);
  }

  private tick(): void {
    if ((++this.nodes & 1023) === 0 && this.now() > this.deadline) throw new Abort();
  }

  quiesce(pos: Position, alpha: number, beta: number, ply: number): number {
    this.tick();
    const stand = evaluate(pos);
    if (!this.qsearchOn || ply > 40) return stand;
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    const us = pos.turn;
    const them = (us ^ 1) as Color;
    for (const m of this.order(pos, genPseudo(pos, true), ply)) {
      // Delta-Pruning: selbst der Gewinn der geschlagenen Figur reicht nicht
      const victim = typeOf(pos.board[mTo(m)]) || (m & FLAG_CAPTURE ? PAWN : 0);
      if (!mPromo(m) && stand + VALUE[victim] + 200 < alpha) continue;
      const u = makeMove(pos, m);
      if (isAttacked(pos, pos.kings[us], them)) {
        unmakeMove(pos, u);
        continue;
      }
      const v = -this.quiesce(pos, -beta, -alpha, ply + 1);
      unmakeMove(pos, u);
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }

  search(pos: Position, depth: number, alpha: number, beta: number, ply: number): number {
    const check = inCheck(pos);
    if (check && ply < 12) depth++; // Schach-Erweiterung
    if (depth <= 0) return this.quiesce(pos, alpha, beta, ply);
    this.tick();
    if (pos.halfmove >= 100) return 0;
    const us = pos.turn;
    const them = (us ^ 1) as Color;
    let legal = 0;
    let best = -INF;
    for (const m of this.order(pos, genPseudo(pos), ply)) {
      const u = makeMove(pos, m);
      if (isAttacked(pos, pos.kings[us], them)) {
        unmakeMove(pos, u);
        continue;
      }
      legal++;
      const v = -this.search(pos, depth - 1, -beta, -alpha, ply + 1);
      unmakeMove(pos, u);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) {
        if (!(m & FLAG_CAPTURE)) {
          const k = (this.killers[ply] ??= [0, 0]);
          if (k[0] !== m) {
            k[1] = k[0];
            k[0] = m;
          }
          this.history[(mFrom(m) << 7) | mTo(m)] += depth * depth;
        }
        break;
      }
    }
    if (!legal) return check ? -MATE + ply : 0;
    return best;
  }
}

/** Legale Züge (ohne Hilfsliste) */
function rootMoves(pos: Position): number[] {
  const us = pos.turn;
  const them = (us ^ 1) as Color;
  const out: number[] = [];
  for (const m of genPseudo(pos)) {
    const u = makeMove(pos, m);
    if (!isAttacked(pos, pos.kings[us], them)) out.push(m);
    unmakeMove(pos, u);
  }
  return out;
}

/**
 * Schrittweise Suche: `step()` rechnet eine weitere Tiefe (kurz genug, damit der Browser
 * zwischen den Schritten atmen kann). `done` zeigt an, wann `best` feststeht.
 */
export interface BotThinker {
  step(): void;
  readonly done: boolean;
  /** Bester Zug (Engine-Zahl) – nach `done` endgültig; null nur ohne legale Züge */
  readonly best: number | null;
}

export function createThinker(posIn: Position, opts: SearchOptions): BotThinker {
  const pos: Position = { ...posIn, board: posIn.board.slice(), kings: [posIn.kings[0], posIn.kings[1]] };
  const searcher = new Searcher(opts.now);
  const moves = rootMoves(pos);
  let best: number | null = moves[0] ?? null;
  let done = moves.length <= 1;
  let depth = 0;

  const maxDepth = opts.level === "easy" ? 1 : opts.level === "medium" ? 3 : 12;
  const noise = opts.level === "easy" ? 110 : opts.level === "medium" ? 22 : 0;
  const start = opts.now();
  const budget = opts.level === "hard" ? (opts.budgetMs ?? 1300) : 4000;
  searcher.deadline = start + budget;
  // „Entspannt“ übersieht manchmal Schlagabtausche
  if (opts.level === "easy" && opts.random() < 0.3) searcher.qsearchOn = false;

  /** Tiefe mit Zufall (leicht/mittel): jeden Zug voll bewerten, dann Rauschen addieren */
  function noisyRoot(d: number): void {
    let bestScore = -INF;
    for (const m of searcher.order(pos, moves, 0)) {
      const u = makeMove(pos, m);
      const v = -searcher.search(pos, d - 1, -INF, INF, 1);
      unmakeMove(pos, u);
      const jitter = (opts.random() * 2 - 1) * noise;
      if (v + jitter > bestScore) {
        bestScore = v + jitter;
        best = m;
      }
    }
  }

  /** Normale Wurzelsuche mit Alpha-Beta; bester Zug der Vorrunde zuerst */
  function alphaBetaRoot(d: number): void {
    let alpha = -INF;
    let bestNow: number | null = null;
    const ordered = searcher.order(pos, moves, 0, best ?? -1);
    // In der Eröffnung ein wenig Abwechslung (gleich gute Züge zufällig mischen)
    const variety = pos.fullmove <= 4 ? 12 : 0;
    for (const m of ordered) {
      const u = makeMove(pos, m);
      const v = -searcher.search(pos, d - 1, -INF, -alpha + variety, 1) + (variety ? opts.random() * variety : 0);
      unmakeMove(pos, u);
      if (v > alpha || bestNow === null) {
        alpha = v;
        bestNow = m;
      }
    }
    if (bestNow !== null) best = bestNow;
    if (alpha > MATE - 100) done = true; // Matt gefunden – nicht weiter suchen
  }

  return {
    get done() {
      return done;
    },
    get best() {
      return best;
    },
    step() {
      if (done) return;
      depth++;
      try {
        if (noise) noisyRoot(depth);
        else alphaBetaRoot(depth);
      } catch (e) {
        if (!(e instanceof Abort)) throw e;
        done = true; // Zeit um – Ergebnis der letzten vollständigen Tiefe zählt
        return;
      }
      if (depth >= maxDepth) done = true;
      // Nächste Tiefe dauert grob 4–6× so lang: lieber gleich aufhören, wenn das Budget nicht reicht
      if (opts.level === "hard" && depth >= 3 && (opts.now() - start) * 4 > budget) done = true;
    },
  };
}

/** Synchron bis zum Ende rechnen (Tests, Server bräuchte es nicht). */
export function chooseMove(pos: Position, opts: SearchOptions): number | null {
  const t = createThinker(pos, opts);
  while (!t.done) t.step();
  return t.best;
}

/**
 * Kurze Bewertung (mit Schlagabtausch) aus Sicht von `color` – z. B. damit der Bot
 * ein Remis-Angebot annimmt, wenn er schlechter steht.
 */
export function evaluateFor(posIn: Position, color: Color): number {
  const pos: Position = { ...posIn, board: posIn.board.slice(), kings: [posIn.kings[0], posIn.kings[1]] };
  const s = new Searcher(() => 0);
  const v = s.quiesce(pos, -INF, INF, 0);
  return pos.turn === color ? v : -v;
}

