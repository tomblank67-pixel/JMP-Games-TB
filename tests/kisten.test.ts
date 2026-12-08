/**
 * Logik-Tests für „Kistenrausch“ (games/kisten/server.ts + items.ts).
 *
 *   npm test
 *
 * Mini-Harness wie in den anderen Tests: bildet nach, was src/room.ts mit einem Spiel macht.
 */
import kisten, { BUDGET_OPTIONS, COUNTDOWN_MS, REVEAL_MS, SPIN_MS, duelTotals, type Move, type State, type View } from "../games/kisten/server";
import {
  CASES,
  CONDITIONS,
  RARITIES,
  SAVE_MIN_RARITY,
  SKINS,
  caseContents,
  conditionOf,
  money,
  rollDrop,
  skinById,
} from "../games/kisten/items";
import type { GameContext } from "../games/types";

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

function makeMatch(playerCount = 2, opts: { seed?: number; carry?: unknown } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(kisten.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    get now() {
      return clock;
    },
    at(ms: number) {
      clock = ms;
    },
    advance(ms: number) {
      clock += ms;
    },
    move(pid: string, move: unknown): string | null {
      const err = kisten.validateMove(state, pid, move, ctx);
      if (err) return err;
      state = structuredClone(kisten.applyMove(state, pid, move as Move, ctx));
      return null;
    },
    ok(pid: string, move: unknown) {
      const err = m.move(pid, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${pid} abgelehnt: ${err}`);
    },
    view: (pid: string): View => JSON.parse(JSON.stringify(kisten.getView(state, pid, ctx))),
    deadline: () => kisten.nextDeadline!(state, ctx),
    timeout() {
      const d = kisten.nextDeadline!(state, ctx);
      if (d !== null && clock >= d) state = structuredClone(kisten.onTimeout!(state, ctx));
    },
    result: () => kisten.getResult(state, ctx),
    saves: () => kisten.takeSaves!(state),
  };
  return m;
}

// ------------------------------------------------------------------ Katalog

test("Katalog: jede Kiste hat alle fünf Seltenheiten, IDs eindeutig", () => {
  eq(new Set(SKINS.map((s) => s.id)).size, SKINS.length, "doppelte Skin-IDs");
  for (const c of CASES) {
    const t = caseContents(c.id);
    for (let r = 0; r < 5; r++) assert(t[r].length > 0, `${c.id} ohne Seltenheit ${r}`);
    eq(t[4].length, 15, `${c.id} Mythisch-Pool`);
  }
  const sum = RARITIES.reduce((a, r) => a + r.chance, 0);
  assert(Math.abs(sum - 1) < 1e-9, `Chancen summieren zu ${sum}`);
});

test("Zustand: Grenzen", () => {
  eq(conditionOf(0).name, "Fabrikneu");
  eq(conditionOf(0.0699).name, "Fabrikneu");
  eq(conditionOf(0.07).name, "Kaum benutzt");
  eq(conditionOf(0.999).name, "Ramponiert");
  const w = CONDITIONS.reduce((a, c) => a + c.weight, 0);
  assert(Math.abs(w - 1) < 1e-9);
});

test("rollDrop: Verteilung ungefähr wie angegeben, Werte plausibel", () => {
  const rnd = seeded(42);
  const n = 200_000;
  const counts = [0, 0, 0, 0, 0];
  let value = 0;
  let shimmer = 0;
  for (let i = 0; i < n; i++) {
    const d = rollDrop("neon", rnd, i, 0);
    const s = skinById(d.skin)!;
    assert(s.case === "neon");
    assert(d.wear >= 0 && d.wear < 1 && d.seed >= 1 && d.seed <= 1000);
    counts[s.rarity]++;
    value += d.value;
    if (d.shimmer) shimmer++;
  }
  for (let r = 0; r < 5; r++) {
    const p = counts[r] / n;
    assert(Math.abs(p - RARITIES[r].chance) < RARITIES[r].chance * 0.15 + 0.002, `Seltenheit ${r}: ${p}`);
  }
  const ev = value / n / 250;
  assert(ev > 0.5 && ev < 1.1, `Erwartungswert ${ev} vom Kistenpreis`);
  assert(Math.abs(shimmer / n - 0.1) < 0.01);
});

test("money: Format", () => {
  eq(money(0), "0,00");
  eq(money(1234), "12,34");
  eq(money(123456789), "1.234.567,89");
  eq(money(-50), "−0,50");
});

// ------------------------------------------------------------------ Vorbereitung

test("prep: nur Host stellt ein, ungültige Werte abgelehnt", () => {
  const m = makeMatch(2);
  eq(m.state.phase, "prep");
  assert(m.move("p2", { type: "settings", settings: { rounds: 3 } }) !== null);
  assert(m.move("p1", { type: "settings", settings: { rounds: 4 } }) !== null);
  assert(m.move("p1", { type: "settings", settings: { duelCase: "gibtsnicht" } }) !== null);
  assert(m.move("p1", { type: "settings", settings: { budget: 1 } }) !== null);
  assert(m.move("p1", { type: "settings", settings: { fast: "ja" } }) !== null);
  assert(m.move("p1", { type: "settings" }) !== null);
  m.ok("p1", { type: "settings", settings: { rounds: 3, duelCase: "drache", fast: true } });
  eq(m.state.settings.rounds, 3);
  eq(m.state.settings.duelCase, "drache");
  assert(m.move("p2", { type: "start" }) !== null);
  assert(m.move("p1", { type: "open", case: "neon" }) !== null, "Öffnen in prep");
  assert(m.move("p1", null) !== null);
  assert(m.move("p1", { type: "quatsch" }) !== null);
});

test("carryOver: Einstellungen bleiben für „Nochmal“", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "settings", settings: { mode: "frei", budget: BUDGET_OPTIONS[0] } });
  const carry = kisten.carryOver!(m.state);
  const m2 = makeMatch(2, { carry });
  eq(m2.state.settings.mode, "frei");
  eq(m2.state.settings.budget, BUDGET_OPTIONS[0]);
  const m3 = makeMatch(2, { carry: { settings: { mode: "kaputt" } } });
  eq(m3.state.settings.mode, "duell");
});

// ------------------------------------------------------------------ Duell

test("Duell: Runden laufen per Zeitlimit durch, Gewinner = höchste Summe", () => {
  const m = makeMatch(3, { seed: 7 });
  m.ok("p1", { type: "settings", settings: { mode: "duell", rounds: 3, duelCase: "galaxie" } });
  m.ok("p1", { type: "start" });
  eq(m.state.phase, "duell");
  eq(m.state.rounds.length, 1);
  eq(m.state.rounds[0].startAt, m.now + COUNTDOWN_MS);
  eq(Object.keys(m.state.rounds[0].drops).sort(), ["p1", "p2", "p3"]);
  assert(m.move("p1", { type: "open", case: "galaxie" }) !== null, "Öffnen im Duell");
  // Zu früh: nichts passiert
  m.advance(1000);
  m.timeout();
  eq(m.state.rounds.length, 1);
  for (let r = 1; r < 3; r++) {
    m.at(m.deadline()!);
    m.timeout();
    eq(m.state.rounds.length, r + 1);
    eq(m.state.rounds[r].case, "galaxie");
  }
  assert(m.result() === null);
  m.at(m.deadline()!);
  m.timeout();
  eq(m.state.phase, "done");
  eq(m.deadline(), null);
  const totals = duelTotals(m.state.rounds);
  const max = Math.max(...Object.values(totals));
  const res = m.result()!;
  assert(res.winners.length >= 1);
  for (const w of res.winners) eq(totals[w], max);
  assert(/gewinnt/.test(res.message ?? ""));
});

test("Duell: Rundenzeit = Walze + Pause", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "settings", settings: { fast: true } });
  m.ok("p1", { type: "start" });
  eq(m.deadline(), m.state.rounds[0].startAt + SPIN_MS.schnell + REVEAL_MS);
  const v = m.view("p2");
  eq(v.spinMs, SPIN_MS.schnell);
  eq(v.rounds.length, 1);
  eq(v.isHost, false);
});

// ------------------------------------------------------------------ Frei

test("Frei: Öffnen kostet, Abstand nötig, Pleite beendet das Spiel", () => {
  const m = makeMatch(2, { seed: 3 });
  m.ok("p1", { type: "settings", settings: { mode: "frei", budget: 2500 } });
  m.ok("p1", { type: "start" });
  eq(m.state.phase, "frei");
  eq(m.view("p1").wallets.p1.balance, 2500);
  assert(m.move("p1", { type: "open", case: "nix" }) !== null);
  m.ok("p1", { type: "open", case: "neon" });
  eq(m.state.wallets.p1.balance, 2250);
  assert(m.move("p1", { type: "open", case: "neon" }) !== null, "zu schnell");
  m.advance(1000);
  m.ok("p1", { type: "open", case: "neon" });
  // Andere sehen nur Zusammenfassung, keine Drop-Liste von p1
  const v2 = m.view("p2");
  eq(v2.myDrops.length, 0);
  eq(v2.wallets.p1.count, 2);
  eq(v2.feed.length, 2);
  eq(m.view("p1").myDrops.length, 2);
  // Zu teuer
  m.advance(1000);
  assert(m.move("p2", { type: "open", case: "drache" }) === null);
  m.advance(1000);
  assert(m.move("p2", { type: "open", case: "drache" }) === null);
  m.advance(1000);
  assert(m.move("p2", { type: "open", case: "drache" }) !== null, "Budget überzogen");
  // Alle verprassen
  for (const pid of ["p1", "p2"]) {
    while (m.state.wallets[pid].balance >= 100) {
      m.advance(1000);
      m.ok(pid, { type: "open", case: "werkstatt" });
    }
  }
  assert(m.state.endAt !== null, "Ende geplant");
  assert(m.move("p1", { type: "open", case: "werkstatt" }) !== null);
  m.at(m.state.endAt!);
  m.timeout();
  eq(m.state.phase, "done");
  const res = m.result()!;
  assert(res.winners.length >= 1);
  assert(m.state.feed.length <= 24);
});

test("Frei: Host beendet, laufende Walzen dürfen auslaufen", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "settings", settings: { mode: "frei" } });
  m.ok("p1", { type: "start" });
  m.ok("p2", { type: "open", case: "werkstatt" });
  assert(m.move("p2", { type: "end" }) !== null, "nur Host");
  m.ok("p1", { type: "end" });
  assert(m.state.endAt! > m.now, "Gnadenfrist");
  m.timeout();
  eq(m.state.phase, "frei");
  m.at(m.state.endAt!);
  m.timeout();
  eq(m.state.phase, "done");
});

test("Solo: Ergebnis mit eigenem Beutewert", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "settings", settings: { mode: "frei" } });
  m.ok("p1", { type: "start" });
  m.ok("p1", { type: "open", case: "werkstatt" });
  m.ok("p1", { type: "end" });
  m.at(m.state.endAt!);
  m.timeout();
  const r = m.result()!;
  eq(r.winners, ["p1"]);
});

// ------------------------------------------------------------------ Vitrine

test("takeSaves: nur seltene Drops, jeweils genau einmal", () => {
  const m = makeMatch(2, { seed: 11 });
  m.ok("p1", { type: "settings", settings: { mode: "frei", budget: 25000 } });
  m.ok("p1", { type: "start" });
  let rare = 0;
  const saved: { playerId: string; data: unknown }[] = [];
  for (let i = 0; i < 100; i++) {
    m.advance(1000);
    m.ok("p1", { type: "open", case: "neon" });
    m.advance(10);
    m.ok("p2", { type: "open", case: "neon" });
    saved.push(...m.saves());
  }
  for (const w of Object.values(m.state.wallets)) {
    rare += w.drops.filter((d) => skinById(d.skin)!.rarity >= SAVE_MIN_RARITY).length;
  }
  eq(saved.length, rare, "Anzahl gespeichert");
  eq(m.saves().length, 0, "zweites Abholen leer");
  for (const s of saved) {
    const d = s.data as { skin: string; id?: number };
    assert(skinById(d.skin)!.rarity >= SAVE_MIN_RARITY);
    assert(d.id === undefined, "laufende Nummer nicht speichern");
    assert(JSON.stringify(s.data).length < 2048);
  }
});

// ------------------------------------------------------------------ Runner

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`  ✓ ${t.name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${t.name}\n    ${(e as Error).message}`);
  }
}
console.log(`kisten: ${tests.length - failed}/${tests.length} Tests ok`);
if (failed) process.exit(1);
