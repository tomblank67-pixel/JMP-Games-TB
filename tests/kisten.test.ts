/**
 * Logik-Tests für „Kistenrausch“ (games/kisten/server.ts + items.ts).
 *
 *   npm test
 *
 * Mini-Harness wie in den anderen Tests: bildet nach, was src/room.ts mit einem Spiel macht.
 */
import kisten, { AUTO_PULL_MS, BUDGET_OPTIONS, REVEAL_MS, SPIN_MS, duelTotals, type Move, type State, type View } from "../games/kisten/server";
import { DAILY_BUDGET, berlinDay, nextReset, spend } from "../games/kisten/daily";
import { WHEEL_MIN_STAKE, WHEEL_TIERS, wheelChances, wheelExpected, wheelOutcome } from "../games/kisten/wheel";
import {
  CASES,
  CONDITIONS,
  RARITIES,
  SAVE_MIN_RARITY,
  SELL_RATE,
  SKINS,
  caseContents,
  conditionOf,
  money,
  rollDrop,
  rollOfRarity,
  sellValue,
  skinById,
  TRUMPS,
  TRUMP_LIMIT,
  TRUMP_RARITY,
  TRUMP_VALUE,
  isSavedDrop,
  isTrump,
  trumpDrop,
} from "../games/kisten/items";
import { caseSvg, itemSvg } from "../games/kisten/client-art";
import { ALBUM_ALL, ALBUM_ALL_BONUS, ALBUM_TOTAL, albumBonus, albumHave, albumSet, allComplete, canClaim, caseComplete, claimable, mythicSet, summarize } from "../games/kisten/album";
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
    eq(t[4].length, 24, `${c.id} Mythisch-Pool`);
    assert(!t.flat().some((x) => x.rarity === TRUMP_RARITY), `${c.id}: Trumpf gehört in keine Kiste`);
  }
  const sum = RARITIES.reduce((a, r) => a + r.chance, 0);
  assert(Math.abs(sum - 1) < 1e-9, `Chancen summieren zu ${sum}`);
});

test("Katalog 2.0: 11 Kisten, neue Modelle in Kisten, jedes Bild lässt sich zeichnen", () => {
  eq(CASES.length, 11);
  for (const m of ["wolf", "hornisse", "baer", "dachs", "armbrust", "katana", "kralle", "beil"]) {
    assert(SKINS.some((s) => s.model === m && s.rarity < TRUMP_RARITY), `Modell ${m} kommt in keiner Kiste vor`);
  }
  for (const s of SKINS) {
    const svg = itemSvg(s, { seed: 123, wear: 0.5, shimmer: true });
    assert(svg.startsWith("<svg") && !svg.includes("undefined") && !svg.includes("NaN"), `Bild kaputt: ${s.id}`);
  }
  for (const c of CASES) {
    const svg = caseSvg(c);
    assert(!svg.includes("undefined") && !svg.includes("NaN"), `Kiste kaputt: ${c.id}`);
  }
});

test("Trumpf: drei Waffen, fester Wert, unverkäuflich, Nummer geprüft", () => {
  eq(TRUMPS.length, 3);
  for (const t of TRUMPS) {
    assert(isTrump(t.id) && skinById(t.id) === t && t.rarity === TRUMP_RARITY);
    const d = trumpDrop(t.id, 2, "neon", seeded(5), 1, 0);
    eq(d.value, TRUMP_VALUE);
    assert(d.shimmer && d.wear < 0.07 && d.serial === 2 && d.case === "neon");
    const { id: _id, ...saved } = d;
    assert(isSavedDrop(saved));
    eq(sellValue(saved), 0, "Trumpf nicht verkaufbar");
    assert(!isSavedDrop({ ...saved, serial: TRUMP_LIMIT + 1 }), "Nummer über Limit");
    assert(!isSavedDrop({ ...saved, serial: 1.5 }), "Nummer keine ganze Zahl");
  }
  // normale Kisten ziehen nie Trumpf
  const rnd = seeded(9);
  for (let i = 0; i < 20_000; i++) assert(!isTrump(rollDrop("pharao", rnd, i, 0).skin));
  eq(RARITIES[TRUMP_RARITY].chance, 0);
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
  eq(m3.state.settings.mode, "taeglich");
});

// ------------------------------------------------------------------ Duell

/** Duell bis zum Ende spielen: jede Runde öffnen alle selbst, dann Walze + Pause abwarten */
function playDuel(m: ReturnType<typeof makeMatch>, ids: string[]) {
  while (m.state.phase === "duell") {
    for (const id of ids) {
      m.advance(300);
      m.ok(id, { type: "pull" });
    }
    m.at(m.deadline()!);
    m.timeout();
  }
}

test("Duell: jeder öffnet selbst, Runde wartet auf alle", () => {
  const m = makeMatch(3, { seed: 7 });
  m.ok("p1", { type: "settings", settings: { mode: "duell", rounds: 3, duelCase: "galaxie" } });
  m.ok("p1", { type: "start" });
  eq(m.state.phase, "duell");
  eq(m.state.rounds.length, 1);
  eq(Object.keys(m.state.rounds[0].drops).length, 0, "nichts automatisch");
  assert(m.move("p1", { type: "open", case: "galaxie" }) !== null, "Frei-Zug im Duell");
  m.ok("p2", { type: "pull" });
  assert(m.move("p2", { type: "pull" }) !== null, "zweimal");
  eq(m.state.rounds[0].drops.p2.at, m.now);
  eq(m.view("p1").autoAt, m.state.rounds[0].openAt + AUTO_PULL_MS);
  m.advance(5000);
  m.timeout();
  eq(m.state.rounds.length, 1, "wartet auf p1, p3");
  m.ok("p1", { type: "pull" });
  m.ok("p3", { type: "pull" });
  eq(m.view("p1").autoAt, null);
  eq(m.deadline(), m.now + SPIN_MS.normal + REVEAL_MS);
  m.at(m.deadline()!);
  m.timeout();
  eq(m.state.rounds.length, 2);
  eq(m.state.rounds[1].case, "galaxie");
  playDuel(m, ["p1", "p2", "p3"]);
  eq(m.state.phase, "done");
  eq(m.state.rounds.length, 3);
  eq(m.deadline(), null);
  const totals = duelTotals(m.state.rounds);
  const max = Math.max(...Object.values(totals));
  const res = m.result()!;
  for (const w of res.winners) eq(totals[w], max);
  assert(/gewinnt/.test(res.message ?? ""));
});

test("Duell: Trödler öffnen nach Zeitlimit automatisch", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "settings", settings: { mode: "duell", rounds: 3 } });
  m.ok("p1", { type: "start" });
  m.ok("p1", { type: "pull" });
  m.at(m.state.rounds[0].openAt + AUTO_PULL_MS);
  m.timeout();
  assert(m.state.rounds[0].drops.p2, "p2 automatisch geöffnet");
  eq(m.state.rounds.length, 1, "erst noch Walze + Pause");
});

test("Duell: Sieger bekommt alle Drops der Partie (genau einmal), ab 2 Spielern", () => {
  let checked = 0;
  for (let seed = 1; seed < 400 && checked < 5; seed++) {
    const m = makeMatch(2, { seed });
    m.ok("p1", { type: "settings", settings: { mode: "duell", rounds: 10, duelCase: "drache" } });
    m.ok("p1", { type: "start" });
    playDuel(m, ["p1", "p2"]);
    const rare = m.state.rounds.flatMap((r) => Object.values(r.drops));
    const saves = m.saves();
    eq(saves.length, rare.length, "alle gespeichert");
    eq(m.saves().length, 0, "zweites Abholen leer");
    if (!rare.length) continue;
    checked++;
    const winners = m.result()!.winners;
    for (const s of saves) {
      assert(winners.includes(s.playerId), "nur Sieger bekommen etwas");
      assert((s.data as { id?: number }).id === undefined, "laufende Nummer nicht speichern");
      assert(JSON.stringify(s.data).length < 2048);
    }
    eq(Object.values(m.view("p1").prizes).flat().length, rare.length);
  }
  assert(checked >= 3, `zu wenige Partien: ${checked}`);
});

test("Duell allein: kein Gewinn fürs Inventar", () => {
  for (let seed = 1; seed < 60; seed++) {
    const m = makeMatch(1, { seed });
    m.ok("p1", { type: "settings", settings: { mode: "duell", rounds: 10, duelCase: "drache" } });
    m.ok("p1", { type: "start" });
    playDuel(m, ["p1"]);
    eq(m.saves().length, 0);
  }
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

test("Frei und Tageskisten-Raum speichern nichts", () => {
  const m = makeMatch(2, { seed: 11 });
  m.ok("p1", { type: "settings", settings: { mode: "frei", budget: 25000 } });
  m.ok("p1", { type: "start" });
  for (let i = 0; i < 100; i++) {
    m.advance(1000);
    m.ok("p1", { type: "open", case: "neon" });
    eq(m.saves().length, 0);
  }
  const t = makeMatch(2);
  t.ok("p1", { type: "start" });
  eq(t.state.phase, "taeglich");
  assert(t.move("p1", { type: "open", case: "neon" }) !== null, "Tageskisten laufen übers Konto");
  assert(t.move("p2", { type: "end" }) !== null, "nur Host");
  t.ok("p1", { type: "end" });
  eq(t.state.phase, "done");
  eq(t.result()!.winners, []);
  eq(t.saves().length, 0);
});

test("Tageskisten: Tag und Mitternacht in deutscher Zeit", () => {
  eq(DAILY_BUDGET, 20000, "200 Münzen pro Tag");
  // 8.12.2026 23:30 MEZ = 22:30 UTC
  const t = Date.UTC(2026, 11, 8, 22, 30);
  eq(berlinDay(t), "2026-12-08");
  eq(berlinDay(t + 31 * 60_000), "2026-12-09");
  eq(nextReset(t), Date.UTC(2026, 11, 8, 23, 0));
  // Sommerzeit: 1.7. 00:10 MESZ = 30.6. 22:10 UTC
  eq(berlinDay(Date.UTC(2026, 5, 30, 22, 10)), "2026-07-01");
});

test("Münzen: erst Tagesbudget, dann Sparkonto", () => {
  eq(spend(500, 0, 100), { dailyLeft: 400, bank: 0 });
  eq(spend(50, 300, 100), { dailyLeft: 0, bank: 250 });
  eq(spend(0, 99, 100), null);
});

test("Schnellverkauf: 90 % vom Katalogwert, gespeicherter Wert egal", () => {
  const d = rollDrop("drache", seeded(7), 1, 0);
  const { id: _id, ...saved } = d;
  eq(sellValue(saved), Math.round(d.value * SELL_RATE));
  eq(sellValue({ ...saved, value: 99_999_999 }), Math.round(d.value * SELL_RATE), "manipulierter Wert zählt nicht");
});

test("Glücksrad: mehr Einsatz = größere Chance, Erwartung unter Verkaufswert", () => {
  let prev = -1;
  for (const stake of [WHEEL_MIN_STAKE, 1000, 5000, 20000, 100000, 1_000_000]) {
    const c = wheelChances(stake);
    const sum = c.tiers.reduce((a, b) => a + b, 0) + c.consolation;
    assert(Math.abs(sum - 1) < 1e-9, "Summe 1");
    assert(c.tiers[0] >= prev, "Mythisch-Chance wächst");
    prev = c.tiers[0];
    assert(wheelExpected(stake) < stake * SELL_RATE, `Erwartung ${wheelExpected(stake)} < Verkauf bei ${stake}`);
    for (let i = 0; i < WHEEL_TIERS.length; i++) assert(c.tiers[i] <= WHEEL_TIERS[i].cap + 1e-12, "Deckel");
  }
  eq(wheelOutcome(1_000_000, 0), 4);
  eq(wheelOutcome(1_000_000, 0.999), 0);
  eq(wheelOutcome(WHEEL_MIN_STAKE, 0.5), 0);
  const prize = rollOfRarity("drache", 4, seeded(3), 1, 0);
  eq(skinById(prize.skin)!.rarity, 4);
});

test("Sammelalbum: Pflicht-Seite, Bonus-Seiten, Belohnungen", () => {
  assert(ALBUM_TOTAL === CASES.length * 14, `Album-Summe ${ALBUM_TOTAL}`);
  for (const c of CASES) {
    const set = albumSet(c.id);
    assert(set.every((s) => s.rarity <= 3 && s.case === c.id), "Pflicht-Seite nur Standard … Legendär");
    assert(mythicSet(c.id).every((s) => s.rarity === 4), "Bonus-Seite nur Mythisch");
    assert(albumBonus(c.id) === c.price * 150, "Belohnung = 150 × Preis");
  }
  assert(albumBonus(ALBUM_ALL) === ALBUM_ALL_BONUS && albumBonus("gibtsnicht") === 0, "Sonder-Belohnungen");

  const werk = albumSet("werkstatt").map((s) => s.id);
  // doppelte und unbekannte IDs zählen nicht, Mythisch/Trumpf getrennt
  const a = summarize([...werk.slice(0, 5), werk[0], "quatsch", mythicSet("neon")[0].id, TRUMPS[0].id], []);
  assert(a.have.werkstatt === 5 && a.mythic.neon === 1 && a.trumps === 1, JSON.stringify(a));
  assert(albumHave(a) === 5 && !caseComplete(a, "werkstatt") && claimable(a).length === 0, "noch nicht komplett");
  assert(!canClaim(a, "werkstatt"), "unvollständig → keine Belohnung");

  const full = summarize(werk, []);
  assert(caseComplete(full, "werkstatt") && claimable(full).join() === "werkstatt", "komplett → abholbar");
  assert(canClaim(full, "werkstatt") && !canClaim(full, ALBUM_ALL) && !canClaim(full, "neon"), "nur diese Kiste");
  const got = summarize(werk, ["werkstatt"]);
  assert(!canClaim(got, "werkstatt") && claimable(got).length === 0, "nur einmal abholbar");

  const everything = summarize(CASES.flatMap((c) => albumSet(c.id).map((s) => s.id)), []);
  assert(allComplete(everything) && claimable(everything).length === CASES.length + 1, "alles komplett → Meister");
  assert(canClaim(everything, ALBUM_ALL) && !canClaim(summarize([], [ALBUM_ALL]), ALBUM_ALL), "Meister-Belohnung");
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
