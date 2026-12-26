/**
 * Logik-Tests für „Alpine Rush“ (games/alpin: server.ts, rules.ts, track.ts, physics.ts).
 *
 *   npm test
 */
import alpin, { CLOSE_MS, NO_SHOW_MS, pickPiste, STALE_MS, START_DELAY_MS, type Move, type State } from "../games/alpin/server";
import { clampFinish, fmtTime, MISS_PENALTY_MS, PISTE_IDS, PISTEN } from "../games/alpin/rules";
import { buildTrack } from "../games/alpin/track";
import { laneOf, newSkier, step, type Ev } from "../games/alpin/physics";
import { pilot } from "./alpin-pilot";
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

function match(n = 2, carry: unknown = null) {
  let clock = 1_800_000_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `S${i + 1}`, seat: i })),
    random: () => 0.6,
    now: () => clock,
    hostId: "p1",
    carry,
  };
  let state: State = structuredClone(alpin.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
      const dl = alpin.nextDeadline!(state, ctx);
      if (dl !== null && dl <= clock) {
        state = structuredClone(alpin.onTimeout!(state, ctx));
        const next = alpin.nextDeadline!(state, ctx);
        assert(next === null || next > clock, "Deadline muss nach onTimeout in der Zukunft liegen");
      }
    },
    move(id: string, move: unknown): string | null {
      const err = alpin.validateMove(state, id, move, ctx);
      if (!err) state = structuredClone(alpin.applyMove(state, id, move as Move, ctx));
      return err;
    },
    ok(id: string, move: unknown) {
      const err = m.move(id, move);
      if (err) throw new Error(`${JSON.stringify(move)} von ${id}: ${err}`);
    },
    no(id: string, move: unknown) {
      assert(m.move(id, move) !== null, `${JSON.stringify(move)} von ${id} hätte abgelehnt werden müssen`);
    },
  };
  return m;
}
const fin = (round: number, ms: number, missed = 0, style = 500) => ({ type: "finish", round, ms, missed, style, kmh: 110 });

// ------------------------------------------------------------------ Server

test("Abstimmung: Mehrheit, dann Host, dann Los", () => {
  eq(pickPiste({ p1: "familie", p2: "nacht", p3: "nacht" }, "p1", () => 0), "nacht");
  eq(pickPiste({ p1: "slalom", p2: "nacht" }, "p1", () => 0.99), "slalom");
  eq(pickPiste({ p2: "slalom", p3: "nacht" }, "p1", () => 0.99), "nacht");
  eq(pickPiste({}, "p1", () => 0.5), "familie");
});

test("Rechte und Formprüfung", () => {
  const m = match(2);
  m.no("p2", { type: "start" });
  m.no("p2", { type: "config", rounds: 1 });
  m.no("p1", { type: "config", rounds: 7 });
  m.no("p1", { type: "vote", piste: "mond" });
  m.no("p1", null);
  m.no("p1", { type: "quit" });
  m.no("p1", fin(1, 60_000));
  m.ok("p2", { type: "vote", piste: "slalom" });
  m.ok("p1", { type: "start" });
  eq(m.state.piste, "slalom");
  m.no("p1", { type: "vote", piste: "nacht" });
  m.no("p1", fin(2, 60_000));
  m.no("p1", { ...fin(1, 60_000), ms: "x" });
  m.no("p1", { ...fin(1, 60_000), style: NaN });
  m.no("p1", fin(1, 36_000)); // noch gar nicht so lange unterwegs
});

test("Wertung: Strafen zählen, Punkte nach Platz, Cup-Sieger", () => {
  const m = match(3);
  m.ok("p1", { type: "config", rounds: 1 });
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS);
  for (let i = 0; i < 6; i++) {
    m.advance(10_000);
    for (const p of ["p1", "p2", "p3"]) m.ok(p, { type: "progress", round: 1, d: i * 150 });
  }
  m.ok("p1", fin(1, 60_000, 3)); // 63 s
  m.advance(1500);
  m.ok("p2", fin(1, 61_400)); // 61,4 s
  m.no("p2", fin(1, 50_000));
  eq(m.state.phase, "race");
  m.ok("p3", { type: "quit" });
  eq(m.state.phase, "done");
  eq(m.state.last.map((r) => [r.id, r.points, r.fin]), [["p2", 10, true], ["p1", 8, true], ["p3", 0, false]]);
  eq(m.state.last[1]!.total, 60_000 + 3 * MISS_PENALTY_MS);
  eq(alpin.getResult(m.state, m.ctx)!.winners, ["p2"]);
  const saves = alpin.takeSaves!(m.state);
  eq(saves.length, 2);
  eq(m.state.saves.length, 0);
});

test("Zeiten lassen sich nicht schönen", () => {
  eq(clampFinish("familie", 70_000, 40_000, 0, 1).ms, 66_000);
  eq(clampFinish("familie", 70_000, 69_500, 99, 1e9), { ms: 69_500, missed: PISTEN.familie.gates, style: 60_000 });
  assert(clampFinish("nacht", 20_000, 5, 0, 0).ms >= PISTEN.nacht.minMs);
});

test("Zielschluss, Abwesende und Verbindungsabbruch", () => {
  const m = match(3);
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS + 8000);
  m.ok("p1", { type: "progress", round: 1, d: 100 });
  m.ok("p2", { type: "progress", round: 1, d: 100 });
  m.advance(NO_SHOW_MS - 8000);
  eq(m.state.runners.p3!.state, "out", "p3 hat sich nie gemeldet");
  for (let i = 0; i < 4; i++) {
    m.advance(10_000);
    m.ok("p1", { type: "progress", round: 1, d: 100 });
    m.ok("p2", { type: "progress", round: 1, d: 100 });
  }
  m.ok("p1", fin(1, 54_000));
  for (let i = 0; i < CLOSE_MS / 5000 - 1; i++) {
    m.advance(5000);
    m.ok("p2", { type: "progress", round: 1, d: 200 });
  }
  eq(m.state.phase, "race");
  m.advance(5000);
  eq(m.state.phase, "board");
  m.ok("p1", { type: "start" });
  m.advance(START_DELAY_MS + 1000);
  m.ok("p1", { type: "progress", round: 2, d: 10 });
  m.advance(STALE_MS);
  eq(m.state.phase, "board", "alle weg");
});

test("Nochmal spielen: Rennzahl, Stimmen und Rekorde bleiben", () => {
  const m = match(2);
  m.ok("p1", { type: "config", rounds: 5 });
  m.ok("p2", { type: "vote", piste: "gletscher" });
  const n = match(2, structuredClone(alpin.carryOver!(m.state)));
  eq(n.state.rounds, 5);
  eq(n.state.votes, { p2: "gletscher" });
  eq(match(1).state.rounds, 0);
  eq(match(2, { rounds: "x" }).state.rounds, 3);
});

// ------------------------------------------------------------------ Strecken

for (const id of PISTE_IDS) {
  test(`${id}: Strecke passt zu den Angaben und ist fair`, () => {
    const t = buildTrack(id);
    const info = PISTEN[id];
    eq([t.length, t.gates.length], [info.length, info.gates]);
    const u = buildTrack(id);
    eq([u.gates, u.obstacles.length, u.height(3, 777.5)], [t.gates, t.obstacles.length, t.height(3, 777.5)], "überall gleich");
    for (const g of t.gates) {
      const w = t.half(g.d) * t.k(g.d);
      assert(Math.abs(g.x - t.cx(g.d)) + g.hw <= w + 1.5, `Tor bei ${g.d} liegt neben der Piste`);
      assert(!t.obstacles.some((o) => Math.abs(o.d - g.d) < 5 && Math.abs(o.x - g.x) < g.hw), `Hindernis im Tor bei ${g.d}`);
    }
    for (let d = -80; d < t.dMax; d += 7) for (const n of [-240, -30, -8, 0, 8, 30, 240]) assert(Number.isFinite(t.height(t.toX(n, d), d)), `Höhe bei ${d}`);
    // Startplätze liegen auf der Piste
    for (let i = 0; i < 8; i++) assert(Math.abs(laneOf(i, 8)) < t.half(0) - 1);
  });

  test(`${id}: Autopilot kommt ins Ziel, Physik bleibt im Rahmen`, () => {
    const t = buildTrack(id);
    const s = newSkier(t);
    let top = 0;
    const evs: Ev[] = [];
    for (let i = 0; i < 60 * 180 && s.finished === null; i++) {
      step(t, s, pilot(t, s), evs);
      top = Math.max(top, Math.hypot(s.vx, s.vd));
      assert(Number.isFinite(s.x + s.d + s.y + s.vx + s.vd), "Zahl kaputt");
      assert(s.y >= t.height(s.x, s.d) - 0.5, `im Schnee versunken bei ${s.d}`);
    }
    assert(s.finished !== null, "nicht im Ziel");
    const ms = s.finished * 1000;
    assert(ms > info(id).minMs * 1.1 && ms < 130_000, `Zeit ${ms}`);
    assert(top < 60, `zu schnell: ${top}`);
    eq(s.passed + s.missed, t.gates.length);
    assert(s.passed / t.gates.length > 0.6, `nur ${s.passed} Tore`);
    const air = Math.max(0, ...evs.map((e) => (e.t === "land" ? e.air : 0)));
    assert(air > 0.5 && air < 3, `Luftzeit ${air}`);
  });
}
const info = (id: (typeof PISTE_IDS)[number]) => PISTEN[id];

test("Frontal in den Fels: Sturz, dann geht es weiter", () => {
  const t = buildTrack("nacht");
  const o = t.obstacles.find((x) => x.kind === "rock" && Math.abs(x.x - t.cx(x.d)) < 9 && x.d > 200)!;
  const s = newSkier(t);
  Object.assign(s, { d: o.d - 6, x: o.x, vd: 28, vx: 0, y: t.height(o.x, o.d - 6) });
  const evs: Ev[] = [];
  const idle = { steer: 0, tuck: false, brake: false, jump: false };
  for (let i = 0; i < 60 && !s.fall; i++) step(t, s, idle, evs);
  assert(evs.some((e) => e.t === "crash"));
  for (let i = 0; i < 130; i++) step(t, s, idle, evs);
  assert(s.fall === 0 && s.vd > 9, `fährt weiter (Sturz ${s.fall}, ${s.vd} m/s, ${s.vx} quer, neben der Piste ${s.deep})`);
  eq(evs.filter((e) => e.t === "crash").length, 1);
});

test("Zeitformat", () => eq([fmtTime(73_456), fmtTime(5_004), fmtTime(59_999)], ["1:13,46", "0:05,00", "1:00,00"]));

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
console.log(`\nAlpine Rush: ${tests.length - failed}/${tests.length} Tests bestanden`);
if (failed) process.exit(1);
