/**
 * Logik-Tests für „Schlag den Tom“ (games/tom/server.ts + rules.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht
 * (validateMove → applyMove → getResult / onTimeout, Zustand per structured clone).
 */
import tom, { type Move, type State, type View } from "../games/tom/server";
import {
  COUNTDOWN_MS,
  END_GRACE_MS,
  HOLES,
  LATE_GRACE_MS,
  LOOKAHEAD_MS,
  MAX_PHOTO_CHARS,
  MAX_TAPS_PER_SEC,
  accuracy,
  emptyStats,
  hashString,
  makeSchedule,
  photoError,
  scoreHit,
  scoreMiss,
} from "../games/tom/rules";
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

/** Kleine, gültige Bild-Daten-URLs (nur die Kopf-Bytes zählen für die Prüfung) */
function fakeImage(kind: "jpeg" | "png" | "webp", extra = 60): string {
  const head =
    kind === "jpeg"
      ? [0xff, 0xd8, 0xff, 0xe0]
      : kind === "png"
        ? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
        : [...Array.from("RIFF", (c) => c.charCodeAt(0)), 0, 0, 0, 0, ...Array.from("WEBP", (c) => c.charCodeAt(0))];
  const bytes = [...head, ...new Array(extra).fill(7)];
  return `data:image/${kind};base64,${btoa(String.fromCharCode(...bytes))}`;
}

function makeMatch(playerCount = 2, opts: { seed?: number; carry?: unknown; hostId?: string } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: opts.hostId ?? "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(tom.setup(ctx));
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
    move(playerId: string, move: unknown): string | null {
      const err = tom.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(tom.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move).slice(0, 80)} von ${playerId} abgelehnt: ${err}`);
    },
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(tom.getView(state, playerId, ctx)));
    },
    /** Raum-Alarm nachbilden */
    timeout() {
      const d = tom.nextDeadline!(state, ctx);
      if (d !== null && clock >= d) state = structuredClone(tom.onTimeout!(state, ctx));
    },
    result: () => tom.getResult(state, ctx),
    score: (id: string) => state.stats[id].score,
  };
  return m;
}

/** Runde starten und Uhr auf den Start setzen */
function startRun(m: ReturnType<typeof makeMatch>) {
  m.ok("p1", { type: "go" });
  m.at(m.state.startAt);
}

/** Uhr in das Sichtfenster eines Spawns setzen */
function firstOf(m: ReturnType<typeof makeMatch>, kind: "normal" | "gold" | "bomb") {
  const s = m.state.spawns.find((x) => x.kind === kind);
  assert(s, `kein ${kind}-Tom im Ablauf`);
  m.at(s.at + 10);
  return s;
}

// ------------------------------------------------------------------ Punkte

test("Punkte: normal +1, gold +3, bomb −2; Kombo und Fehlschläge", () => {
  const s = emptyStats();
  eq(scoreHit(s, "normal"), 1);
  eq(scoreHit(s, "gold"), 3);
  eq(s.combo, 2);
  eq(scoreHit(s, "bomb"), -2);
  eq(s.combo, 0, "Bombe setzt Kombo zurück");
  scoreHit(s, "normal");
  scoreMiss(s);
  eq(s, { score: 3, hits: 3, golds: 1, bombs: 1, misses: 1, combo: 0, maxCombo: 2 });
  eq(accuracy(s), 60); // 3 Treffer von 5 Taps
  eq(accuracy(emptyStats()), 0);
});

test("Treffer auf normalen, goldenen und Bomben-Tom zählen richtig", () => {
  const m = makeMatch();
  startRun(m);
  const n = firstOf(m, "normal");
  m.ok("p1", { type: "hit", spawn: n.id });
  eq(m.score("p1"), 1);
  const g = firstOf(m, "gold");
  m.ok("p1", { type: "hit", spawn: g.id });
  eq(m.score("p1"), 4);
  const b = firstOf(m, "bomb");
  m.ok("p1", { type: "hit", spawn: b.id });
  eq(m.score("p1"), 2);
  eq(m.score("p2"), 0, "andere Spieler unberührt");
});

// ------------------------------------------------------------------ Anti-Cheat

test("Anti-Doppelklick: jeder Spawn zählt pro Spieler nur einmal", () => {
  const m = makeMatch();
  startRun(m);
  const s = firstOf(m, "normal");
  m.ok("p1", { type: "hit", spawn: s.id });
  assert(m.move("p1", { type: "hit", spawn: s.id }), "zweiter Treffer muss abgelehnt werden");
  eq(m.score("p1"), 1);
  m.ok("p2", { type: "hit", spawn: s.id }); // anderer Spieler darf denselben Tom treffen
  eq(m.score("p2"), 1);
});

test("Treffer außerhalb des Zeitfensters bringt keine Punkte", () => {
  const m = makeMatch();
  startRun(m);
  const s = m.state.spawns[3];
  m.at(s.at + s.dur + LATE_GRACE_MS + 50);
  m.ok("p1", { type: "hit", spawn: s.id });
  eq(m.score("p1"), 0);
  // Gerade noch rechtzeitig (Netz-Toleranz)
  const t = m.state.spawns[6];
  m.at(t.at + t.dur + LATE_GRACE_MS - 10);
  m.ok("p2", { type: "hit", spawn: t.id });
  assert(m.score("p2") !== 0);
});

test("Zukünftige Toms (jenseits des Lookaheads) sind nicht treffbar", () => {
  const m = makeMatch();
  startRun(m);
  const far = m.state.spawns.find((s) => s.at > m.now + LOOKAHEAD_MS + 1000)!;
  assert(m.move("p1", { type: "hit", spawn: far.id }));
});

test("Ungültige Treffer-Form wird abgelehnt", () => {
  const m = makeMatch();
  startRun(m);
  for (const bad of [null, 5, "hit", {}, { type: "hit" }, { type: "hit", spawn: 1.5 }, { type: "hit", spawn: -1 }, { type: "hit", spawn: 99999 }, { type: "hit", spawn: "1" }]) {
    assert(m.move("p1", bad), `${JSON.stringify(bad)} müsste abgelehnt werden`);
  }
});

test("Rate-Limit: höchstens MAX_TAPS_PER_SEC Taps pro Sekunde", () => {
  const m = makeMatch();
  startRun(m);
  for (let i = 0; i < MAX_TAPS_PER_SEC; i++) {
    m.ok("p1", { type: "miss" });
    m.advance(20);
  }
  assert(m.move("p1", { type: "miss" }), "11. Tap in derselben Sekunde muss abgelehnt werden");
  m.advance(1000);
  m.ok("p1", { type: "miss" });
  eq(m.state.stats.p1.misses, MAX_TAPS_PER_SEC + 1);
});

test("Taps vor dem Countdown-Ende bzw. nach der Runde werden abgelehnt", () => {
  const m = makeMatch();
  m.ok("p1", { type: "go" });
  assert(m.move("p1", { type: "miss" }), "während Countdown");
  m.at(m.state.endAt + END_GRACE_MS + 1);
  assert(m.move("p1", { type: "miss" }), "nach Rundenende");
});

test("Nur der Host darf starten und die Zeit wählen", () => {
  const m = makeMatch(3, { hostId: "p2" });
  assert(m.move("p1", { type: "go" }));
  assert(m.move("p1", { type: "duration", seconds: 30 }));
  m.ok("p2", { type: "duration", seconds: 60 });
  assert(m.move("p2", { type: "duration", seconds: 50 }), "nur 30/45/60");
  m.ok("p2", { type: "go" });
  eq(m.state.endAt - m.state.startAt, 60_000);
  eq(m.state.startAt - m.now, COUNTDOWN_MS);
  assert(m.move("p2", { type: "duration", seconds: 30 }), "nicht mehr während der Runde");
});

// ------------------------------------------------------------------ Ablauf

test("Spawn-Ablauf: nie zwei Toms gleichzeitig im selben Loch, Tempo steigt", () => {
  for (const seed of [1, 2, 3, 42]) {
    const spawns = makeSchedule(seeded(seed), 0, 60_000);
    assert(spawns.length > 60, "genug Toms");
    for (const s of spawns) {
      assert(s.hole >= 0 && s.hole < HOLES);
      assert(s.at + s.dur <= 60_000, "endet vor Rundenende");
    }
    for (let hIdx = 0; hIdx < HOLES; hIdx++) {
      const inHole = spawns.filter((s) => s.hole === hIdx).sort((a, b) => a.at - b.at);
      for (let i = 1; i < inHole.length; i++) assert(inHole[i].at >= inHole[i - 1].at + inHole[i - 1].dur, "Überlappung");
    }
    const avg = (arr: typeof spawns) => arr.reduce((n, s) => n + (s.kind === "normal" ? s.dur : 0), 0) / arr.filter((s) => s.kind === "normal").length;
    assert(avg(spawns.filter((s) => s.at > 45_000)) < avg(spawns.filter((s) => s.at < 15_000)), "später kürzer sichtbar");
    assert(spawns.some((s) => s.kind === "gold") && spawns.some((s) => s.kind === "bomb"));
    assert(spawns.every((s, i) => s.id === i));
  }
});

test("Sicht verrät nur die nahen Toms, Ranking für alle", () => {
  const m = makeMatch();
  startRun(m);
  const v = m.view("p2");
  assert(v.spawns.length > 0 && v.spawns.length < m.state.spawns.length);
  assert(v.spawns.every((s) => s.at <= m.now + LOOKAHEAD_MS));
  eq(v.ranking.length, 2);
  assert(!("hitBy" in v) && !("taps" in v), "keine internen Daten");
});

test("Rundenende per Alarm, Ranking und Gewinner", () => {
  const m = makeMatch(3);
  startRun(m);
  const goods = m.state.spawns.filter((s) => s.kind === "normal").slice(0, 3);
  for (const s of goods) {
    m.at(s.at + 5);
    m.ok("p2", { type: "hit", spawn: s.id });
  }
  m.at(goods[0].at + 5);
  m.ok("p3", { type: "hit", spawn: goods[0].id });
  // Ticks laufen bis zum Ende
  let guard = 0;
  while (m.state.phase === "run" && guard++ < 200) {
    m.advance(1000);
    m.timeout();
  }
  eq(m.state.phase, "done");
  const r = m.result()!;
  eq(r.winners, ["p2"]);
  assert(r.message!.includes("Spieler2"));
  eq(m.view("p1").ranking.map((x) => x.id), ["p2", "p3", "p1"]);
});

test("Gleichstand → mehrere Gewinner; niemand gepunktet → kein Gewinner", () => {
  const m = makeMatch();
  startRun(m);
  const s = firstOf(m, "normal");
  m.ok("p1", { type: "hit", spawn: s.id });
  m.ok("p2", { type: "hit", spawn: s.id });
  m.at(m.state.endAt + END_GRACE_MS);
  m.timeout();
  eq(m.result()!.winners, ["p1", "p2"]);

  const e = makeMatch();
  startRun(e);
  e.at(e.state.endAt + END_GRACE_MS);
  e.timeout();
  eq(e.result()!.winners, []);
});

// ------------------------------------------------------------------ Foto

test("Bild-Validierung: Formate, Größe, Magic Bytes", () => {
  eq(photoError(fakeImage("jpeg")), null);
  eq(photoError(fakeImage("png")), null);
  eq(photoError(fakeImage("webp")), null);
  assert(photoError(42));
  assert(photoError("hallo"));
  assert(photoError("data:image/gif;base64,R0lGODlhAQABAAAAACw="), "GIF nicht erlaubt");
  assert(photoError("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), "SVG nicht erlaubt (Skripte!)");
  assert(photoError(fakeImage("jpeg").replace("image/jpeg", "image/png")), "Typ passt nicht zu den Bytes");
  assert(photoError(fakeImage("jpeg") + "<script>"), "Fremdzeichen");
  assert(photoError(fakeImage("jpeg", MAX_PHOTO_CHARS)), "zu groß");
});

test("Foto: Upload in der Vorbereitung, Asset-Auslieferung, Zurücksetzen", () => {
  const m = makeMatch();
  const img = fakeImage("webp");
  m.ok("p2", { type: "photo", data: img }); // jeder darf hochladen
  const v = m.view("p1");
  eq(v.photo, `photo-${hashString(img)}`);
  eq(v.photoBy, "p2");
  assert(!JSON.stringify(v).includes(img.slice(30)), "Bild selbst nicht in der View");
  eq(tom.getAsset!(m.state, v.photo!), img);
  eq(tom.getAsset!(m.state, "photo-deadbeef"), null);
  assert(m.move("p1", { type: "photo", data: "data:image/png;base64,AAAA" }));
  m.ok("p1", { type: "photo", data: null });
  eq(m.view("p1").photo, null);
  m.ok("p1", { type: "photo", data: img });
  startRun(m);
  assert(m.move("p1", { type: "photo", data: null }), "nach dem Start nicht mehr");
});

test("Nochmal spielen: Foto und Zeit bleiben (carryOver), kaputter Übertrag wird verworfen", () => {
  const m = makeMatch();
  const img = fakeImage("jpeg");
  m.ok("p1", { type: "photo", data: img });
  m.ok("p1", { type: "duration", seconds: 30 });
  const carry = structuredClone(tom.carryOver!(m.state));
  const next = makeMatch(2, { carry });
  eq(next.state.photo, img);
  eq(next.state.duration, 30);
  eq(next.state.phase, "prep");
  const broken = makeMatch(2, { carry: { photo: "data:image/svg+xml;base64,AAAA", duration: 999 } });
  eq(broken.state.photo, null);
  eq(broken.state.duration, 45);
});

test("Zustand ist JSON-/structured-clone-fähig", () => {
  const m = makeMatch();
  m.ok("p1", { type: "photo", data: fakeImage("png") });
  startRun(m);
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
