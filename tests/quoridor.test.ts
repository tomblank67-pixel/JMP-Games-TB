/**
 * Logik-Tests für Quoridor (games/quoridor/server.ts + rules.ts).
 *
 *   npm test
 *
 * Schwerpunkte: Sprungregeln, Wand-Geometrie, Pfad-Regel (BFS), Zugreihenfolge, Sieg.
 */
import quoridor, { SKIP_AFTER_MS, type Move, type State, type View } from "../games/quoridor/server";
import {
  pathLength,
  pawnTargets,
  wallError,
  wallGeometryError,
  wallSet,
  type Pos,
  type Wall,
} from "../games/quoridor/rules";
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

/** Zielfelder sortiert als "x,y"-Liste (Reihenfolge egal) */
function targets(walls: Wall[], me: Pos, others: Pos[]): string[] {
  return pawnTargets(wallSet(walls), me, others)
    .map((t) => `${t.x},${t.y}`)
    .sort();
}

// ------------------------------------------------------------------ Harness

function makeMatch(playerCount = 2) {
  let clock = 1_000_000;
  let r = 0.1;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: () => (r = (r * 9301 + 0.49297) % 1),
    now: () => clock,
  };
  let state: State = structuredClone(quoridor.setup(ctx));
  state.turn = "p1"; // deterministisch für die Tests
  const m = {
    ctx,
    get state() {
      return state;
    },
    set(fn: (s: State) => void) {
      fn(state);
    },
    advance(ms: number) {
      clock += ms;
    },
    move(playerId: string, move: unknown): string | null {
      const err = quoridor.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(quoridor.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${playerId} abgelehnt: ${err}`);
    },
    bad(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (!err) throw new Error(`Zug ${JSON.stringify(move)} von ${playerId} hätte abgelehnt werden müssen`);
      return err;
    },
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(quoridor.getView(state, playerId, ctx)));
    },
    result: () => quoridor.getResult(state, ctx),
  };
  return m;
}

// ------------------------------------------------------------------ Bewegung & Sprünge

test("Normale Schritte, Rand begrenzt", () => {
  eq(targets([], { x: 4, y: 4 }, []), ["3,4", "4,3", "4,5", "5,4"]);
  eq(targets([], { x: 0, y: 8 }, []), ["0,7", "1,8"]);
});

test("Wände blockieren Schritte (beide Hälften einer Wand)", () => {
  // waagerechte Wand über (4,4)-(5,4), zwischen Zeile 3 und 4
  eq(targets([{ x: 4, y: 3, o: "h" }], { x: 4, y: 4 }, []), ["3,4", "4,5", "5,4"]);
  eq(targets([{ x: 3, y: 3, o: "h" }], { x: 4, y: 4 }, []), ["3,4", "4,5", "5,4"]);
  // senkrechte Wand rechts von (4,4)
  eq(targets([{ x: 4, y: 4, o: "v" }], { x: 4, y: 4 }, []), ["3,4", "4,3", "4,5"]);
  eq(targets([{ x: 4, y: 3, o: "v" }], { x: 4, y: 4 }, []), ["3,4", "4,3", "4,5"]);
  // Wand, die nicht angrenzt, stört nicht
  eq(targets([{ x: 5, y: 3, o: "h" }], { x: 4, y: 4 }, []), ["3,4", "4,3", "4,5", "5,4"]);
});

test("Gerader Sprung über den Gegner", () => {
  const t = pawnTargets(wallSet([]), { x: 4, y: 4 }, [{ x: 4, y: 3 }]);
  eq(t.map((p) => `${p.x},${p.y}`).sort(), ["3,4", "4,2", "4,5", "5,4"]);
  eq(t.find((p) => p.x === 4 && p.y === 2)?.kind, "jump");
});

test("Diagonal-Sprung, wenn hinter dem Gegner eine Wand ist", () => {
  // Gegner auf (4,3), Wand zwischen Zeile 2 und 3 über ihm
  eq(targets([{ x: 4, y: 2, o: "h" }], { x: 4, y: 4 }, [{ x: 4, y: 3 }]), ["3,3", "3,4", "4,5", "5,3", "5,4"]);
});

test("Diagonal-Sprung am Spielfeldrand", () => {
  // Gegner am oberen Rand (4,0), ich auf (4,1)
  eq(targets([], { x: 4, y: 1 }, [{ x: 4, y: 0 }]), ["3,0", "3,1", "4,2", "5,0", "5,1"]);
});

test("Diagonal nur dort, wo keine Wand neben dem Gegner ist", () => {
  // hinter Gegner Wand, links neben Gegner senkrechte Wand
  const walls: Wall[] = [
    { x: 4, y: 2, o: "h" },
    { x: 3, y: 2, o: "v" }, // zwischen Spalte 3 und 4, Zeilen 2–3
  ];
  eq(targets(walls, { x: 4, y: 4 }, [{ x: 4, y: 3 }]), ["3,4", "4,5", "5,3", "5,4"]);
});

test("Kein Sprung, wenn eine Wand zwischen den Figuren liegt", () => {
  eq(targets([{ x: 4, y: 3, o: "h" }], { x: 4, y: 4 }, [{ x: 4, y: 3 }]), ["3,4", "4,5", "5,4"]);
});

test("Hinter dem Gegner steht noch eine Figur → diagonal (4 Spieler)", () => {
  eq(targets([], { x: 4, y: 4 }, [{ x: 4, y: 3 }, { x: 4, y: 2 }]), ["3,3", "3,4", "4,5", "5,3", "5,4"]);
});

// ------------------------------------------------------------------ Wände & Pfade

test("Wand-Geometrie: Rand, doppelt, Kreuzung, Überlappung", () => {
  const w: Wall[] = [{ x: 3, y: 3, o: "h" }];
  assert(wallGeometryError([], { x: 8, y: 0, o: "h" }), "x=8 liegt außerhalb");
  assert(wallGeometryError(w, { x: 3, y: 3, o: "h" }), "doppelt");
  assert(wallGeometryError(w, { x: 3, y: 3, o: "v" }), "Kreuzung");
  assert(wallGeometryError(w, { x: 2, y: 3, o: "h" }), "Überlappung links");
  assert(wallGeometryError(w, { x: 4, y: 3, o: "h" }), "Überlappung rechts");
  eq(wallGeometryError(w, { x: 5, y: 3, o: "h" }), null, "angrenzend ok:");
  eq(wallGeometryError(w, { x: 2, y: 3, o: "v" }), null, "senkrecht daneben ok:");
  eq(wallGeometryError(w, { x: 4, y: 3, o: "v" }), null, "T-Stoß ok:");
  const v: Wall[] = [{ x: 3, y: 3, o: "v" }];
  assert(wallGeometryError(v, { x: 3, y: 2, o: "v" }), "Überlappung oben");
  assert(wallGeometryError(v, { x: 3, y: 4, o: "v" }), "Überlappung unten");
  eq(wallGeometryError(v, { x: 3, y: 5, o: "v" }), null);
});

test("Pfadlänge per BFS", () => {
  eq(pathLength(wallSet([]), { x: 4, y: 8 }, "S"), 8);
  eq(pathLength(wallSet([]), { x: 0, y: 4 }, "W"), 8);
  eq(pathLength(wallSet([{ x: 4, y: 7, o: "h" }]), { x: 4, y: 8 }, "S"), 9);
});

test("Wand, die den Weg komplett versperrt, ist verboten", () => {
  // Zeile 0/1 über Spalten 0–7 dicht, Spalte 8 nur noch über (8,1) erreichbar
  const walls: Wall[] = [
    ...[0, 2, 4, 6].map((x) => ({ x, y: 0, o: "h" as const })),
    { x: 7, y: 1, o: "h" }, // unter (7,1),(8,1)
  ];
  const runners = [{ pos: { x: 4, y: 8 }, side: "S" as const }];
  eq(pathLength(wallSet(walls), runners[0].pos, "S") > 0, true, "noch offen:");
  // letzte Lücke: zwischen (7,1) und (8,1) bzw. (7,0) und (8,0)
  eq(wallError(walls, runners, { x: 7, y: 0, o: "v" }), "Die Wand würde einen Weg komplett versperren");
  // gleiche Wand ist ok, solange der Gegner (Norden) nicht betroffen und S schon oben ist
  eq(wallError(walls, [{ pos: { x: 8, y: 0 }, side: "S" }], { x: 7, y: 0, o: "v" }), null);
});

test("Einsperren einer Figur wird verhindert (Box-Szenario)", () => {
  // Figur S auf (0,8) unten links. Wände: waagerecht über (0,7)-(1,7), senkrecht rechts von (1,7)-(1,8)
  const walls: Wall[] = [
    { x: 0, y: 6, o: "h" },
    { x: 1, y: 7, o: "v" },
  ];
  const runners = [{ pos: { x: 0, y: 8 }, side: "S" as const }];
  eq(wallError(walls.slice(0, 1), runners, walls[1]), "Die Wand würde einen Weg komplett versperren");
  // die andere Figur ist ebenfalls geschützt
  const runners2 = [
    { pos: { x: 4, y: 0 }, side: "N" as const },
    { pos: { x: 0, y: 8 }, side: "S" as const },
  ];
  assert(wallError(walls.slice(0, 1), runners2, walls[1]));
});

// ------------------------------------------------------------------ Partie über den Server

test("Aufbau: 2 Spieler, Startpositionen, 10 Wände", () => {
  const m = makeMatch(2);
  eq(m.state.pawns.p1, { x: 4, y: 8 });
  eq(m.state.pawns.p2, { x: 4, y: 0 });
  eq(m.state.wallsLeft, { p1: 10, p2: 10 });
  eq(m.view("p1").distance, { p1: 8, p2: 8 });
});

test("Aufbau: 4 Spieler, alle vier Seiten, 5 Wände", () => {
  const m = makeMatch(4);
  eq(m.state.sides, { p1: "S", p2: "W", p3: "N", p4: "E" });
  eq(m.state.pawns.p2, { x: 0, y: 4 });
  eq(m.state.pawns.p4, { x: 8, y: 4 });
  eq(m.state.wallsLeft.p3, 5);
});

test("Zugreihenfolge und „nicht dran“", () => {
  const m = makeMatch(2);
  m.bad("p2", { type: "pawn", x: 4, y: 1 });
  m.ok("p1", { type: "pawn", x: 4, y: 7 });
  eq(m.state.turn, "p2");
  m.bad("p1", { type: "pawn", x: 4, y: 6 });
  m.ok("p2", { type: "wall", x: 3, y: 6, o: "h" }); // zwischen Zeile 6 und 7
  eq(m.state.wallsLeft.p2, 9);
  eq(m.state.turn, "p1");
  // Wand blockiert jetzt den Weg nach oben
  eq(m.bad("p1", { type: "pawn", x: 4, y: 6 }), "Dorthin kannst du nicht ziehen");
});

test("Formprüfung: Unsinn wird abgelehnt", () => {
  const m = makeMatch(2);
  for (const bad of [
    null,
    "x",
    { type: "pawn" },
    { type: "pawn", x: 4.5, y: 7 },
    { type: "pawn", x: -1, y: 7 },
    { type: "wall", x: 8, y: 0, o: "h" },
    { type: "wall", x: 0, y: 0, o: "d" },
    { type: "teleport" },
    { type: "pawn", x: 4, y: 5 }, // zwei Felder ohne Sprung
  ]) {
    m.bad("p1", bad);
  }
});

test("Kreuzende Wand wird serverseitig abgelehnt", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "wall", x: 2, y: 2, o: "v" });
  eq(m.bad("p2", { type: "wall", x: 2, y: 2, o: "h" }), "Wände dürfen sich nicht kreuzen");
});

test("Blockierende Wand wird serverseitig abgelehnt", () => {
  const m = makeMatch(2);
  m.set((s) => {
    s.pawns.p1 = { x: 0, y: 8 };
    s.walls.push({ x: 0, y: 6, o: "h", by: "p2" });
  });
  eq(m.bad("p1", { type: "wall", x: 1, y: 7, o: "v" }), "Die Wand würde einen Weg komplett versperren");
});

test("Keine Wände mehr → Wand abgelehnt", () => {
  const m = makeMatch(2);
  m.set((s) => (s.wallsLeft.p1 = 0));
  eq(m.bad("p1", { type: "wall", x: 0, y: 0, o: "h" }), "Du hast keine Wände mehr");
});

test("Sprung über den Server und Sieg auf der Zielreihe", () => {
  const m = makeMatch(2);
  m.set((s) => {
    s.pawns.p1 = { x: 4, y: 2 };
    s.pawns.p2 = { x: 4, y: 1 };
  });
  m.ok("p1", { type: "pawn", x: 4, y: 0 }); // Sprung direkt ins Ziel
  eq(m.state.winner, "p1");
  eq(m.state.lastMove && m.state.lastMove.kind === "pawn" && m.state.lastMove.jump, true);
  const r = m.result();
  assert(r && r.winners[0] === "p1", "p1 gewinnt");
  m.bad("p2", { type: "pawn", x: 4, y: 2 });
});

test("Aufgeben: 2 Spieler → anderer gewinnt", () => {
  const m = makeMatch(2);
  m.ok("p2", { type: "resign" });
  eq(m.state.winner, "p1");
  assert(m.result()?.message?.includes("aufgegeben"));
});

test("Aufgeben: 3 Spieler → Figur verschwindet, Spiel läuft weiter", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "resign" });
  eq(m.state.winner, null);
  eq(m.state.turn, "p2");
  eq(Object.keys(m.view("p2").pawns).sort(), ["p2", "p3"]);
  m.ok("p2", { type: "pawn", x: 1, y: 4 });
  eq(m.state.turn, "p3");
  m.ok("p3", { type: "pawn", x: 4, y: 1 });
  eq(m.state.turn, "p2", "p1 wird übersprungen:");
});

test("Überspringen erst nach Wartezeit", () => {
  const m = makeMatch(2);
  m.bad("p2", { type: "skip" });
  m.advance(SKIP_AFTER_MS);
  m.bad("p1", { type: "skip" });
  m.ok("p2", { type: "skip" });
  eq(m.state.turn, "p2");
});

test("Zustand ist JSON-/structured-clone-fähig", () => {
  const m = makeMatch(4);
  m.ok("p1", { type: "wall", x: 3, y: 3, o: "v" });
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
