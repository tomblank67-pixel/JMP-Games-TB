/**
 * Logik-Tests für „Fuchs im Anflug“ (games/fuchs/server.ts, logic.ts).
 *
 *   npm test
 */
import fuchs, { type Move, type State } from "../games/fuchs/server";
import { GRACE, IDEAL, LATE, LOW, advance, aliveSeats, cloneFlight, newFlight, pose, press, type Flight } from "../games/fuchs/logic";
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

let clock = 1_000_000;
let rseed = 1;
const ctxFor = (n: number, carry: unknown = null): GameContext => ({
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `S${i + 1}`, seat: i })),
  random: () => {
    rseed = (Math.imul(rseed, 1103515245) + 12345) & 0x7fffffff;
    return rseed / 0x80000000;
  },
  now: () => clock,
  hostId: "p1",
  carry,
});
const go = (s: State, id: string, m: Move, c: GameContext): State => {
  const err = fuchs.validateMove(s, id, m, c);
  if (err) throw new Error(err);
  return fuchs.applyMove(s, id, m, c);
};
const four = (seed: number, kind: "bot" | "human" = "human") => newFlight([kind, kind, kind, kind], seed, "normal", "normal", 0);

test("Flugbahn: beginnt und endet richtig, bleibt stetig, am Ziel tief", () => {
  let turns = 0;
  let loops = 0;
  for (let seed = 1; seed < 60; seed++) {
    const f = four(seed);
    for (let i = 0; i < 25 && f.winner === null; i++) {
      const s = f.seg;
      const end = pose(s, s.T);
      const d = (((end.a - s.target) % 4) + 4) % 4;
      assert(Math.min(d, 4 - d) < 1e-6, "Ankunft genau an der Station");
      assert(Math.abs(end.h - LOW) < 0.01, `am Ziel tief (${end.h})`);
      if (s.turn) turns++;
      if (s.loop) loops++;
      let last = pose(s, s.t0);
      for (let t = s.t0; t < s.T + 200; t += 8) {
        const p = pose(s, t);
        assert(Number.isFinite(p.a + p.h + p.pitch + p.roll), "keine NaN");
        assert(Math.abs(p.a - last.a) < 0.05 && Math.abs(p.h - last.h) < 0.4, `Sprung in der Bahn (${s.kind})`);
        last = p;
      }
      const at = s.T + IDEAL + (seed % 3 === 0 ? 60 : 0);
      const before = pose(s, at);
      assert(press(f, s.target, at), "Wippe");
      const after = pose(f.seg, at);
      assert(Math.abs(before.a - after.a) < 1e-9 && Math.abs(before.h - after.h) < 1e-9, "Übergang ohne Sprung");
      assert(f.seg.target !== s.target, "nie zweimal hintereinander dieselbe Station");
      assert(f.seg.T - f.seg.t0 > 350, "genug Zeit zum Reagieren");
    }
  }
  assert(turns > 20 && loops > 20, `Kehrtwenden ${turns}, Loopings ${loops}`);
});

test("Server und Browser rechnen dasselbe – egal in welchen Schritten", () => {
  for (let seed = 1; seed < 40; seed++) {
    const a = four(seed, "bot");
    const b = cloneFlight(a);
    advance(a, 400_000);
    for (let t = 0; t < 400_000 && b.winner === null; t += 37) advance(b, t);
    eq(a, b, "Zustand");
    assert(a.winner !== null, "Runde endet");
  }
});

test("Bot-Runden dauern vernünftig lange", () => {
  const len: number[] = [];
  for (let seed = 1; seed < 200; seed++) len.push(advance(four(seed, "bot"), 1e7).overAt / 1000);
  const avg = len.reduce((x, y) => x + y) / len.length;
  assert(avg > 25 && avg < 110, `Schnitt ${avg.toFixed(1)} s`);
  assert(Math.max(...len) < 300, `Maximum ${Math.max(...len)} s`);
});

test("Wippe: perfekt, gut, Streifer, zu früh sperrt, Dauerklopfen hilft nicht", () => {
  const q = (dt: number) => {
    const f = four(5);
    press(f, f.seg.target, f.seg.T + dt);
    return f.events.map((e) => `${e.type}${e.q}`).join();
  };
  eq(q(IDEAL), "flip2");
  eq(q(IDEAL + 80), "flip1");
  eq(q(-220), "flip0");
  eq(q(-300), "whiff0");
  const f = four(5);
  const { target, T } = f.seg;
  assert(press(f, target, T - 300));
  assert(!press(f, target, T - 50), "gesperrt nach zu frühem Drücken");
  advance(f, T + LATE + GRACE);
  eq(f.hens[target], 2, "Huhn weg");
});

test("Goldeier: dritter perfekter Treffer bringt ein Huhn zurück", () => {
  const f = four(9);
  const seat = f.seg.target;
  f.hens[seat] = 1;
  f.eggs[seat] = 2;
  press(f, seat, f.seg.T + IDEAL);
  eq([f.hens[seat], f.eggs[seat]], [2, 0]);
});

test("Netzweg: später Drücker mit fairem Zeitstempel zählt, zu später nicht", () => {
  const run = (delay: number) => {
    const c = ctxFor(2);
    let s = fuchs.setup(c);
    s = go(s, "p1", { type: "go" }, c);
    const seg = { ...s.flight!.seg };
    const id = s.seats[seg.target].id!;
    clock = seg.T + IDEAL + delay;
    s = go(s, id, { type: "press", at: seg.T + IDEAL }, c);
    return s.flight!.hens[seg.target];
  };
  eq(run(250), 3, "250 ms Verzögerung");
  eq(run(900), 2, "900 ms Verzögerung");
});

test("Ganze Partie mit Bots endet mit Sieger, Übertrag und Entfernen klappen", () => {
  for (const n of [1, 2, 3, 4]) {
    const c = ctxFor(n);
    let s = fuchs.setup(c);
    if (n < 4) s = go(s, "p1", { type: "config", config: { bots: 4 - n, tempo: "turbo", goal: 2 } }, c);
    s = go(s, "p1", { type: "go" }, c);
    if (n === 4) s = go(s, "p3", { type: "bail" }, c);
    for (let i = 0; i < 5000 && s.phase !== "done"; i++) {
      const d = fuchs.nextDeadline!(s, c);
      assert(d !== null, "Zeitlimit fehlt");
      clock = Math.max(clock + 1, d);
      s = fuchs.onTimeout!(s, c);
      const d2 = fuchs.nextDeadline!(s, c);
      assert(d2 === null || d2 > clock, "Zeitlimit wandert weiter");
    }
    const r = fuchs.getResult(s, c);
    assert(r, "Ergebnis");
    eq(Math.max(...s.wins), 2);
    const next = fuchs.setup(ctxFor(1, fuchs.carryOver!(s)));
    assert(next.config.bots >= 1 && next.config.bots <= 3);
    if (n < 4) eq(next.config.tempo, "turbo");
  }
});

test("Ungültige Züge werden abgelehnt", () => {
  const c = ctxFor(2);
  const s = fuchs.setup(c);
  const bad: [string, unknown][] = [
    ["p1", null],
    ["p1", { type: "x" }],
    ["p2", { type: "go" }],
    ["p2", { type: "config", config: { bots: 1 } }],
    ["p1", { type: "config", config: { bots: 3 } }],
    ["p1", { type: "config", config: { bots: 0.5 } }],
    ["p1", { type: "config", config: { tempo: "warp" } }],
    ["p1", { type: "press", at: "jetzt" }],
    ["p1", { type: "press", at: Infinity }],
    ["p1", { type: "next" }],
  ];
  for (const [id, m] of bad) assert(fuchs.validateMove(s, id, m, c) !== null, JSON.stringify(m));
  const f: Flight = four(3);
  eq(aliveSeats(f).length, 4);
});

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
console.log(`fuchs: ${tests.length - failed}/${tests.length} ok`);
if (failed) process.exit(1);
