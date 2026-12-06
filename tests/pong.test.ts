/**
 * Logik-Tests für „Vier-Eck-Pong“ (games/pong/server.ts, rules.ts, logic.ts).
 *
 *   npm test
 */
import pong, { type Move, type State, type View } from "../games/pong/server";
import { SIDES, type Side } from "../games/pong/rules";
import {
  BALL_R,
  BALL_SPEED,
  MAX_ANGLE,
  PAD_FACE,
  PAD_MAX,
  PAD_MIN,
  SIZE,
  WALL,
  botControl,
  movePad,
  newWorld,
  serve,
  stepBall,
  type GameEvent,
  type World,
} from "../games/pong/logic";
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

// ------------------------------------------------------------------ Harness

function makeMatch(playerCount = 2, carry: unknown = null) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(1),
    now: () => clock,
    hostId: "p1",
    carry,
  };
  let state: State = structuredClone(pong.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
    },
    move(playerId: string, move: unknown): string | null {
      const err = pong.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(pong.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${playerId} abgelehnt: ${err}`);
    },
    goal(side: Side, by: Side | null) {
      clock += 2000;
      m.ok("p1", { type: "goal", rally: state.rally, side, by });
    },
    view: (id: string): View => JSON.parse(JSON.stringify(pong.getView(state, id, ctx))),
    result: () => pong.getResult(state, ctx),
  };
  return m;
}

// ------------------------------------------------------------------ Server: Einrichtung

test("Standard-Sitze: 1 Spieler → gegen Bot, Seiten sind Wände", () => {
  const m = makeMatch(1);
  eq(m.state.seats.bottom, { kind: "player", id: "p1" });
  eq(m.state.seats.top.kind, "bot");
  eq(m.state.seats.left.kind, "wall");
  eq(m.state.seats.right.kind, "wall");
  eq(m.state.phase, "setup");
});

test("Standard-Sitze: 4 Spieler auf allen Seiten", () => {
  const m = makeMatch(4);
  eq(
    SIDES.map((s) => m.state.seats[s]),
    ["p1", "p2", "p3", "p4"].map((id) => ({ kind: "player" as const, id })),
  );
});

test("Nur der Host verteilt fremde Seiten und ändert Regeln", () => {
  const m = makeMatch(2);
  assert(m.move("p2", { type: "seat", side: "left", seat: { kind: "bot" } }) !== null);
  assert(m.move("p2", { type: "config", config: { mode: "points" } }) !== null);
  assert(m.move("p2", { type: "go" }) !== null);
  m.ok("p1", { type: "seat", side: "left", seat: { kind: "guest" } });
  eq(m.state.seats.left.kind, "guest");
});

test("Mitspieler nimmt sich eine freie Seite – alte Seite wird Bot", () => {
  const m = makeMatch(2);
  m.ok("p2", { type: "seat", side: "right", seat: { kind: "player", id: "p2" } });
  eq(m.state.seats.right, { kind: "player", id: "p2" });
  eq(m.state.seats.top.kind, "bot");
  // Fremde besetzte Seite geht nicht
  assert(m.move("p2", { type: "seat", side: "bottom", seat: { kind: "player", id: "p2" } }) !== null);
  // Andere Spieler darf man nicht setzen
  assert(m.move("p2", { type: "seat", side: "left", seat: { kind: "player", id: "p1" } }) !== null);
});

test("Ungültige Formen werden abgelehnt", () => {
  const m = makeMatch(2);
  for (const bad of [
    null,
    "go",
    { type: "seat", side: "mitte", seat: { kind: "bot" } },
    { type: "seat", side: "top", seat: { kind: "drache" } },
    { type: "seat", side: "top", seat: { kind: "player", id: "p9" } },
    { type: "config", config: { target: 99 } },
    { type: "config", config: { speed: "warp" } },
    { type: "nix" },
  ]) {
    assert(m.move("p1", bad) !== null, `sollte abgelehnt werden: ${JSON.stringify(bad)}`);
  }
});

test("Start braucht 2 Seiten und einen Menschen", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "seat", side: "top", seat: { kind: "wall" } });
  assert(m.move("p1", { type: "go" }) !== null);
  m.ok("p1", { type: "seat", side: "top", seat: { kind: "bot" } });
  m.ok("p1", { type: "seat", side: "bottom", seat: { kind: "bot" } });
  assert(m.move("p1", { type: "go" })?.includes("Mensch"));
  m.ok("p1", { type: "seat", side: "bottom", seat: { kind: "guest" } });
  m.ok("p1", { type: "go" });
  eq(m.state.phase, "play");
});

test("Modus-Wechsel passt das Ziel an", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "config", config: { mode: "points" } });
  eq(m.state.config.target, 7);
  m.ok("p1", { type: "config", config: { target: 11 } });
  eq(m.state.config.target, 11);
  assert(m.move("p1", { type: "config", config: { target: 3 } }) !== null, "3 gibt es nur bei Leben");
});

// ------------------------------------------------------------------ Server: Tore

test("Leben-Modus: Durchlassen kostet ein Leben, Letzter gewinnt", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "config", config: { target: 3 } });
  m.ok("p1", { type: "seat", side: "left", seat: { kind: "bot" } });
  m.ok("p1", { type: "go" });
  m.goal("top", "bottom");
  eq(m.state.lives.top, 2);
  eq(m.state.points.bottom, 1, "Treffer für den letzten Berührer");
  m.goal("top", "left");
  m.goal("top", null);
  eq(m.state.out, ["top"]);
  eq(m.state.phase, "play");
  // Ausgeschiedene Seite kann kein Tor mehr kassieren
  assert(m.move("p1", { type: "goal", rally: m.state.rally, side: "top", by: null }) !== null);
  for (let i = 0; i < 3; i++) m.goal("left", "bottom");
  eq(m.state.phase, "done");
  eq(m.state.winner, "bottom");
  eq(m.result()?.winners, ["p1"]);
});

test("Punkte-Modus: letzter Berührer punktet, Eigentor −1", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "config", config: { mode: "points", target: 5 } });
  m.ok("p1", { type: "go" });
  m.goal("top", "bottom");
  m.goal("top", "bottom");
  eq(m.state.points.bottom, 2);
  m.goal("bottom", "bottom"); // Eigentor
  eq(m.state.points.bottom, 1);
  m.goal("top", null); // niemand berührt
  eq(m.state.points.top, 0, "nicht unter 0");
  for (let i = 0; i < 4; i++) m.goal("bottom", "top");
  eq(m.state.points.top, 4);
  m.goal("bottom", "top");
  eq(m.state.phase, "done");
  eq(m.result()?.winners, ["p2"]);
});

test("Tore: nur Host, doppelte Meldung wird still ignoriert, nicht zu schnell", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "go" });
  assert(m.move("p2", { type: "goal", rally: 0, side: "top", by: null }) !== null);
  m.goal("top", "bottom");
  const lives = m.state.lives.top;
  m.ok("p1", { type: "goal", rally: 0, side: "top", by: "bottom" }); // doppelt
  eq(m.state.lives.top, lives);
  assert(m.move("p1", { type: "goal", rally: m.state.rally, side: "top", by: null }) !== null, "zu schnell");
  assert(m.move("p1", { type: "goal", rally: m.state.rally + 3, side: "top", by: null }) !== null, "falscher Wechsel");
});

test("Pause, Neustart, Beenden", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "go" });
  m.ok("p2", { type: "pause", paused: true });
  eq(m.state.paused, true);
  m.goal("top", "bottom");
  m.ok("p1", { type: "restart" });
  eq(m.state.phase, "setup");
  eq(m.state.lives.top, 5);
  m.ok("p1", { type: "go" });
  eq(m.state.round, 2);
  m.goal("top", "bottom");
  m.ok("p1", { type: "end" });
  eq(m.state.phase, "done");
  eq(m.state.winner, "bottom");
});

test("Bot gewinnt → keine Gewinner-ID, aber Meldung", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "config", config: { target: 3 } });
  m.ok("p1", { type: "go" });
  for (let i = 0; i < 3; i++) m.goal("bottom", "top");
  const r = m.result();
  eq(r?.winners, []);
  assert(r?.message?.includes("Bot"));
});

test("Nochmal spielen übernimmt Sitze und Regeln", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "seat", side: "left", seat: { kind: "bot" } });
  m.ok("p1", { type: "config", config: { mode: "points", speed: "fast" } });
  const carry = pong.carryOver!(m.state);
  const n = makeMatch(3, structuredClone(carry));
  eq(n.state.config.mode, "points");
  eq(n.state.config.speed, "fast");
  eq(n.state.seats.bottom, { kind: "player", id: "p1" });
  eq(n.state.seats.top, { kind: "player", id: "p2" });
  // p3 ist neu → bekommt eine freie Seite
  assert(SIDES.some((s) => JSON.stringify(n.state.seats[s]) === JSON.stringify({ kind: "player", id: "p3" })));
});

test("View: eigene Seite, kein goalAt", () => {
  const m = makeMatch(2);
  const v = m.view("p2");
  eq(v.mySide, "top");
  eq(v.hostId, "p1");
  assert(!("goalAt" in v));
});

// ------------------------------------------------------------------ Physik

const ALL = { bottom: true, top: true, left: true, right: true };

function ballAt(w: World, x: number, y: number, vx: number, vy: number) {
  w.ball = { x, y, vx, vy };
}

function run(w: World, secs: number, active = ALL, speed: "slow" | "normal" | "fast" = "normal"): GameEvent[] {
  const out: GameEvent[] = [];
  for (let t = 0; t < secs; t += 1 / 120) out.push(...stepBall(w, 1 / 120, { speed, active }));
  return out;
}

test("Treffer in der Mitte → fast gerade zurück", () => {
  const w = newWorld();
  ballAt(w, 500, 700, 0, 500);
  const ev = run(w, 0.8);
  const hit = ev.find((e) => e.k === "hit");
  assert(hit && hit.k === "hit" && hit.side === "bottom", "Schläger unten sollte treffen");
  assert(w.ball.vy < 0, "fliegt zurück nach oben");
  assert(Math.abs(w.ball.vx) < Math.abs(w.ball.vy) * 0.1, "fast gerade");
  eq(w.lastTouch, "bottom");
});

test("Treffer am Rand → steiler Winkel, Tempo steigt", () => {
  const w = newWorld();
  ballAt(w, 570, 800, 0, 500);
  run(w, 0.4);
  const angle = Math.atan2(Math.abs(w.ball.vx), Math.abs(w.ball.vy));
  assert(angle > MAX_ANGLE * 0.6, `Winkel zu flach: ${angle}`);
  assert(w.ball.vx > 0, "Rand rechts → nach rechts");
  assert(Math.hypot(w.ball.vx, w.ball.vy) > 500, "schneller geworden");
});

test("Tempo wächst nur bis zum Maximum", () => {
  const w = newWorld();
  w.ball.vy = 500;
  const max = BALL_SPEED.normal.max;
  for (let i = 0; i < 40; i++) {
    ballAt(w, 500, SIZE - PAD_FACE - BALL_R - 5, 0, Math.max(1, Math.hypot(w.ball.vx, w.ball.vy)));
    run(w, 0.05);
  }
  const s = Math.hypot(w.ball.vx, w.ball.vy);
  assert(s <= max + 1e-6, `zu schnell: ${s}`);
  assert(s > max * 0.95, `Maximum nicht erreicht: ${s}`);
});

test("Ball neben dem Schläger → Tor für diese Seite, letzter Berührer zählt", () => {
  const w = newWorld();
  w.lastTouch = "left";
  w.pads.bottom = PAD_MIN;
  ballAt(w, 750, 800, 0, 600);
  const ev = run(w, 1);
  const goal = ev.find((e) => e.k === "goal");
  assert(goal && goal.k === "goal");
  eq(goal.side, "bottom");
  eq(goal.by, "left");
  eq([w.ball.vx, w.ball.vy], [0, 0], "Ball steht nach Tor");
});

test("Geschlossene Bande wirft zurück statt Tor", () => {
  const w = newWorld();
  ballAt(w, 500, 500, 600, 30);
  const ev = run(w, 1.2, { bottom: true, top: true, left: false, right: false });
  assert(!ev.some((e) => e.k === "goal"), "kein Tor an der Wand");
  assert(ev.some((e) => e.k === "wall"));
  assert(w.ball.x <= SIZE - WALL - BALL_R + 1e-6);
});

test("Ecken lassen den Ball nie aus dem Feld", () => {
  const rng = seeded(7);
  for (let i = 0; i < 200; i++) {
    const w = newWorld();
    const a = rng() * Math.PI * 2;
    ballAt(w, 500, 500, Math.cos(a) * 900, Math.sin(a) * 900);
    const ev = run(w, 3, { bottom: false, top: false, left: false, right: false });
    assert(!ev.some((e) => e.k === "goal"));
    assert(w.ball.x > 0 && w.ball.x < SIZE && w.ball.y > 0 && w.ball.y < SIZE, `Ball draußen: ${JSON.stringify(w.ball)}`);
  }
});

test("Kein Endlos-Flug zwischen zwei Banden", () => {
  const w = newWorld();
  ballAt(w, 500, 500, 700, 5);
  run(w, 0.01, { bottom: true, top: true, left: false, right: false });
  run(w, 2, { bottom: true, top: true, left: false, right: false });
  const s = Math.hypot(w.ball.vx, w.ball.vy);
  assert(Math.abs(w.ball.vy) >= 0.29 * s || w.ball.vy === 0, "braucht Tempo Richtung Schläger");
});

test("Anstoß fliegt zur gewählten Seite", () => {
  for (const side of SIDES) {
    const w = newWorld();
    serve(w, side, "normal", seeded(3));
    const ev = run(w, 3);
    const first = ev.find((e) => e.k === "hit" || e.k === "goal");
    assert(first && "side" in first && first.side === side, `Anstoß zu ${side} kam bei ${JSON.stringify(first)} an`);
  }
});

test("Schläger bleibt in seinem Bereich", () => {
  const w = newWorld();
  movePad(w, "left", { dir: -1 }, 5);
  eq(w.pads.left, PAD_MIN);
  movePad(w, "left", { target: 99999 }, 5);
  eq(w.pads.left, PAD_MAX);
});

test("Bots: schwer hält länger durch als leicht, beide spielbar", () => {
  const rally = (level: "easy" | "normal" | "hard", seed: number) => {
    const rng = seeded(seed);
    let hits = 0;
    let goals = 0;
    for (let round = 0; round < 30; round++) {
      const w = newWorld();
      const noise: Record<Side, number> = { bottom: 0, top: 0, left: 0, right: 0 };
      serve(w, SIDES[round % 4], "normal", rng);
      for (let t = 0; t < 30; t += 1 / 60) {
        for (const s of SIDES) movePad(w, s, botControl(w, s, level, noise[s]), 1 / 60);
        const ev = stepBall(w, 1 / 60, { speed: "normal", active: ALL });
        if (ev.some((e) => e.k === "hit")) for (const s of SIDES) noise[s] = rng() * 2 - 1;
        hits += ev.filter((e) => e.k === "hit").length;
        if (ev.some((e) => e.k === "goal")) {
          goals++;
          break;
        }
      }
    }
    return hits / Math.max(1, goals);
  };
  const easy = rally("easy", 11);
  const normal = rally("normal", 11);
  const hard = rally("hard", 11);
  assert(normal > easy, "mittel > leicht");
  assert(hard > easy, `schwer (${hard.toFixed(1)}) sollte länger halten als leicht (${easy.toFixed(1)})`);
  assert(easy >= 1, `leicht trifft gar nicht (${easy})`);
  console.log(`    Bots: Treffer pro Tor – leicht ${easy.toFixed(1)}, mittel ${normal.toFixed(1)}, schwer ${hard.toFixed(1)}`);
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
console.log(`\nPong: ${tests.length - failed}/${tests.length} Tests bestanden`);
if (failed) process.exit(1);
