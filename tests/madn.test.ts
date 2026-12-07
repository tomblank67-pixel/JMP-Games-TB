/**
 * Logik-Tests für „Mensch ärgere dich nicht“ (games/madn/*).
 *
 *   npm test
 *
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht
 * (validateMove → applyMove → getResult / nextDeadline → onTimeout, Zustand per structured clone).
 */
import madn, { type Move, type State } from "../games/madn/server";
import { layout, spotPoint, armsFor } from "../games/madn/board";
import { PIECES, fieldOf, legalMoves, rollsAllowed, trackLen, type Arms, type SeatCore } from "../games/madn/rules";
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

function makeCtx(n: number, seed = 1, carry: unknown = null): GameContext & { clock: number } {
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler ${i + 1}`, seat: i }));
  const ctx = {
    players,
    random: seeded(seed),
    clock: 1_000_000,
    now: () => ctx.clock,
    hostId: "p1",
    carry,
  };
  return ctx;
}

function move(state: State, pid: string, m: Move, ctx: GameContext): State {
  const err = madn.validateMove(state, pid, m, ctx);
  if (err) throw new Error(`Zug abgelehnt (${JSON.stringify(m)}): ${err}`);
  return structuredClone(madn.applyMove(state, pid, m as Move, ctx));
}

/** Prüft Grundregeln des Zustands */
function checkInvariants(s: State) {
  const L = trackLen(s.arms);
  const fields = new Map<number, string>();
  s.seats.forEach((seat, si) => {
    eq(seat.pieces.length, PIECES, "Figuren");
    const goals = new Set<number>();
    seat.pieces.forEach((p, pi) => {
      assert(Number.isInteger(p.pos) && p.pos >= -1 && p.pos < L + PIECES, `Position ${p.pos}`);
      if (p.pos >= L) {
        assert(!goals.has(p.pos), "zwei Figuren auf einem Zielfeld");
        goals.add(p.pos);
      } else if (p.pos >= 0) {
        const f = fieldOf(seat.arm, p.pos, s.arms);
        assert(!fields.has(f), `Feld ${f} doppelt belegt (${fields.get(f)} und ${si}.${pi})`);
        fields.set(f, `${si}.${pi}`);
      }
    });
  });
  for (const b of s.blocks) assert(b >= 0 && b < L && b % 10 !== 0, "Mystery-Würfel auf ungültigem Feld");
}

// ------------------------------------------------------------------ Geometrie

for (const arms of [4, 6] as Arms[]) {
  test(`Brett ${arms}: alle Felder getrennt, Laufweg lückenlos`, () => {
    const lay = layout(arms);
    eq(lay.track.length, arms * 10);
    const pts = [...lay.track, ...lay.goal.flat(), ...lay.house.flat()];
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
        assert(d > 0.85, `Felder ${i}/${j} zu nah (${d.toFixed(2)})`);
      }
    for (let i = 0; i < lay.track.length; i++) {
      const a = lay.track[i];
      const b = lay.track[(i + 1) % lay.track.length];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      assert(d > 0.95 && d < 1.05, `Schritt ${i}→${i + 1} hat Länge ${d.toFixed(2)}`);
    }
    // Zieleingang (Feld vor dem Ziel) grenzt an das erste Zielfeld
    for (let k = 0; k < arms; k++) {
      const entry = spotPoint(lay, `t${fieldOf(k, trackLen(arms) - 1, arms)}`);
      const g0 = lay.goal[k][0];
      assert(Math.abs(Math.hypot(entry.x - g0.x, entry.y - g0.y) - 1) < 0.01, "Ziel nicht am Eingang");
    }
  });
}

test("4er-Brett entspricht dem klassischen Kreuz", () => {
  const lay = layout(4);
  const r = (n: number) => Math.round(n * 1000) / 1000 + 0;
  // Startfeld von Arm 0 (unten) liegt bei (−1, 5), Ziel bei (0, 4 … 1)
  eq([r(lay.track[0].x), r(lay.track[0].y)], [-1, 5]);
  eq(lay.goal[0].map((p) => [r(p.x), r(p.y)]), [[0, 4], [0, 3], [0, 2], [0, 1]]);
});

test("Arm-Verteilung", () => {
  eq(armsFor(4, 2), [0, 2]);
  eq(armsFor(6, 3), [0, 2, 4]);
  eq(armsFor(6, 6), [0, 1, 2, 3, 4, 5]);
});

// ------------------------------------------------------------------ Regeln

function seats(arms: Arms, ...positions: number[][]): SeatCore[] {
  const list = armsFor(arms, positions.length);
  return positions.map((ps, i) => ({ arm: list[i], pieces: ps.map((pos) => ({ pos, shield: false })) }));
}

test("3 Würfe, wenn alle im Haus", () => {
  const s = seats(4, [-1, -1, -1, -1], [-1, -1, -1, -1]);
  eq(rollsAllowed(s, 0, 4), 3);
  eq(legalMoves(s, 0, 5, 4), []);
  eq(legalMoves(s, 0, 6, 4).length, 1);
});

test("3 Würfe auch mit aufgerückten Figuren im Ziel", () => {
  const s = seats(4, [-1, -1, 43, 42], [-1, -1, -1, -1]);
  eq(rollsAllowed(s, 0, 4), 3);
  const t = seats(4, [-1, -1, 43, 41], [-1, -1, -1, -1]);
  eq(rollsAllowed(t, 0, 4), 1, "Lücke im Ziel → 1 Wurf");
});

test("Bei 6 muss raus, Startfeld räumen", () => {
  const s = seats(4, [-1, -1, 10, 20], [-1, -1, -1, -1]);
  eq(legalMoves(s, 0, 6, 4).map((o) => o.to), [0]);
  const t = seats(4, [0, -1, 10, 20], [-1, -1, -1, -1]);
  eq(legalMoves(t, 0, 6, 4).map((o) => o.piece), [0], "Startfeld besetzt → räumen");
  eq(legalMoves(t, 0, 3, 4).map((o) => o.piece), [0]);
});

test("Schlagzwang", () => {
  // Spieler 0 auf 5 und 12; Gegner (Arm 2) auf globalem Feld 15 → Figur auf 12 schlägt mit 3
  const s = seats(4, [5, 12, 41, 40], [posAtArm2(15), -1, -1, -1]);
  const opts = legalMoves(s, 0, 3, 4);
  eq(opts.map((o) => o.piece), [1]);
  eq(opts[0].capture, { seat: 1, piece: 0 });
});
function posAtArm2(field: number) {
  return (field - 20 + 40) % 40;
}

test("Kein Überspringen im Ziel, nicht über das Ziel hinaus", () => {
  const s = seats(4, [38, 41, -1, -1], [-1, -1, -1, -1]);
  // 38 + 3 = 41 (besetzt), 38 + 4 = 42 (würde 41 überspringen), 38 + 2 = 40 ok
  eq(legalMoves(s, 0, 3, 4).map((o) => o.piece), [], "38→41 verboten, 41→44 verboten");
  eq(legalMoves(s, 0, 2, 4).map((o) => [o.piece, o.to]), [[0, 40], [1, 43]]);
  eq(legalMoves(s, 0, 4, 4).map((o) => o.piece), []);
});

test("Schutzschild verhindert Schlagen", () => {
  const s = seats(4, [5, -1, -1, -1], [posAtArm2(8), -1, -1, -1]);
  s[1].pieces[0].shield = true;
  eq(legalMoves(s, 0, 3, 4), []);
});

// ------------------------------------------------------------------ Ablauf

test("Vorbereitung: Bots, Gäste, Modus, nur Host", () => {
  const ctx = makeCtx(1);
  let s = madn.setup(ctx);
  eq(s.phase, "prep");
  assert(madn.validateMove(s, "p1", { type: "start" }, ctx), "allein darf nicht starten");
  s = move(s, "p1", { type: "add", kind: "bot" }, ctx);
  s = move(s, "p1", { type: "add", kind: "local", name: "  Oma   Erna " }, ctx);
  eq(s.extras.map((e) => e.name), ["Robo-Rudi", "Oma Erna"]);
  eq(s.extras[1].owner, "p1");
  s = move(s, "p1", { type: "mode", mode: "chaos" }, ctx);
  s = move(s, "p1", { type: "start" }, ctx);
  eq(s.phase, "play");
  eq(s.arms, 4);
  eq(s.seats.map((x) => x.arm), [0, 1, 2]);
  eq(s.blocks.length, 2);
  checkInvariants(s);
});

test("Nur der Besitzer des Platzes würfelt", () => {
  const ctx = makeCtx(2);
  let s = madn.setup(ctx);
  s = move(s, "p1", { type: "start" }, ctx);
  const cur = s.seats[s.turn].owner!;
  const other = cur === "p1" ? "p2" : "p1";
  assert(madn.validateMove(s, other, { type: "roll" }, ctx), "Fremder darf nicht würfeln");
  assert(madn.validateMove(s, cur, { type: "move", piece: 0 }, ctx), "erst würfeln");
  eq(madn.validateMove(s, cur, { type: "roll" }, ctx), null);
  assert(madn.validateMove(s, cur, { type: "roll", extra: 1 } as unknown as Move, ctx) === null);
  assert(madn.validateMove(s, cur, "quatsch", ctx), "Form prüfen");
});

test("Nochmal spielen behält Modus und Bots", () => {
  const ctx = makeCtx(1);
  let s = madn.setup(ctx);
  s = move(s, "p1", { type: "add", kind: "bot" }, ctx);
  s = move(s, "p1", { type: "mode", mode: "chaos" }, ctx);
  s = move(s, "p1", { type: "board", size: 6 }, ctx);
  const carry = structuredClone(madn.carryOver!(s));
  const s2 = madn.setup(makeCtx(1, 2, carry));
  eq([s2.mode, s2.board, s2.extras.length], ["chaos", 6, 1]);
});

/** Lässt ein Spiel mit lauter Bots (bzw. Zeitüberschreitungen) bis zum Ende laufen */
function simulate(humans: number, bots: number, mode: "classic" | "chaos", board: 0 | 4 | 6, seed: number) {
  const ctx = makeCtx(humans, seed);
  let s = madn.setup(ctx);
  for (let i = 0; i < bots; i++) s = move(s, "p1", { type: "add", kind: "bot" }, ctx);
  s = move(s, "p1", { type: "mode", mode }, ctx);
  s = move(s, "p1", { type: "board", size: board }, ctx);
  s = move(s, "p1", { type: "start" }, ctx);
  let steps = 0;
  let mysteries = 0;
  let captures = 0;
  let lastSeq = s.seq;
  while (!madn.getResult(s, ctx)) {
    assert(++steps < 20000, "Spiel endet nicht");
    const d = madn.nextDeadline!(s, ctx);
    assert(d !== null && d > ctx.clock - 1, "keine Deadline");
    ctx.clock = d;
    s = structuredClone(madn.onTimeout!(s, ctx));
    checkInvariants(s);
    for (const f of s.fx) {
      if (f.seq <= lastSeq) continue;
      if (f.k === "mystery") mysteries++;
      if (f.k === "capture") captures++;
    }
    assert(s.fx.length === 0 || s.fx[s.fx.length - 1].seq === s.seq, "seq passt nicht");
    lastSeq = s.seq;
    const view = madn.getView(s, "p1", ctx);
    assert(JSON.stringify(view).length < 60_000, "View zu groß");
  }
  const res = madn.getResult(s, ctx)!;
  assert(res.message, "Ergebnis ohne Text");
  return { steps, mysteries, captures, arms: s.arms };
}

test("Komplette Partien (klassisch, 2–6 Plätze, 4er und 6er-Brett)", () => {
  let caps = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const n = 2 + (seed % 5);
    const r = simulate(1, n - 1, "classic", seed % 3 === 0 ? 6 : 0, seed);
    eq(r.arms, n > 4 || seed % 3 === 0 ? 6 : 4, "Brettgröße");
    caps += r.captures;
  }
  assert(caps > 0, "nie geschlagen?");
});

test("Komplette Partien im Mystery-Chaos", () => {
  let myst = 0;
  for (let seed = 100; seed < 130; seed++) myst += simulate(2, seed % 4, "chaos", 0, seed).mysteries;
  assert(myst > 20, `zu wenig Mystery-Ereignisse (${myst})`);
});

// ------------------------------------------------------------------ Runner

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`✓ ${t.name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${t.name}\n  ${(e as Error).message}`);
  }
}
console.log(failed ? `\n${failed} Test(s) fehlgeschlagen` : `\nAlle ${tests.length} madn-Tests grün`);
if (failed) process.exit(1);
