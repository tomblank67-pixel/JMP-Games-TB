/**
 * Logik-Tests für „Querbeet“ (games/querbeet/server.ts, rules.ts).
 *
 *   npm test
 */
import querbeet, { NO_SHOW_MS, START_DELAY_MS, STALE_MS, type Move, type State, type View } from "../games/querbeet/server";
import {
  BASE_PAINT,
  NEON_PRICE,
  applyBuy,
  buyError,
  clampRun,
  coinsFor,
  daySeed,
  emptyGarage,
  ownsPaint,
  readGarage,
} from "../games/querbeet/rules";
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

function makeMatch(playerCount = 2, carry: unknown = null) {
  let clock = Date.UTC(2026, 11, 12, 10, 0, 0);
  let r = 0.37;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: () => (r = (r * 9301 + 49297) % 233280 / 233280),
    now: () => clock,
    hostId: "p1",
    carry,
  };
  let state: State = structuredClone(querbeet.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
      const dl = querbeet.nextDeadline!(state, ctx);
      if (dl !== null && dl <= clock) state = structuredClone(querbeet.onTimeout!(state, ctx));
    },
    move(playerId: string, move: unknown): string | null {
      const err = querbeet.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(querbeet.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${playerId} abgelehnt: ${err}`);
    },
    view(id: string): View {
      return querbeet.getView(state, id, ctx);
    },
    saves() {
      return querbeet.takeSaves!(state);
    },
    /** Zeit vergehen lassen, während diese Spieler fahren (melden alle 3 s ihren Stand) */
    ride(ids: string[], ms: number) {
      for (let t = 0; t < ms; t += 3000) {
        m.advance(Math.min(3000, ms - t));
        for (const id of ids) if (state.runners[id]?.alive) m.ok(id, { type: "progress", round: state.round, dist: 1, score: 1 });
      }
    },
  };
  return m;
}

// ------------------------------------------------------------------ Tests

test("Start: nur der Host, alle bekommen dieselbe Strecke", () => {
  const m = makeMatch(3);
  assert(m.move("p2", { type: "start" }) !== null, "Mitspieler darf nicht starten");
  m.ok("p1", { type: "start" });
  eq(m.state.phase, "race");
  eq(m.state.round, 1);
  eq(m.view("p1").seed, m.view("p3").seed, "gleicher Startwert für alle");
  eq(m.state.startAt, m.ctx.now() + START_DELAY_MS);
  eq(Object.keys(m.state.runners).length, 3);
});

test("Tagesstrecke: Startwert hängt nur vom Tag ab", () => {
  const a = makeMatch(1);
  a.ok("p1", { type: "config", mode: "tag" });
  a.ok("p1", { type: "start" });
  const b = makeMatch(2);
  b.ok("p1", { type: "config", mode: "tag" });
  b.ok("p1", { type: "start" });
  eq(a.state.seed, b.state.seed);
  eq(a.state.seed, daySeed(a.state.day));
  assert(daySeed("2026-12-12") !== daySeed("2026-12-13"), "anderer Tag, andere Strecke");
});

test("Crash wertet, Runde endet erst, wenn alle durch sind", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS);
  m.ride(["p1", "p2"], 20_000);
  m.ok("p1", { type: "crash", round: 1, dist: 500, score: 1500, coins: 4 });
  eq(m.state.phase, "race");
  assert(m.move("p1", { type: "crash", round: 1, dist: 600, score: 1600, coins: 0 }) !== null, "zweimal crashen geht nicht");
  m.ok("p2", { type: "progress", round: 1, dist: 300, score: 800 });
  m.ok("p2", { type: "crash", round: 1, dist: 700, score: 2100, coins: 2 });
  eq(m.state.phase, "board");
  eq(m.state.last.map((r) => r.id), ["p2", "p1"]);
  eq(m.state.totals, { p1: 1500, p2: 2100 });
});

test("Unmögliche Werte werden begrenzt (Schummeln bringt nichts)", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS);
  m.ride(["p1"], 10_000); // 10 s gefahren
  m.ok("p1", { type: "crash", round: 1, dist: 999_999, score: 99_999_999, coins: 9999 });
  const r = m.state.runners.p1!;
  assert(r.dist <= 10 * 62 + 40, `Strecke begrenzt (${r.dist})`);
  assert(r.score <= r.dist + 10 * 4000 + 1000, `Punkte begrenzt (${r.score})`);
  const saves = m.saves();
  eq(saves.length, 1);
  const coins = (saves[0]!.data as { coins: number }).coins;
  assert(coins <= 20 + Math.floor(r.dist / 100), `Münzen begrenzt (${coins})`);
  eq(m.saves().length, 0, "takeSaves leert die Liste");
  eq(clampRun(-5000, 100, 100, 50), { dist: 40, score: 100, coins: 10 }, "vor dem Start fast nichts");
});

test("Falsche Runde, Form und Rechte werden abgelehnt", () => {
  const m = makeMatch(2);
  assert(m.move("p1", { type: "crash", round: 1, dist: 1, score: 1, coins: 0 }) !== null, "keine Fahrt");
  m.ok("p1", { type: "start" });
  assert(m.move("p1", { type: "crash", round: 0, dist: 1, score: 1, coins: 0 }) !== null, "alte Runde");
  assert(m.move("p1", { type: "crash", round: 1, dist: "x", score: 1, coins: 0 }) !== null, "Form");
  assert(m.move("p1", { type: "crash", round: 1, dist: 1, score: 1, coins: -1 }) !== null, "negative Münzen");
  assert(m.move("p2", { type: "config", mode: "tag" }) !== null, "Config nur Host");
  assert(m.move("p1", { type: "config", mode: "tag" }) !== null, "Config nicht während der Fahrt");
  assert(m.move("p1", { type: "end" }) !== null, "Beenden nicht während der Fahrt");
  assert(m.move("p1", { type: "hupe" }) !== null, "unbekannter Zug");
});

test("Wer sich nicht meldet, wird mit dem letzten Stand gewertet", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS + 3000);
  m.ok("p1", { type: "progress", round: 1, dist: 120, score: 300 });
  // p2 meldet sich nie → nach NO_SHOW_MS raus
  m.advance(NO_SHOW_MS);
  eq(m.state.runners.p2!.alive, false);
  eq(m.state.runners.p2!.why, "nicht gestartet");
  // p1 verstummt → nach STALE_MS mit letztem Stand
  m.advance(STALE_MS);
  eq(m.state.runners.p1!.alive, false);
  eq(m.state.runners.p1!.score, 300);
  eq(m.state.runners.p1!.why, "Verbindung weg");
  eq(m.state.phase, "board");
  eq(querbeet.nextDeadline!(m.state, m.ctx), null);
});

test("Aufgeben / Entfernen (kickMove) zählt den letzten Stand", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS + 5000);
  m.ok("p2", { type: "progress", round: 1, dist: 200, score: 450 });
  m.ok("p2", querbeet.kickMove);
  eq(m.state.runners.p2!.alive, false);
  eq(m.state.totals.p2, 450);
});

test("Runden: nach der letzten Runde ist Schluss, Sieger = meiste Punkte gesamt", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "config", rounds: 1 });
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS);
  m.ride(["p1", "p2"], 30_000);
  m.ok("p1", { type: "crash", round: 1, dist: 800, score: 3000, coins: 0 });
  m.ok("p2", { type: "crash", round: 1, dist: 900, score: 2500, coins: 0 });
  eq(m.state.phase, "done");
  const res = querbeet.getResult(m.state, m.ctx);
  eq(res?.winners, ["p1"]);
});

test("Endlos: Host beendet im Rundenergebnis; Einstellungen wandern mit", () => {
  const m = makeMatch(1);
  eq(m.state.rounds, 0, "allein: endlos");
  m.ok("p1", { type: "config", mode: "tag" });
  for (let i = 1; i <= 3; i++) {
    m.ok("p1", { type: "start" });
    m.advance(START_DELAY_MS + 5000);
    m.ok("p1", { type: "crash", round: i, dist: 100 * i, score: 200 * i, coins: 0 });
    eq(m.state.phase, "board");
  }
  assert(m.move("p1", { type: "config", rounds: 1 }) !== null, "weniger Runden als schon gefahren");
  eq(querbeet.getResult(m.state, m.ctx), null);
  m.ok("p1", { type: "end" });
  eq(querbeet.getResult(m.state, m.ctx)?.winners, ["p1"]);
  eq(m.state.best.p1, 600);
  const next = makeMatch(2, querbeet.carryOver!(m.state));
  eq([next.state.mode, next.state.rounds], ["tag", 0]);
});

test("Konto-Einträge: Münzen immer, Tagesbestwert nur auf der Tagesstrecke", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS);
  m.ride(["p1"], 20_000);
  m.ok("p1", { type: "crash", round: 1, dist: 750, score: 2000, coins: 6 });
  const [a] = m.saves();
  eq(a?.data, { coins: coinsFor(750, 6), score: 2000 });
  m.ok("p1", { type: "config", mode: "tag" });
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS);
  m.ride(["p1"], 20_000);
  m.ok("p1", { type: "crash", round: 2, dist: 300, score: 900, coins: 0 });
  const [b] = m.saves();
  eq(b?.data, { coins: 3, score: 900, day: m.state.day });
});

test("Sicht: nur Erlaubtes, Serverzeit für den Countdown", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "start" });
  const v = m.view("p2");
  eq(v.now, m.ctx.now());
  assert(!("saves" in v), "keine Konto-Einträge in der Sicht");
  eq(v.hostId, "p1");
});

test("Garage: kaufen, Preise, Grundfarbe gratis, kaputte Daten", () => {
  let g = { ...emptyGarage(), coins: 500 };
  assert(ownsPaint(g, "kombi", BASE_PAINT.kombi), "Grundfarbe gehört allen");
  eq(buyError(g, "kombi", BASE_PAINT.kombi), "Hast du schon");
  eq(buyError(g, "panzer", "#e8443a"), "Unbekanntes Fahrzeug");
  eq(buyError(g, "kombi", "#123456"), "Unbekannte Lackierung");
  eq(buyError(g, "kombi", "#e8443a"), null);
  g = applyBuy(g, "kombi", "#e8443a");
  eq(g.coins, 440);
  assert(ownsPaint(g, "kombi", "#e8443a"), "gekauft");
  assert(!ownsPaint(g, "muscle", "#e8443a"), "gilt nur für dieses Fahrzeug");
  eq(buyError({ ...g, coins: 100 }, "kombi", "neon"), `Dir fehlen noch ${NEON_PRICE - 100} Münzen`);
  g = applyBuy({ ...g, coins: 1000 }, "kombi", "neon");
  eq(g.neon, ["kombi"]);
  const back = readGarage(g.coins, JSON.parse(JSON.stringify({ own: g.own, neon: g.neon })));
  eq(back, g);
  eq(readGarage(-5, { own: { kombi: ["#zzz", 4], foo: ["#e8443a"] }, neon: ["kart", "x"] }), { coins: 0, own: { kombi: [] }, neon: ["kart"] });
});

// ------------------------------------------------------------------ Lauf

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`✓ ${t.name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${t.name}\n    ${(e as Error).message}`);
  }
}
console.log(`\nQuerbeet: ${tests.length - failed}/${tests.length} Tests bestanden`);
if (failed) process.exit(1);
