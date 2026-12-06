/**
 * Logik-Tests für „Schiffe versenken“ (games/schiffe/server.ts + rules.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness unten bildet nach, was src/room.ts mit einem Spiel macht
 * (validateMove → applyMove → getResult, Zustand per structured clone gespeichert).
 */
import schiffe, { randomFleet, type Move, type State, type View } from "../games/schiffe/server";
import { FLEET, RULES, SIZE, cellsOf, coord, fleetComplete, placementError, type PlacedShip } from "../games/schiffe/rules";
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

// ------------------------------------------------------------------ Harness

/** Deterministischer Zufall (mulberry32) */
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

function makeMatch(playerCount = 2, seed = 1) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(seed),
    now: () => clock,
  };
  let state: State = structuredClone(schiffe.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
    },
    /** Zug wie im GameRoom: prüfen, ausführen, Zustand „speichern“. Liefert den Fehler oder null. */
    move(playerId: string, move: unknown): string | null {
      const err = schiffe.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(schiffe.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${playerId} abgelehnt: ${err}`);
    },
    view(playerId: string): View {
      // Durch JSON wie über das Netz
      return JSON.parse(JSON.stringify(schiffe.getView(state, playerId, ctx)));
    },
    result: () => schiffe.getResult(state, ctx),
  };
  return m;
}

/** Feste Aufstellung (berührungsfrei): Zeilen 0, 2, 4, 6, 8 jeweils ab x=0, horizontal. */
const FIXED: PlacedShip[] = FLEET.map((s, i) => ({ id: s.id, x: 0, y: i * 2, o: "h" }));

function placeFixed(m: ReturnType<typeof makeMatch>, playerId: string) {
  for (const s of FIXED) m.ok(playerId, { type: "place", shipId: s.id, x: s.x, y: s.y, o: s.o });
}

function startBattle(m: ReturnType<typeof makeMatch>) {
  placeFixed(m, "p1");
  placeFixed(m, "p2");
  m.ok("p1", { type: "ready", ready: true });
  m.ok("p2", { type: "ready", ready: true });
  eq(m.state.phase, "battle");
}

const allShipCells = (ships: PlacedShip[]) => ships.flatMap((s) => cellsOf(s)!);

// ------------------------------------------------------------------ Regeln / Geometrie

test("cellsOf: horizontal, vertikal und Rand", () => {
  eq(cellsOf({ id: "zerstoerer", x: 8, y: 0, o: "h" }), [8, 9]);
  eq(cellsOf({ id: "zerstoerer", x: 9, y: 0, o: "h" }), null);
  eq(cellsOf({ id: "kreuzer", x: 0, y: 7, o: "v" }), [70, 80, 90]);
  eq(cellsOf({ id: "kreuzer", x: 0, y: 8, o: "v" }), null);
  eq(cellsOf({ id: "gibtsnicht", x: 0, y: 0, o: "h" }), null);
  eq(coord(0), "A1");
  eq(coord(99), "J10");
  eq(coord(16), "G2");
});

test("placementError: Überlappen und Berühren verboten, Verschieben erlaubt", () => {
  const a: PlacedShip = { id: "traeger", x: 0, y: 0, o: "h" };
  assert(placementError([a], { id: "kreuzer", x: 2, y: 0, o: "v" }), "Überlappung muss scheitern");
  if (!RULES.allowTouching) {
    assert(placementError([a], { id: "kreuzer", x: 0, y: 1, o: "h" }), "Seitlich berühren muss scheitern");
    assert(placementError([a], { id: "kreuzer", x: 5, y: 1, o: "h" }), "Diagonal berühren muss scheitern");
  }
  eq(placementError([a], { id: "kreuzer", x: 0, y: 2, o: "h" }), null);
  eq(placementError([a], { id: "traeger", x: 1, y: 0, o: "h" }), null, "gleiches Schiff verschieben:");
  assert(placementError([], { id: "traeger", x: 6, y: 0, o: "h" }), "Rand muss scheitern");
});

test("randomFleet: immer vollständig und regelkonform", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const ships = randomFleet(seeded(seed));
    assert(fleetComplete(ships), `Seed ${seed} liefert ungültige Flotte`);
    eq(new Set(allShipCells(ships)).size, FLEET.reduce((n, s) => n + s.size, 0));
  }
});

// ------------------------------------------------------------------ Platzierung

test("Platzieren: Form wird geprüft", () => {
  const m = makeMatch();
  for (const bad of [
    null,
    "fire",
    { type: "place" },
    { type: "place", shipId: "traeger", x: -1, y: 0, o: "h" },
    { type: "place", shipId: "traeger", x: 1.5, y: 0, o: "h" },
    { type: "place", shipId: "traeger", x: "1", y: 0, o: "h" },
    { type: "place", shipId: "traeger", x: 0, y: 0, o: "d" },
    { type: "place", shipId: "yacht", x: 0, y: 0, o: "h" },
    { type: "place", shipId: "traeger", x: 6, y: 0, o: "h" },
    { type: "fire", cell: 0 },
    { type: "ready", ready: "ja" },
    { type: "explode" },
  ]) {
    assert(m.move("p1", bad), `Zug ${JSON.stringify(bad)} hätte abgelehnt werden müssen`);
  }
});

test("Platzieren: Verschieben, Entfernen, Zurücksetzen, Zufall", () => {
  const m = makeMatch();
  m.ok("p1", { type: "place", shipId: "traeger", x: 0, y: 0, o: "h" });
  m.ok("p1", { type: "place", shipId: "traeger", x: 0, y: 0, o: "v" });
  eq(m.view("p1").boards.p1.ships, [{ id: "traeger", x: 0, y: 0, o: "v" }]);
  assert(m.move("p1", { type: "place", shipId: "zerstoerer", x: 1, y: 2, o: "h" }), "berührt den Träger");
  m.ok("p1", { type: "remove", shipId: "traeger" });
  eq(m.view("p1").boards.p1.ships.length, 0);
  m.ok("p1", { type: "random" });
  assert(fleetComplete(m.view("p1").boards.p1.ships));
  m.ok("p1", { type: "reset" });
  eq(m.view("p1").boards.p1.ships.length, 0);
});

test("Bereit nur mit kompletter Flotte; bereit = gesperrt; Kampf erst wenn beide bereit", () => {
  const m = makeMatch();
  assert(m.move("p1", { type: "ready", ready: true }), "leere Flotte darf nicht bereit sein");
  placeFixed(m, "p1");
  m.ok("p1", { type: "ready", ready: true });
  assert(m.move("p1", { type: "place", shipId: "traeger", x: 0, y: 9, o: "h" }), "nach Bereit gesperrt");
  assert(m.move("p1", { type: "random" }), "nach Bereit gesperrt");
  eq(m.state.phase, "placement");
  eq(m.view("p2").boards.p1.ready, true, "Gegner sieht Bereit-Status:");
  m.ok("p1", { type: "ready", ready: false });
  m.ok("p1", { type: "ready", ready: true });
  m.ok("p2", { type: "random" });
  assert(m.move("p2", { type: "fire", cell: 0 }), "Schießen vor Kampfbeginn verboten");
  m.ok("p2", { type: "ready", ready: true });
  eq(m.state.phase, "battle");
  assert(m.state.turn === "p1" || m.state.turn === "p2");
  assert(m.move("p1", { type: "ready", ready: false }), "Im Kampf nicht mehr zurücknehmbar");
});

// ------------------------------------------------------------------ Kampf

test("Zugreihenfolge: nur wer dran ist, abwechselnd, kein Feld doppelt", () => {
  const m = makeMatch();
  startBattle(m);
  const first = m.state.turn!;
  const second = first === "p1" ? "p2" : "p1";
  eq(m.move(second, { type: "fire", cell: 99 }), "Du bist nicht dran");
  m.ok(first, { type: "fire", cell: 99 }); // Wasser (FIXED hat dort kein Schiff)
  eq(m.state.turn, second);
  assert(m.move(first, { type: "fire", cell: 98 }), "nicht zweimal hintereinander");
  m.ok(second, { type: "fire", cell: 99 });
  eq(m.state.turn, first);
  assert(m.move(first, { type: "fire", cell: 99 })?.includes("schon"), "Feld doppelt beschossen");
  for (const bad of [-1, 100, 3.3, "5", null]) assert(m.move(first, { type: "fire", cell: bad }), `Feld ${bad}`);
});

test("Treffer, Versenkt und Sieg werden erkannt", () => {
  const m = makeMatch();
  startBattle(m);
  const a = m.state.turn!;
  const b = a === "p1" ? "p2" : "p1";
  const targets = allShipCells(FIXED);
  const water = Array.from({ length: SIZE * SIZE }, (_, i) => i).filter((c) => !targets.includes(c));

  // a schießt auf den Zerstörer (Zeile 8: Felder 80, 81)
  m.ok(a, { type: "fire", cell: 80 });
  eq(m.state.lastShot?.result, "hit");
  eq(m.state.lastShot?.shipId, null, "Treffer verrät den Schiffstyp nicht:");
  m.ok(b, { type: "fire", cell: water[0] });
  eq(m.state.lastShot?.result, "miss");
  m.ok(a, { type: "fire", cell: 81 });
  eq(m.state.lastShot?.result, "sunk");
  eq(m.state.lastShot?.shipId, "zerstoerer");
  eq(m.view(a).boards[b].sunk, ["zerstoerer"]);
  eq(m.view(a).boards[b].ships, [{ id: "zerstoerer", x: 0, y: 8, o: "h" }], "Versenktes Schiff wird aufgedeckt:");

  // Rest versenken, b schießt immer ins Wasser
  let w = 1;
  for (const cell of targets.filter((c) => c !== 80 && c !== 81)) {
    m.ok(b, { type: "fire", cell: water[w++] });
    m.ok(a, { type: "fire", cell });
  }
  eq(m.state.phase, "over");
  const res = m.result();
  eq(res?.winners, [a]);
  const st = m.view(a).stats;
  eq(st[a].shots, targets.length);
  eq(st[a].hits, targets.length);
  eq(st[a].sunk, FLEET.length);
  eq(st[b].shipsLeft, 0);
  eq(st[a].shipsLeft, FLEET.length);
  assert(m.move(a, { type: "fire", cell: 99 }), "nach Spielende keine Züge");
});

test("Aufgeben beendet die Partie zugunsten des Gegners", () => {
  const m = makeMatch();
  m.ok("p2", { type: "resign" });
  eq(m.result()?.winners, ["p1"]);
  assert(m.result()?.message?.includes("aufgegeben"));
});

test("Zug-Timer: Übernehmen erst nach Ablauf und nur durch den Wartenden", () => {
  const m = makeMatch();
  startBattle(m);
  const a = m.state.turn!;
  const b = a === "p1" ? "p2" : "p1";
  assert(m.move(b, { type: "claimTurn" }), "zu früh");
  assert(m.view(b).turnRemainingMs > 0);
  m.advance(RULES.turnLimitMs + 1);
  eq(m.view(b).turnRemainingMs, 0);
  assert(m.move(a, { type: "claimTurn" }), "wer dran ist, kann nicht übernehmen");
  m.ok(b, { type: "claimTurn" });
  eq(m.state.turn, b);
  eq(m.view(a).turnRemainingMs, RULES.turnLimitMs);
});

// ------------------------------------------------------------------ Anti-Cheat / Sichtbarkeit

test("Sicht: gegnerische Schiffe bleiben geheim, bis sie versenkt sind", () => {
  const m = makeMatch();
  m.ok("p1", { type: "random" });
  m.ok("p2", { type: "random" });
  const secret = JSON.stringify(m.state.sides.p2.ships);
  const v1 = m.view("p1");
  eq(v1.boards.p2.ships, [], "Placement:");
  assert(!JSON.stringify(v1).includes(secret), "Gegnerische Aufstellung im View von p1!");
  assert(fleetComplete(v1.boards.p1.ships), "Eigene Schiffe sichtbar");

  m.ok("p1", { type: "ready", ready: true });
  m.ok("p2", { type: "ready", ready: true });
  // Ein Treffer auf ein Schiff verrät weder Schiff noch Lage
  const p2ships = m.state.sides.p2.ships;
  const shooter = m.state.turn!;
  if (shooter === "p2") m.ok("p2", { type: "fire", cell: 0 });
  const big = p2ships.find((s) => s.id === "traeger")!;
  m.ok("p1", { type: "fire", cell: cellsOf(big)![0] });
  const v = m.view("p1");
  eq(v.boards.p2.ships, []);
  eq(v.boards.p2.sunk, []);
  eq(v.boards.p2.shots, [{ cell: cellsOf(big)![0], hit: true }]);
  // Kein Schiff des Gegners steckt irgendwo im View
  const json = JSON.stringify(v);
  for (const s of p2ships) assert(!json.includes(JSON.stringify(s)), `Schiff ${s.id} geleakt`);
});

test("Sicht: Zuschauer sehen keine einzige ungetroffene Schiffsposition", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "random" });
  m.ok("p2", { type: "random" });
  const spec = m.view("p3");
  eq(spec.role, "spectator");
  eq(spec.opponent, null);
  eq(spec.boards.p1.ships, []);
  eq(spec.boards.p2.ships, []);
  assert(m.move("p3", { type: "random" }), "Zuschauer dürfen nicht ziehen");
  assert(m.move("p3", { type: "resign" }), "Zuschauer dürfen nicht aufgeben");
  eq(m.state.fighters, ["p1", "p2"]);
});

test("Sicht: Am Ende wird die gegnerische Flotte aufgedeckt", () => {
  const m = makeMatch();
  m.ok("p1", { type: "random" });
  m.ok("p2", { type: "random" });
  m.ok("p1", { type: "resign" });
  eq(m.view("p1").boards.p2.ships.length, FLEET.length);
});

test("Zustand ist JSON-/structured-clone-fähig", () => {
  const m = makeMatch();
  startBattle(m);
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
