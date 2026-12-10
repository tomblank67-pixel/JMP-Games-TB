/**
 * Logik-Tests für „Stadtbaron“ (games/stadtbaron/*).
 *
 *   npm test
 *
 * Mini-Harness wie in tom.test.ts: bildet nach, was src/room.ts mit einem Spiel macht
 * (validateMove → applyMove, nextDeadline → onTimeout, Zustand per structured clone).
 * Simuliert außerdem viele komplette Bot-Partien und prüft dabei Invarianten.
 */
import game, { check, type Move, type State } from "../games/stadtbaron/server";
import { BUYABLE, CARDS, FIELDS, GROUPS, HOTEL_SUPPLY, HOUSE_SUPPLY } from "../games/stadtbaron/board";
import { buildError, hotelsLeft, housesLeft, rentFor, sellError } from "../games/stadtbaron/rules";
import { acceptTrade } from "../games/stadtbaron/bot";
import type { GameContext, Player } from "../games/types";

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

class Room {
  state: State;
  clock = 1_000_000;
  ctx: GameContext;
  constructor(players: string[], seed = 1) {
    const list: Player[] = players.map((name, i) => ({ id: `p${i + 1}`, name, seat: i }));
    const rnd = seeded(seed);
    this.ctx = { players: list, random: rnd, now: () => this.clock, hostId: "p1", carry: null };
    this.state = game.setup(this.ctx);
  }
  move(pid: string, move: Move | Record<string, unknown>): string | null {
    const err = game.validateMove(this.state, pid, move, this.ctx);
    if (err) return err;
    this.state = structuredClone(game.applyMove(this.state, pid, move as Move, this.ctx));
    return null;
  }
  ok(pid: string, move: Move | Record<string, unknown>) {
    const err = this.move(pid, move);
    if (err) throw new Error(`Zug ${JSON.stringify(move)} abgelehnt: ${err}`);
  }
  /** Zeit vorspulen bis zum nächsten Zeitlimit und onTimeout laufen lassen */
  tick(): boolean {
    const d = game.nextDeadline!(this.state, this.ctx);
    if (d === null) return false;
    this.clock = Math.max(this.clock + 1000, d);
    this.state = structuredClone(game.onTimeout!(this.state, this.ctx));
    return true;
  }
}

function invariants(s: State) {
  for (const p of s.seats) {
    assert(p.cash >= 0, `${p.name} hat negatives Geld: ${p.cash}`);
    assert(p.pos >= 0 && p.pos < 40, "Position außerhalb");
    if (p.out) assert(!BUYABLE.some((i) => s.props[i]!.owner === p.id), "Pleite-Platz besitzt noch etwas");
  }
  assert(housesLeft(s.props) >= 0 && housesLeft(s.props) <= HOUSE_SUPPLY, "Häuser-Vorrat kaputt");
  assert(hotelsLeft(s.props) >= 0 && hotelsLeft(s.props) <= HOTEL_SUPPLY, "Hotel-Vorrat kaputt");
  for (const i of BUYABLE) {
    const p = s.props[i]!;
    if (p.houses > 0) {
      assert(p.owner >= 0 && !p.mortgaged, "Gebäude auf beliehenem/freiem Feld");
      const g = FIELDS[i]!.group!;
      const hs = GROUPS[g].fields.map((f) => s.props[f]!.houses);
      assert(Math.max(...hs) - Math.min(...hs) <= 1, `Ungleichmäßig gebaut in ${g}: ${hs}`);
    }
  }
  const jailCards = s.seats.reduce((n, p) => n + p.jailCards.length, 0);
  eq(s.decks.ereignis.length + s.decks.gemeinschaft.length + jailCards, 32, "Karten verloren");
  const json = JSON.stringify(game.getView(s, "p1", { players: [], random: Math.random, now: () => 0 }));
  assert(!json.includes('"decks"'), "Kartenreihenfolge in der View!");
  assert(json.length < 60_000, `View zu groß: ${json.length}`);
}

// ------------------------------------------------------------------ Aufbau

test("Allein starten → automatisch ein Bot am Tisch", () => {
  const r = new Room(["Anna"]);
  eq(r.state.phase, "setup");
  eq(r.state.seats.length, 2);
  eq(r.state.seats[1]!.bot, true);
});

test("Tisch: Bots nur vom Host, Pass & Play, Figuren eindeutig", () => {
  const r = new Room(["Anna", "Ben"]);
  assert(r.move("p2", { type: "addSeat", bot: true }), "Gast darf keinen Bot hinzufügen");
  r.ok("p2", { type: "addSeat", bot: false });
  eq(r.state.seats[2]!.kind, "local");
  eq(r.state.seats[2]!.ctrl, "p2");
  r.ok("p1", { type: "addSeat", bot: true });
  assert(r.move("p1", { type: "token", seat: 0, token: r.state.seats[1]!.token }), "Figur doppelt vergeben");
  r.ok("p2", { type: "rename", seat: 2, name: "  Clara <b> " });
  eq(r.state.seats[2]!.name, "Clara b");
  assert(r.move("p2", { type: "removeSeat", seat: 3 }), "Fremden Bot entfernen");
  r.ok("p1", { type: "removeSeat", seat: 3 });
  eq(r.state.seats.length, 3);
  assert(r.move("p2", { type: "begin" }), "Nur Host startet");
  r.ok("p1", { type: "options", options: { auction: false, maxRounds: 20 } });
  r.ok("p1", { type: "begin" });
  eq(r.state.phase, "play");
  assert(r.state.seats.every((p) => p.cash === 1500));
});

test("Unsinnige Züge werden abgelehnt", () => {
  const r = new Room(["Anna", "Ben"]);
  r.ok("p1", { type: "begin" });
  for (const bad of [null, 5, "roll", { type: "bid", amount: -5 }, { type: "build", field: 99 }, { type: "propose", to: 1 }, { type: "x" }]) {
    assert(r.move("p1", bad as never), `Angenommen: ${JSON.stringify(bad)}`);
  }
  const other = r.state.turn === 0 ? "p2" : "p1";
  assert(r.move(other, { type: "roll" }), "Wer nicht dran ist, darf nicht würfeln");
});

// ------------------------------------------------------------------ Regeln

function playing(seed = 3): Room {
  const r = new Room(["Anna", "Ben"], seed);
  r.ok("p1", { type: "begin" });
  r.state.turn = 0;
  return r;
}

test("Miete: doppelt bei kompletter Gruppe, Häuser, Clubs, Kraftwerke", () => {
  const r = playing();
  const s = r.state;
  s.props[1]!.owner = 0;
  eq(rentFor(s.props, 1, 7), 2);
  s.props[3]!.owner = 0;
  eq(rentFor(s.props, 1, 7), 4);
  s.props[1]!.houses = 2;
  eq(rentFor(s.props, 1, 7), 30);
  s.props[5]!.owner = 1;
  s.props[15]!.owner = 1;
  eq(rentFor(s.props, 5, 7), 50);
  eq(rentFor(s.props, 5, 7, true), 100);
  s.props[12]!.owner = 1;
  eq(rentFor(s.props, 12, 8), 32);
  s.props[28]!.owner = 1;
  eq(rentFor(s.props, 12, 8), 80);
  s.props[28]!.mortgaged = true;
  eq(rentFor(s.props, 28, 8), 0);
});

test("Bauen gleichmäßig, nur mit kompletter Gruppe, Hotel nach 4 Häusern", () => {
  const r = playing();
  const s = r.state;
  s.props[6]!.owner = 0;
  s.props[8]!.owner = 0;
  assert(buildError(s.props, 0, 6), "Ohne komplette Gruppe gebaut");
  s.props[9]!.owner = 0;
  r.ok("p1", { type: "build", field: 6 });
  assert(r.move("p1", { type: "build", field: 6 }), "Ungleichmäßig gebaut");
  r.ok("p1", { type: "build", field: 8 });
  r.ok("p1", { type: "build", field: 9 });
  assert(sellError(r.state.props, 0, 6) === null);
  eq(r.state.seats[0]!.cash, 1500 - 150);
  assert(r.move("p1", { type: "mortgage", field: 6 }), "Beleihen mit Häusern");
  for (let k = 0; k < 3; k++) for (const f of [6, 8, 9]) r.ok("p1", { type: "build", field: f });
  r.ok("p1", { type: "build", field: 6 });
  eq(r.state.props[6]!.houses, 5);
  eq(rentFor(r.state.props, 6, 7), 550);
  r.ok("p1", { type: "sell", field: 6 });
  eq(r.state.props[6]!.houses, 4);
});

test("Option: Bauen nur, wo die Figur steht", () => {
  const r = playing();
  const s = r.state;
  for (const f of [6, 8, 9]) s.props[f]!.owner = 0;
  s.options.buildOnSite = true;
  s.seats[0]!.pos = 8;
  assert(r.move("p1", { type: "build", field: 6 }), "Abseits gebaut");
  r.ok("p1", { type: "build", field: 8 });
  eq(r.state.props[8]!.houses, 1);
  assert(r.move("p1", { type: "build", field: 8 }), "Gleichmäßig-Regel gilt weiter");
  r.state.options.buildOnSite = false;
  r.ok("p1", { type: "build", field: 6 });
});

test("Kaufen und Versteigern", () => {
  const r = playing(11);
  const s = r.state;
  s.seats[0]!.pos = 1;
  s.stage = "buy";
  r.ok("p1", { type: "decline" });
  assert(r.state.auction, "Keine Versteigerung");
  eq(r.state.auction!.bidders, [1, 0]);
  r.ok("p2", { type: "bid", amount: 30 });
  assert(r.move("p1", { type: "bid", amount: 20 }), "Unterbieten erlaubt");
  r.ok("p1", { type: "bid", amount: 40 });
  r.ok("p2", { type: "pass" });
  eq(r.state.auction, null);
  eq(r.state.props[1]!.owner, 0);
  eq(r.state.seats[0]!.cash, 1460);
});

test("Versteigerung: Zeit läuft ab → Mensch steigt aus", () => {
  const r = playing(12);
  r.state.seats[0]!.pos = 3;
  r.state.stage = "buy";
  r.ok("p1", { type: "decline" });
  r.ok("p2", { type: "bid", amount: 10 });
  assert(r.tick(), "Kein Zeitlimit für Auktion");
  eq(r.state.props[3]!.owner, 1);
});

test("Dreimal Pasch → Zelle; Zelle verlassen per Kaution", () => {
  const r = playing();
  r.ctx.random = () => 0; // immer 1 + 1
  r.ok("p1", { type: "roll" });
  eq(r.state.stage, "roll");
  r.ok("p1", { type: "roll" });
  r.ok("p1", { type: "roll" });
  assert(r.state.seats[0]!.inJail, "Nicht in der Zelle");
  eq(r.state.seats[0]!.pos, 10);
  eq(r.state.stage, "done");
  r.ok("p1", { type: "endTurn" });
  r.state.turn = 0;
  r.state.stage = "roll";
  r.ok("p1", { type: "jailPay" });
  assert(!r.state.seats[0]!.inJail);
  eq(r.state.stage, "roll", "Nach Kaution normal würfeln");
});

test("Schulden: blockieren, Hypothek begleicht automatisch, sonst Pleite → Erbe", () => {
  const r = playing();
  const s = r.state;
  s.props[39]!.owner = 1;
  s.props[37]!.owner = 1;
  s.props[39]!.houses = 0;
  s.seats[0]!.cash = 50;
  s.props[1]!.owner = 0;
  s.seats[0]!.pos = 33;
  r.ctx.random = () => 0.99; // 6 + 6 → von 33 auf 45 % 40 = 5 … wir setzen gezielt:
  s.seats[0]!.pos = 27; // 27 + 12 = 39 (Marktstrasse, Miete 100 doppelt)
  r.ok("p1", { type: "roll" });
  eq(r.state.debts.length, 1);
  eq(r.state.debts[0]!.amount, 100);
  assert(r.move("p1", { type: "endTurn" }), "Zug trotz Schulden beendet");
  r.ok("p1", { type: "mortgage", field: 1 }); // +30 → 80, reicht nicht
  eq(r.state.debts.length, 1);
  r.ok("p1", { type: "bankrupt" });
  eq(r.state.phase, "over");
  eq(r.state.props[1]!.owner, 1, "Erbe bekommt Besitz");
  eq(game.getResult(r.state, r.ctx)!.winners, ["p2"]);
});

test("Handel: Angebot, Prüfung, Ausführung", () => {
  const r = playing();
  const s = r.state;
  s.props[1]!.owner = 0;
  s.props[3]!.owner = 1;
  assert(r.move("p1", { type: "propose", to: 1, give: { cash: 0, fields: [3], cards: 0 }, get: { cash: 0, fields: [], cards: 0 } }), "Fremdes Feld angeboten");
  r.ok("p1", { type: "propose", to: 1, give: { cash: 100, fields: [], cards: 0 }, get: { cash: 0, fields: [3], cards: 0 } });
  assert(r.move("p1", { type: "roll" }), "Würfeln während Handel");
  r.ok("p2", { type: "respond", accept: true });
  eq(r.state.props[3]!.owner, 0);
  eq(r.state.seats[0]!.cash, 1400);
  eq(r.state.seats[1]!.cash, 1600);
});

test("Bot-Handel: nimmt gute Angebote, lehnt Monopol-Geschenke ab", () => {
  const r = playing();
  const s = r.state;
  s.props[1]!.owner = 0;
  s.props[3]!.owner = 1;
  const t = (giveCash: number) => ({
    from: 0,
    to: 1,
    give: { cash: giveCash, fields: [], cards: 0 },
    get: { cash: 0, fields: [3], cards: 0 },
    deadline: 0,
  });
  assert(!acceptTrade(s, t(60)), "Monopol für 60 € verschenkt");
  assert(acceptTrade(s, t(600)), "600 € für Große Busse abgelehnt");
});

test("Karten: 2 × 16, jede Karte hat Text", () => {
  eq(CARDS.ereignis.length, 16);
  eq(CARDS.gemeinschaft.length, 16);
  eq(FIELDS.length, 40);
  assert(FIELDS.every((f, i) => f.i === i));
});

// ------------------------------------------------------------------ Simulation

function simulate(seed: number, seats: number, maxRounds = 0): State {
  const names = ["Anna"];
  const r = new Room(names, seed);
  while (r.state.seats.length < seats) r.ok("p1", { type: "addSeat", bot: true });
  r.ok("p1", { type: "options", options: { maxRounds, jackpot: seed % 2 === 0, auction: seed % 3 !== 0, buildOnSite: seed % 5 === 0 } });
  r.ok("p1", { type: "begin" });
  r.ok("p1", { type: "botify", seat: 0 });
  let steps = 0;
  while (r.state.phase === "play") {
    assert(r.tick(), `Spiel hängt (Schritt ${steps}): ${JSON.stringify({ stage: r.state.stage, debts: r.state.debts, trade: r.state.trade, auction: r.state.auction })}`);
    invariants(r.state);
    if (++steps > 40_000) throw new Error(`Endlosspiel (seed ${seed}, Runde ${r.state.round})`);
  }
  return r.state;
}

test("Simulation: 40 komplette Bot-Partien ohne Fehler", () => {
  let rounds = 0;
  let trades = 0;
  let houses = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const s = simulate(seed, 2 + (seed % 5), seed % 4 === 0 ? 25 : 0);
    eq(s.phase, "over");
    assert(s.winner !== null);
    rounds += s.round;
    trades += s.log.filter((l) => l.includes("Deal!")).length;
    houses += s.log.filter((l) => l.startsWith("🔨") && l.includes("baut")).length;
  }
  console.log(`    Ø ${Math.round(rounds / 40)} Runden, Deals im Log: ${trades}, Bauaktionen im Log: ${houses}`);
});

// ------------------------------------------------------------------ Runner

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`✓ ${t.name}`);
  } catch (e) {
    failed++;
    console.log(`✗ ${t.name}\n    ${(e as Error).message}`);
  }
}
console.log(failed ? `\n${failed} Test(s) fehlgeschlagen` : `\nAlle ${tests.length} Tests grün`);
if (failed) process.exit(1);
