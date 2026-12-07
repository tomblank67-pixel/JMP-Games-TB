/**
 * Logik-Tests für „Letzte Karte“ (games/letzte-karte/server.ts + rules.ts).
 *
 *   npm test
 *
 * Mini-Harness wie in schiffe.test.ts: validateMove → applyMove → getResult,
 * Zustand nach jedem Zug per structured clone „gespeichert“.
 */
import game, { type Move, type State, type View } from "../games/letzte-karte/server";
import { CAUGHT_PENALTY, EXTRAS, HAND_SIZE, buildDeck, isNumber, type Card, type Kind } from "../games/letzte-karte/rules";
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

function makeMatch(playerCount = 3, seed = 1, carry: unknown = null) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(seed),
    now: () => clock,
    hostId: "p1",
    carry,
  };
  let state: State = structuredClone(game.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
    },
    move(playerId: string, move: unknown): string | null {
      const err = game.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(game.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${playerId} abgelehnt: ${err}`);
    },
    timeout() {
      state = structuredClone(game.onTimeout!(state, ctx));
    },
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(game.getView(state, playerId, ctx)));
    },
    result: () => game.getResult(state, ctx),
    turn: () => state.order[state.turn],
  };
  return m;
}

let nextId = 1000;
const card = (c: Card["c"], k: Kind): Card => ({ id: nextId++, c, k });

/** Partie starten und dann Hände/Tisch fest vorgeben */
function rigged(
  hands: Record<string, Card[]>,
  opts: { top?: Card; turn?: number; stack?: boolean; timer?: 0 | 30 | 60; players?: number } = {},
) {
  const m = makeMatch(opts.players ?? 3);
  if (opts.stack === false) m.ok("p1", { type: "stack", value: false });
  if (opts.timer !== undefined) m.ok("p1", { type: "timer", value: opts.timer });
  m.ok("p1", { type: "go" });
  const s = m.state;
  for (const id of s.order) s.hands[id] = hands[id] ?? [card("orange", "5"), card("orange", "6"), card("blau", "1")];
  const top = opts.top ?? card("orange", "3");
  s.discard = [top];
  s.color = top.c === "wild" ? "orange" : top.c;
  s.turn = opts.turn ?? 0;
  s.dir = 1;
  s.drawn = null;
  s.pending = 0;
  return m;
}

const total = (s: State) => s.draw.length + s.discard.length + s.order.reduce((n, id) => n + s.hands[id].length, 0);

// ------------------------------------------------------------------ Vorbereitung

test("Vorbereitung: nur der Host stellt ein und teilt aus", () => {
  const m = makeMatch(3);
  eq(m.state.phase, "prep");
  assert(m.move("p2", { type: "extra", extra: "swap", value: true }), "Nicht-Host darf nichts einstellen");
  assert(m.move("p2", { type: "go" }), "Nicht-Host darf nicht starten");
  assert(m.move("p1", { type: "extra", extra: "quatsch", value: true }), "Unbekannte Zusatzkarte");
  assert(m.move("p1", { type: "timer", value: 45 }), "Ungültige Bedenkzeit");
  m.ok("p1", { type: "extra", extra: "storm", value: true });
  m.ok("p1", { type: "extra", extra: "swap", value: true });
  m.ok("p1", { type: "extra", extra: "storm", value: false });
  eq(m.state.options.extras, ["swap"]);
  assert(m.move("p1", { type: "draw" }), "Ziehen vor dem Start geht nicht");
  m.ok("p1", { type: "go" });
  eq(m.state.phase, "play");
  for (const id of m.state.order) eq(m.state.hands[id].length, HAND_SIZE);
  assert(isNumber(m.state.discard[0].k), "Startkarte ist eine Zahl");
  eq(total(m.state), buildDeck(["swap"]).length);
  assert(m.move("p1", { type: "extra", extra: "bomb", value: true }), "Nach dem Start keine Einstellungen mehr");
});

test("Kartenstapel: 108 Grundkarten, Zusatzkarten kommen dazu", () => {
  eq(buildDeck([]).length, 108);
  eq(buildDeck([...EXTRAS]).length, 108 + 4 * 3 + 2);
  eq(new Set(buildDeck([...EXTRAS]).map((c) => c.id)).size, 122);
});

test("Optionen wandern per carryOver in die nächste Partie", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "extra", extra: "bomb", value: true });
  m.ok("p1", { type: "stack", value: false });
  m.ok("p1", { type: "timer", value: 0 });
  const carry = structuredClone(game.carryOver!(m.state));
  const m2 = makeMatch(2, 2, carry);
  eq(m2.state.options, { stack: false, timer: 0, extras: ["bomb"] });
  eq(makeMatch(2, 3, { extras: ["x", "all1"], timer: 99 }).state.options, { stack: true, timer: 60, extras: ["all1"] });
});

// ------------------------------------------------------------------ Sicht

test("Sicht verrät keine fremden Karten und nicht den Stapel", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "go" });
  const v = m.view("p2");
  const json = JSON.stringify(v);
  for (const c of m.state.hands.p1) assert(!json.includes(`"id":${c.id},`), "Karte von p1 sichtbar");
  for (const c of m.state.draw.slice(-10)) assert(!json.includes(`"id":${c.id},`), "Stapelkarte sichtbar");
  eq(v.hand.length, HAND_SIZE);
  eq(v.seats.map((x) => x.count), [7, 7, 7]);
  assert(!("draw" in v) && !("hands" in v));
});

// ------------------------------------------------------------------ Grundregeln

test("Nur wer dran ist, und nur passende Karten", () => {
  const a = card("orange", "7");
  const b = card("blau", "3");
  const c = card("blau", "9");
  const m = rigged({ p1: [a, b, c, card("lila", "1")] }, { top: card("orange", "3") });
  assert(m.move("p2", { type: "draw" }), "p2 ist nicht dran");
  assert(m.move("p1", { type: "play", card: c.id }), "Blau 9 passt nicht auf Orange 3");
  assert(m.move("p1", { type: "play", card: 99999 }), "Fremde Karte");
  assert(m.move("p1", { type: "play", card: "1" }), "Falsche Form");
  m.ok("p1", { type: "play", card: b.id }); // gleiche Zahl
  eq(m.state.color, "blau");
  eq(m.turn(), "p2");
});

test("Farbwahl braucht eine Farbe; Aussetzen und Richtungswechsel", () => {
  const w = card("wild", "wild");
  const skip = card("lila", "skip");
  const rev = card("lila", "rev");
  const m = rigged({ p1: [w, skip, card("gruen", "1")], p2: [card("lila", "2"), rev, card("gruen", "2")] }, { players: 4 });
  assert(m.move("p1", { type: "play", card: w.id }), "Ohne Farbe abgelehnt");
  m.ok("p1", { type: "play", card: w.id, color: "lila" });
  eq(m.state.color, "lila");
  eq(m.turn(), "p2");
  m.ok("p2", { type: "play", card: rev.id });
  eq(m.turn(), "p1"); // Richtung gedreht: p2 → p1
  m.ok("p1", { type: "play", card: skip.id });
  eq(m.turn(), "p3"); // p1 → (p4 übersprungen) → p3
});

test("Richtungswechsel zu zweit wirkt wie Aussetzen", () => {
  const rev = card("orange", "rev");
  const m = rigged({ p1: [rev, card("orange", "1"), card("orange", "2")] }, { players: 2 });
  m.ok("p1", { type: "play", card: rev.id });
  eq(m.turn(), "p1");
});

test("Ziehen: passende Karte darf gelegt werden, sonst Weiter", () => {
  const m = rigged({ p1: [card("blau", "1"), card("blau", "2")] });
  const fits = card("orange", "8");
  m.state.draw.push(fits);
  m.ok("p1", { type: "draw" });
  eq(m.state.drawn, fits.id);
  eq(m.turn(), "p1");
  assert(m.move("p1", { type: "draw" }), "Zweimal ziehen geht nicht");
  assert(m.move("p1", { type: "play", card: m.state.hands.p1[0].id }), "Nur die gezogene Karte");
  m.ok("p1", { type: "pass" });
  eq(m.turn(), "p2");
  m.state.draw.push(card("lila", "9"));
  m.ok("p2", { type: "draw" });
  eq(m.turn(), "p3"); // passt nicht → automatisch weiter
  assert(m.move("p3", { type: "pass" }), "Passen ohne Ziehen geht nicht");
});

test("Leerer Stapel wird aus dem Ablagestapel neu gemischt", () => {
  const m = rigged({});
  const s = m.state;
  s.discard = [card("gruen", "1"), card("gruen", "2"), card("orange", "3")];
  s.draw = [];
  const before = total(s);
  m.ok("p1", { type: "draw" });
  eq(total(m.state), before);
  eq(m.state.discard.length, 1);
  eq(m.state.discard[0].k, "3");
});

// ------------------------------------------------------------------ Strafkarten

test("Stapeln: +2 auf +2 auf +4, dann alles nehmen und aussetzen", () => {
  const a = card("orange", "plus2");
  const b = card("blau", "plus2");
  const c = card("wild", "plus4");
  const m = rigged({ p1: [a, card("gruen", "1")], p2: [b, card("lila", "5"), card("lila", "6")], p3: [c, card("gruen", "4"), card("gruen", "5")] });
  m.ok("p1", { type: "play", card: a.id });
  eq(m.state.pending, 2);
  assert(m.move("p2", { type: "play", card: m.state.hands.p2[1].id }), "Bei offener Strafe nur +2/+4");
  m.ok("p2", { type: "play", card: b.id });
  m.ok("p3", { type: "play", card: c.id, color: "gruen" });
  eq(m.state.pending, 8);
  const n = m.state.hands.p1.length;
  m.ok("p1", { type: "draw" });
  eq(m.state.hands.p1.length, n + 8);
  eq(m.state.pending, 0);
  eq(m.turn(), "p2");
});

test("+2 darf nicht auf +4", () => {
  const p4 = card("wild", "plus4");
  const p2 = card("gruen", "plus2");
  const m = rigged({ p1: [p4, card("gruen", "1")], p2: [p2, card("gruen", "2")] });
  m.ok("p1", { type: "play", card: p4.id, color: "gruen" });
  assert(m.move("p2", { type: "play", card: p2.id }), "+2 auf +4 abgelehnt");
});

test("Ohne Stapeln: Nächster zieht sofort und setzt aus", () => {
  const a = card("orange", "plus2");
  const m = rigged({ p1: [a, card("gruen", "1")] }, { stack: false });
  const n = m.state.hands.p2.length;
  m.ok("p1", { type: "play", card: a.id });
  eq(m.state.hands.p2.length, n + 2);
  eq(m.state.pending, 0);
  eq(m.turn(), "p3");
});

// ------------------------------------------------------------------ Letzte Karte

test("Letzte Karte vergessen → erwischt → +2", () => {
  const a = card("orange", "1");
  const m = rigged({ p1: [a, card("blau", "1")] });
  m.ok("p1", { type: "play", card: a.id });
  assert(m.view("p2").seats[0].exposed, "p1 ist erwischbar");
  assert(m.move("p1", { type: "catch", target: "p1" }), "Sich selbst erwischen geht nicht");
  m.ok("p3", { type: "catch", target: "p1" });
  eq(m.state.hands.p1.length, 1 + CAUGHT_PENALTY);
  assert(m.move("p2", { type: "catch", target: "p1" }), "Nicht zweimal");
});

test("Letzte Karte angesagt → sicher; Nachholen geht auch", () => {
  const a = card("orange", "1");
  const m = rigged({ p1: [a, card("blau", "1")] });
  assert(m.move("p2", { type: "last" }), "p2 hat zu viele Karten");
  m.ok("p1", { type: "last" });
  m.ok("p1", { type: "play", card: a.id });
  assert(!m.state.exposed.p1);
  assert(m.view("p2").seats[0].called);
  assert(m.move("p2", { type: "catch", target: "p1" }), "Angesagt → nicht erwischbar");

  const b = card("orange", "2");
  const m2 = rigged({ p1: [b, card("blau", "1")] });
  m2.ok("p1", { type: "play", card: b.id });
  m2.ok("p1", { type: "last" }); // nachgeholt
  assert(m2.move("p2", { type: "catch", target: "p1" }), "Nachgeholt → sicher");
});

test("Erwischen nur bis zum nächsten Zug", () => {
  const a = card("orange", "1");
  const m = rigged({ p1: [a, card("blau", "1")] });
  m.ok("p1", { type: "play", card: a.id });
  m.ok("p2", { type: "draw" });
  if (m.state.drawn !== null) m.ok("p2", { type: "pass" });
  assert(m.move("p3", { type: "catch", target: "p1" }), "Fenster ist zu");
});

test("Letzte Karte legen gewinnt", () => {
  const a = card("orange", "plus2");
  const m = rigged({ p1: [a] });
  m.ok("p1", { type: "play", card: a.id });
  eq(m.state.phase, "done");
  eq(m.result()?.winners, ["p1"]);
  assert(m.move("p2", { type: "draw" }), "Nach dem Ende keine Züge");
});

// ------------------------------------------------------------------ Zusatzkarten

test("Handtausch tauscht mit dem gewählten Spieler", () => {
  const sw = card("orange", "swap");
  const p3hand = [card("lila", "1")];
  const m = rigged({ p1: [sw, card("blau", "1"), card("blau", "2")], p3: p3hand });
  assert(m.move("p1", { type: "play", card: sw.id }), "Ziel nötig bei 3 Spielern");
  m.ok("p1", { type: "play", card: sw.id, target: "p3" });
  eq(m.state.hands.p1.map((c) => c.id), p3hand.map((c) => c.id));
  eq(m.state.hands.p3.length, 2);
  assert(!m.state.exposed.p1, "Nach Tausch keine Erwischt-Strafe");
});

test("Farbbombe wirft alle Karten der Farbe mit ab", () => {
  const bomb = card("orange", "bomb");
  const m = rigged({ p1: [bomb, card("orange", "9"), card("orange", "skip"), card("blau", "1"), card("wild", "wild")] });
  const before = total(m.state);
  m.ok("p1", { type: "play", card: bomb.id });
  eq(m.state.hands.p1.map((c) => c.c).sort(), ["blau", "wild"]);
  eq(m.state.discard[m.state.discard.length - 1].id, bomb.id);
  eq(total(m.state), before);
});

test("Alle +1 und Wirbelsturm", () => {
  const all = card("orange", "all1");
  const storm = card("wild", "storm");
  const m = rigged({ p1: [all, storm, card("blau", "1")], p2: [card("lila", "1"), card("lila", "2")], p3: [card("gruen", "1")] });
  m.ok("p1", { type: "play", card: all.id });
  eq([m.state.hands.p2.length, m.state.hands.p3.length], [3, 2]);
  // p1 kommt wieder dran
  m.state.turn = 0;
  const before = total(m.state);
  m.ok("p1", { type: "play", card: storm.id, color: "blau" });
  eq(total(m.state), before);
  // 1 + 3 + 2 = 6 Karten auf 3 Spieler → je 2
  eq(m.state.order.map((id) => m.state.hands[id].length), [2, 2, 2]);
  eq(m.state.color, "blau");
});

// ------------------------------------------------------------------ Zeitlimit

test("Bedenkzeit: Ablauf zieht automatisch", () => {
  const m = rigged({}, { timer: 30 });
  m.state.deadline = m.ctx.now() + 30_000;
  assert(game.nextDeadline!(m.state, m.ctx)! > m.ctx.now());
  m.timeout(); // zu früh → nichts
  eq(m.turn(), "p1");
  m.advance(31_000);
  const n = m.state.hands.p1.length;
  m.timeout();
  eq(m.state.hands.p1.length, n + 1);
  eq(m.turn(), "p2");
  assert(m.state.deadline! > m.ctx.now());
  const m2 = rigged({}, { timer: 0 });
  m2.ok("p1", { type: "draw" });
  eq(game.nextDeadline!(m2.state, m2.ctx), null);
});

// ------------------------------------------------------------------ Zufallspartien

test("Zufallspartien: Kartenzahl bleibt gleich, Spiel endet", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const players = 2 + (seed % 5);
    const m = makeMatch(players, seed);
    const rnd = seeded(seed * 7);
    if (seed % 2) for (const e of EXTRAS) m.ok("p1", { type: "extra", extra: e, value: true });
    if (seed % 3 === 0) m.ok("p1", { type: "stack", value: false });
    m.ok("p1", { type: "go" });
    const deckSize = total(m.state);
    let steps = 0;
    while (m.state.phase === "play" && steps < 3000) {
      steps++;
      const pid = m.turn();
      const v = m.view(pid);
      // Manchmal jemanden erwischen oder ansagen
      const exposed = v.seats.find((x) => x.exposed && x.id !== pid);
      if (exposed && rnd() < 0.5) m.ok(pid, { type: "catch", target: exposed.id });
      if (v.hand.length === 2 && rnd() < 0.7 && !m.state.called[pid]) m.ok(pid, { type: "last" });
      const view = m.view(pid);
      if (view.playable.length && rnd() < 0.9) {
        const pick = view.playable[Math.floor(rnd() * view.playable.length)];
        const c = view.hand.find((x) => x.id === pick)!;
        const others = m.state.order.filter((id) => id !== pid);
        m.ok(pid, { type: "play", card: c.id, color: "lila", target: others[Math.floor(rnd() * others.length)] });
      } else if (view.drawn !== null) {
        m.ok(pid, { type: "pass" });
      } else {
        m.ok(pid, { type: "draw" });
      }
      if (total(m.state) !== deckSize) throw new Error(`Seed ${seed}: Kartenzahl ${total(m.state)} ≠ ${deckSize}`);
    }
    if (m.state.phase !== "done") throw new Error(`Seed ${seed}: kein Ende nach ${steps} Zügen`);
    assert(m.result()?.winners.length === 1);
  }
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
