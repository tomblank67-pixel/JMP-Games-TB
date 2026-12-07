/**
 * Logik-Tests für „Schach“ (games/schach/engine.ts, bot.ts, server.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Perft-Zahlen (Anzahl Stellungen nach n Halbzügen) sind Referenzwerte aus der
 * Schachprogrammierung – stimmen sie, ist die Zuggenerierung inkl. Rochade, en passant
 * und Umwandlung korrekt.
 */
import schach, { type Move, type State, type View } from "../games/schach/server";
import {
  START_FEN,
  fromFen,
  genPseudo,
  isAttacked,
  makeMove,
  moveToUci,
  newGame,
  playUci,
  replay,
  toFen,
  unmakeMove,
  type Color,
  type Position,
} from "../games/schach/engine";
import { chooseMove, evaluateFor } from "../games/schach/bot";
import type { GameContext } from "../games/types";

// ------------------------------------------------------------------ Mini-Testrunner

const tests: { name: string; fn: () => void }[] = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });

function assert(cond: unknown, msg = "Bedingung nicht erfüllt"): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(actual: T, expected: T, msg = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg} erwartet ${e}, bekommen ${a}`);
}

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function perft(pos: Position, d: number): number {
  if (d === 0) return 1;
  let n = 0;
  const us = pos.turn;
  for (const m of genPseudo(pos)) {
    const u = makeMove(pos, m);
    if (!isAttacked(pos, pos.kings[us], (us ^ 1) as Color)) n += perft(pos, d - 1);
    unmakeMove(pos, u);
  }
  return n;
}

/** Bildet nach, was src/room.ts mit einem Spiel macht (inkl. structured clone). */
function makeMatch(playerCount = 2, opts: { seed?: number; carry?: unknown } = {}) {
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => 1_000_000,
    hostId: "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(schach.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    try(player: string, move: unknown): string | null {
      const err = schach.validateMove(state, player, move, ctx);
      if (err) return err;
      state = structuredClone(schach.applyMove(state, player, move as Move, ctx));
      return null;
    },
    ok(player: string, move: unknown) {
      const err = m.try(player, move);
      if (err) throw new Error(`Zug abgelehnt: ${JSON.stringify(move)} → ${err}`);
    },
    fail(player: string, move: unknown, contains?: string) {
      const err = m.try(player, move);
      assert(err, `Zug hätte abgelehnt werden müssen: ${JSON.stringify(move)}`);
      if (contains) assert(err.includes(contains), `Fehlertext „${err}“ enthält nicht „${contains}“`);
    },
    view(player: string): View {
      return schach.getView(state, player, ctx);
    },
    result() {
      return schach.getResult(state, ctx);
    },
    /** Zug für die Seite am Zug (ply automatisch) */
    play(player: string, uci: string, type: "move" | "bot" = "move") {
      m.ok(player, { type, uci, ply: state.moves.length });
    },
  };
  return m;
}

const begin = (mode: string, extra: Record<string, unknown> = {}) => ({
  type: "begin",
  mode,
  level: "medium",
  color: "w",
  opponent: null,
  ...extra,
});

// ------------------------------------------------------------------ Engine

test("Perft: Startstellung Tiefe 3 = 8902", () => eq(perft(fromFen(START_FEN), 3), 8902));
test("Perft: „Kiwipete“ (Rochaden, e.p.) Tiefe 3 = 97862", () =>
  eq(perft(fromFen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1"), 3), 97862));
test("Perft: Endspiel mit e.p.-Fesselung Tiefe 4 = 43238", () =>
  eq(perft(fromFen("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1"), 4), 43238));
test("Perft: Umwandlungen Tiefe 3 = 9467", () =>
  eq(perft(fromFen("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1"), 3), 9467));
test("Perft: Stellung 5 Tiefe 3 = 62379", () =>
  eq(perft(fromFen("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8"), 3), 62379));

test("FEN hin und zurück", () => {
  const fen = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";
  eq(toFen(fromFen(fen)), fen);
});

test("Narrenmatt wird als Matt erkannt, Notation deutsch", () => {
  const g = replay(["f2f3", "e7e5", "g2g4", "d8h4"]);
  eq(g.outcome, "checkmate");
  eq(g.winner, 1);
  eq(g.records.map((r) => r.san), ["f3", "e5", "g4", "Dh4#"]);
});

test("Rochade: kurz und lang, nicht durch angegriffene Felder", () => {
  const g = newGame("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  assert(playUci(g, "e1g1") === null, "kurze Rochade");
  eq(g.records[0].san, "0-0");
  assert(g.records[0].castle);
  assert(playUci(g, "e8c8") === null, "lange Rochade");
  eq(g.records[1].san, "0-0-0");
  // Läufer greift f1 an → keine kurze Rochade
  const g2 = newGame("4k3/8/8/8/8/8/6b1/R3K2R w KQ - 0 1");
  assert(playUci(g2, "e1g1") !== null, "Rochade durch Schach");
  // König hat sich bewegt → Rechte weg
  const g3 = newGame("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  playUci(g3, "e1e2");
  playUci(g3, "e8e7");
  playUci(g3, "e2e1");
  playUci(g3, "e7e8");
  assert(playUci(g3, "e1g1") !== null, "Rochade nach Königszug");
});

test("En passant inkl. Notation", () => {
  const g = replay(["e2e4", "a7a6", "e4e5", "d7d5", "e5d6"]);
  const r = g.records[4];
  assert(r.ep, "e.p.-Flag");
  eq(r.san, "exd6");
  eq(r.captured, 9, "schwarzer Bauer geschlagen");
  eq(g.pos.board[0x43], 0, "d5 ist leer");
});

test("Bauernumwandlung in alle vier Figuren", () => {
  for (const p of ["q", "r", "b", "n"]) {
    const g = newGame("8/P6k/8/8/8/8/8/K7 w - - 0 1");
    assert(playUci(g, `a7a8${p}`) === null, p);
  }
  const g = newGame("8/P6k/8/8/8/8/8/K7 w - - 0 1");
  assert(playUci(g, "a7a8") !== null, "ohne Figur nicht erlaubt");
  playUci(g, "a7a8q");
  eq(g.records[0].san, "a8=D");
});

test("Patt, zu wenig Material, Wiederholung", () => {
  const patt = newGame("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  eq(patt.outcome, "stalemate");
  const kk = newGame("8/8/4k3/8/8/3K4/8/8 w - - 0 1");
  eq(kk.outcome, "insufficient");
  const kb = newGame("8/8/4k3/8/8/3KB3/8/8 w - - 0 1");
  eq(kb.outcome, "insufficient");
  const rep = replay(["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8"]);
  eq(rep.outcome, "repetition");
});

test("Mehrdeutige Züge werden eindeutig notiert", () => {
  const g = newGame("k7/8/8/8/8/8/8/R4RK1 w - - 0 1");
  playUci(g, "a1d1");
  eq(g.records[0].san, "Tad1");
});

// ------------------------------------------------------------------ Bot

test("Bot findet Matt in 1 und schlägt eine hängende Dame", () => {
  const now = () => performance.now();
  const mate = fromFen("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4");
  eq(moveToUci(chooseMove(mate, { level: "medium", random: seeded(3), now })!), "h5f7");
  const queen = fromFen("rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3");
  for (const level of ["medium", "hard"] as const) {
    eq(moveToUci(chooseMove(queen, { level, random: seeded(5), now, budgetMs: 400 })!), "f3h4", level);
  }
});

test("Bot liefert immer einen legalen Zug (Zufallspartie)", () => {
  const g = newGame();
  const random = seeded(9);
  for (let i = 0; i < 40 && !g.outcome; i++) {
    const m = chooseMove(g.pos, { level: "easy", random, now: () => 0 });
    assert(m !== null);
    eq(playUci(g, moveToUci(m)), null);
  }
});

test("Bewertung: Mehr Material = besser", () => {
  const pos = fromFen("4k3/8/8/8/8/8/8/3QK3 w - - 0 1");
  assert(evaluateFor(pos, 0) > 500 && evaluateFor(pos, 1) < -500);
});

// ------------------------------------------------------------------ Server: Modus-Auswahl

test("Setup: Auswahl-Phase, nur der Host darf starten", () => {
  const m = makeMatch(3);
  eq(m.state.stage, "config");
  eq(m.view("p1").canConfigure, true);
  eq(m.view("p2").canConfigure, false);
  eq(m.view("p1").config.mode, "online");
  m.fail("p2", begin("bot"), "Host");
  m.fail("p1", begin("online"), "Gegner");
  m.fail("p1", begin("online", { opponent: "p1" }), "Gegner");
  m.fail("p1", begin("party"), "Ungültig");
  m.fail("p1", { type: "move", uci: "e2e4", ply: 0 }, "noch nicht");
});

test("Allein im Raum: Standard ist der Bot", () => {
  const m = makeMatch(1);
  eq(m.view("p1").config.mode, "bot");
});

// ------------------------------------------------------------------ Server: Online

test("Online: Farben, Zugrecht, Zuschauer, veraltete Züge", () => {
  const m = makeMatch(3);
  m.ok("p1", begin("online", { opponent: "p3", color: "b" }));
  eq([m.state.white, m.state.black], ["p3", "p1"]);
  eq(m.view("p1").myColors, ["b"]);
  eq(m.view("p2").myColors, [], "Zuschauer");
  m.fail("p1", { type: "move", uci: "e2e4", ply: 0 }, "nicht am Zug");
  m.fail("p2", { type: "move", uci: "e2e4", ply: 0 }, "zu");
  m.fail("p3", { type: "move", uci: "e2e5", ply: 0 }, "nicht erlaubt");
  m.fail("p3", { type: "move", uci: "e2e4", ply: 3 }, "geändert");
  m.fail("p3", { type: "bot", uci: "e2e4", ply: 0 }, "Bot");
  m.fail("p3", { type: "move", uci: 42, ply: 0 });
  m.play("p3", "e2e4");
  m.play("p1", "e7e5");
  eq(m.view("p2").moves, ["e2e4", "e7e5"]);
});

test("Online: Remis-Angebot annehmen", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("online", { opponent: "p2" }));
  m.fail("p1", { type: "draw" }, "ersten Zug");
  m.play("p1", "e2e4");
  m.play("p2", "e7e5");
  m.ok("p1", { type: "draw" });
  eq(m.view("p2").offer, { kind: "draw", by: "p1" });
  m.fail("p1", { type: "answer", accept: true }, "eigenes");
  m.ok("p2", { type: "answer", accept: true });
  const r = m.result()!;
  eq(r.winners, []);
  eq(r.title, "🤝 Remis");
});

test("Online: Ablehnen meldet es dem Anbietenden, ein Zug löscht das Angebot", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("online", { opponent: "p2" }));
  m.play("p1", "e2e4");
  m.play("p2", "e7e5");
  m.ok("p1", { type: "draw" });
  m.ok("p2", { type: "answer", accept: false });
  eq(m.view("p1").notice?.text, "Remis abgelehnt");
  eq(m.view("p2").notice, null, "nur für den Anbietenden");
  m.ok("p1", { type: "draw" });
  m.play("p1", "g1f3");
  eq(m.state.offer, null);
});

test("Online: Zurücknahme nur mit Zustimmung (1 bzw. 2 Halbzüge)", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("online", { opponent: "p2" }));
  m.fail("p1", { type: "undo" }, "noch keinen Zug");
  m.play("p1", "e2e4");
  m.ok("p1", { type: "undo" });
  m.ok("p2", { type: "answer", accept: true });
  eq(m.state.moves, []);
  m.play("p1", "d2d4");
  m.play("p2", "d7d5");
  // Weiß ist wieder dran und will seinen letzten Zug zurück → 2 Halbzüge
  m.ok("p1", { type: "undo" });
  m.ok("p2", { type: "answer", accept: true });
  eq(m.state.moves, []);
  eq(m.state.fens.length, 1);
});

test("Online: Matt beendet die Partie mit Gewinner", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("online", { opponent: "p2", color: "b" }));
  m.play("p2", "f2f3");
  m.play("p1", "e7e5");
  m.play("p2", "g2g4");
  m.play("p1", "d8h4");
  eq(m.state.stage, "over");
  const r = m.result()!;
  eq(r.winners, ["p1"]);
  assert(r.message!.includes("Schachmatt"));
  m.fail("p2", { type: "resign" }, "vorbei");
});

test("Online: Aufgeben", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("online", { opponent: "p2" }));
  m.ok("p2", { type: "resign" });
  eq(m.result()!.winners, ["p1"]);
  assert(m.result()!.message!.includes("Spieler2 gibt auf"));
});

// ------------------------------------------------------------------ Server: Ein Handy

test("Ein Handy: ein Spieler zieht beide Farben, Zurück = 1 Halbzug", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("local"));
  eq(m.view("p1").myColors, ["w", "b"]);
  eq(m.view("p2").myColors, []);
  m.play("p1", "e2e4");
  m.play("p1", "e7e5");
  m.ok("p1", { type: "undo" });
  eq(m.state.moves, ["e2e4"]);
  m.ok("p1", { type: "resign" }); // Schwarz ist am Zug und gibt auf
  const r = m.result()!;
  eq(r.title, "♔ Weiß gewinnt");
  eq(r.winners, []);
});

test("Ein Handy: Remis sofort", () => {
  const m = makeMatch(1);
  m.ok("p1", begin("local"));
  m.play("p1", "e2e4");
  m.play("p1", "e7e5");
  m.ok("p1", { type: "draw" });
  eq(m.state.end, { reason: "agreement", winner: null });
});

// ------------------------------------------------------------------ Server: Bot

test("Bot: Mensch schickt Bot-Züge, Zurück nimmt Bot-Antwort + eigenen Zug", () => {
  const m = makeMatch(1);
  m.ok("p1", begin("bot", { color: "w", level: "hard" }));
  eq([m.state.white, m.state.black], ["p1", null]);
  eq(m.view("p1").botDriver, true);
  m.fail("p1", { type: "bot", uci: "e2e4", ply: 0 }, "selbst");
  m.play("p1", "e2e4");
  m.fail("p1", { type: "move", uci: "e7e5", ply: 1 }, "nicht am Zug");
  m.play("p1", "e7e5", "bot");
  m.play("p1", "g1f3");
  m.play("p1", "b8c6", "bot");
  m.ok("p1", { type: "undo" });
  eq(m.state.moves, ["e2e4", "e7e5"]);
});

test("Bot als Weiß: Zurück, auch wenn der Bot noch nicht geantwortet hat", () => {
  const m = makeMatch(1);
  m.ok("p1", begin("bot", { color: "b" }));
  m.fail("p1", { type: "undo" }, "noch keinen Zug");
  m.play("p1", "e2e4", "bot");
  m.play("p1", "e7e5");
  m.ok("p1", { type: "undo" });
  eq(m.state.moves, ["e2e4"]);
  m.play("p1", "c7c5");
  m.play("p1", "g1f3", "bot");
  m.ok("p1", { type: "undo" });
  eq(m.state.moves, ["e2e4"]);
});

test("Bot: Sieg des Bots ist kein Remis, Remis-Angebot bei Gleichstand abgelehnt", () => {
  const m = makeMatch(1);
  m.ok("p1", begin("bot", { color: "w" }));
  m.play("p1", "e2e4");
  m.play("p1", "e7e5", "bot");
  m.ok("p1", { type: "draw" });
  eq(m.state.stage, "play");
  assert(m.view("p1").notice?.text.includes("lehnt ab"));
  m.ok("p1", { type: "resign" });
  const r = m.result()!;
  eq(r.title, "🤖 Der Bot gewinnt");
  eq(r.winners, []);
});

test("Nochmal spielen: Einstellungen bleiben", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("bot", { level: "hard", color: "b" }));
  const carry = schach.carryOver!(m.state);
  const m2 = makeMatch(2, { carry });
  eq(m2.view("p1").config, { mode: "bot", level: "hard", color: "b", opponent: "p2" });
  // Ungültiger Übertrag → Standard
  eq(makeMatch(2, { carry: { mode: "x" } }).view("p1").config.mode, "online");
});

test("Zustand bleibt JSON-artig", () => {
  const m = makeMatch(2);
  m.ok("p1", begin("online", { opponent: "p2" }));
  m.play("p1", "e2e4");
  eq(JSON.parse(JSON.stringify(m.state)), m.state);
});

// ------------------------------------------------------------------ Ausführen

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`✔ ${t.name}`);
  } catch (e) {
    failed++;
    console.log(`✘ ${t.name}\n    ${(e as Error).message}`);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} Tests bestanden`);
if (failed) throw new Error(`${failed} Test(s) fehlgeschlagen`);
