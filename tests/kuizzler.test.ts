/**
 * Logik-Tests für „Kuizzler“ (games/kuizzler/server.ts + rules.ts + Fragenkatalog).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht
 * (validateMove → applyMove → getResult / onTimeout, Zustand per structured clone).
 */
import kuizzler, { pickQuestions, type Move, type State, type View } from "../games/kuizzler/server";
import { RAW_QUESTIONS } from "../games/kuizzler/questions";
import {
  CATEGORIES,
  LATE_GRACE_MS,
  MAX_CONTESTANTS,
  NEXT_QUESTION_DELAY_MS,
  QUESTIONS_PER_GAME,
  scoreAnswer,
  snapEstimate,
  type SolvedQuestion,
} from "../games/kuizzler/rules";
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

function makeMatch(playerCount = 2, opts: { seed?: number; carry?: unknown } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(kuizzler.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
    },
    move(playerId: string, move: unknown): string | null {
      const err = kuizzler.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(kuizzler.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move).slice(0, 80)} von ${playerId} abgelehnt: ${err}`);
    },
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(kuizzler.getView(state, playerId, ctx)));
    },
    timeout() {
      const d = kuizzler.nextDeadline!(state, ctx);
      if (d !== null && clock >= d) state = structuredClone(kuizzler.onTimeout!(state, ctx));
    },
    result: () => kuizzler.getResult(state, ctx),
    /** Aktuelle Frage eines Handys mit Lösung (nur im Test!) */
    current(device: string): SolvedQuestion {
      return state.questions[state.cursors[device].q];
    },
    /** Eine Person an diesem Handy beantwortet alle 10 Fragen (richtig oder Index 0) */
    playAll(device: string, right: boolean) {
      m.ok(device, { type: "begin" });
      for (let i = 0; i < QUESTIONS_PER_GAME; i++) {
        m.advance(NEXT_QUESTION_DELAY_MS);
        const q = m.current(device);
        const value = right ? (q.type === "mc" ? q.correctIndex! : q.answer!) : q.type === "mc" ? (q.correctIndex! + 1) % 4 : q.min!;
        m.ok(device, { type: "answer", q: i, value });
      }
    },
  };
  return m;
}

// ------------------------------------------------------------------ Katalog

test("Katalog: über 1.100 Fragen, eindeutige IDs, gültige Daten", () => {
  assert(RAW_QUESTIONS.length > 1100, `nur ${RAW_QUESTIONS.length} Fragen`);
  const ids = new Set<string>();
  for (const q of RAW_QUESTIONS) {
    assert(!ids.has(q.id), `doppelte ID ${q.id}`);
    ids.add(q.id);
    assert(CATEGORIES.some((c) => c.id === q.cat), `unbekannte Kategorie ${q.cat}`);
    if (q.type === "mc") {
      eq(q.wrong?.length, 3, `${q.id}: 3 falsche Antworten`);
      eq(new Set([q.correct, ...q.wrong!]).size, 4, `${q.id}: Antworten verschieden`);
    } else {
      assert(q.answer! >= q.min! && q.answer! <= q.max!, `${q.id}: Lösung im Regler-Bereich`);
      assert(q.step! > 0 && q.tolerance! > 0, `${q.id}: Schritt/Toleranz`);
    }
  }
});

test("Jede Kategorie allein reicht für ein Spiel (10 Fragen, 3–4 Schätzfragen)", () => {
  const rnd = seeded(7);
  for (const c of CATEGORIES) {
    const qs = pickQuestions([c.id], rnd);
    eq(qs.length, QUESTIONS_PER_GAME, c.id);
    const est = qs.filter((q) => q.type === "est").length;
    assert(est >= 3 && est <= 4, `${c.id}: ${est} Schätzfragen`);
    assert(qs.every((q) => q.category === c.label), `${c.id}: falsche Kategorie gezogen`);
  }
});

test("Fragen aus der letzten Runde werden gemieden", () => {
  const first = pickQuestions(["space"], seeded(3));
  const second = pickQuestions(["space"], seeded(4), first.map((q) => q.id));
  const overlap = second.filter((q) => first.some((f) => f.id === q.id));
  eq(overlap.length, 0, "Überschneidung");
});

// ------------------------------------------------------------------ Punkte

test("Punkte: MC 100/0, Schätzung linear mit Toleranz, Einrasten", () => {
  const mc = { id: "x", category: "", type: "mc", text: "", options: ["a", "b", "c", "d"], correctIndex: 2 } as SolvedQuestion;
  eq(scoreAnswer(mc, 2), { points: 100, hit: true });
  eq(scoreAnswer(mc, 1), { points: 0, hit: false });
  eq(scoreAnswer(mc, null), { points: 0, hit: false });
  const est = { id: "y", category: "", type: "est", text: "", min: 0, max: 1000, step: 10, answer: 500, tolerance: 200 } as SolvedQuestion;
  eq(scoreAnswer(est, 500).points, 100);
  eq(scoreAnswer(est, 600), { points: 50, hit: false });
  eq(scoreAnswer(est, 560), { points: 70, hit: true });
  eq(scoreAnswer(est, 900).points, 0);
  eq(snapEstimate(est, 503), 500);
  eq(snapEstimate(est, -50), 0);
  const dec = { ...est, min: 0.1, max: 20, step: 0.1 };
  eq(snapEstimate(dec, 8.23), 8.2);
});

// ------------------------------------------------------------------ Vorbereitung

test("Vorbereitung: Mitspieler am Handy, Einstellungen nur vom Host", () => {
  const m = makeMatch(2);
  m.ok("p2", { type: "locals", names: ["Anna", "  Ben  "] });
  eq(m.state.locals.p2, ["Anna", "Ben"]);
  assert(m.move("p2", { type: "settings", categories: [], seconds: 10 }), "Nicht-Host darf keine Einstellungen ändern");
  assert(m.move("p1", { type: "settings", categories: ["nope"], seconds: 10 }), "unbekannte Kategorie");
  assert(m.move("p1", { type: "settings", categories: [], seconds: 7 }), "ungültige Zeit");
  m.ok("p1", { type: "settings", categories: ["geo", "space"], seconds: 15 });
  assert(m.move("p2", { type: "go" }), "Nicht-Host darf nicht starten");
  assert(m.move("p2", { type: "locals", names: [""] }), "leerer Name");
  const tooMany = Array.from({ length: MAX_CONTESTANTS }, (_, i) => `N${i}`);
  assert(m.move("p1", { type: "locals", names: tooMany }), "zu viele Spieler");
  m.ok("p1", { type: "go" });
  eq(m.state.contestants.map((c) => c.name), ["Spieler1", "Spieler2", "Anna", "Ben"]);
  eq(m.state.questions.length, QUESTIONS_PER_GAME);
  assert(m.state.questions.every((q) => q.category === "Geografie" || q.category === "Weltall"), "Kategorien beachtet");
});

// ------------------------------------------------------------------ Geheimhaltung

test("Geheim: Während des Spiels keine Lösungen, keine fremden Fragen, keine Punkte", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "go" });
  const before = m.view("p1");
  eq(before.me?.question, null, "vor „Los“ keine Frage");
  m.ok("p1", { type: "begin" });
  const v = m.view("p1");
  const q = v.me!.question!;
  assert(q, "Frage sichtbar");
  assert(!("correctIndex" in q) && !("answer" in q) && !("tolerance" in q) && !("fact" in q), "Lösung durchgesickert");
  const json = JSON.stringify(m.view("p2"));
  assert(!json.includes(m.state.questions[0].text), "p2 sieht die Frage von p1 nicht");
  eq(v.reveal, null);
  eq(v.ranking, null);
  assert(!JSON.stringify(v).includes("points"), "keine Punkte im Spiel");
});

// ------------------------------------------------------------------ Ablauf

test("Ablauf: Weiterreichen, Auswertung Schritt für Schritt, Sieger", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "locals", names: ["Anna"] });
  m.ok("p1", { type: "go" });
  // p1-Handy: erst Spieler1 (alles richtig), dann Anna (alles falsch)
  m.playAll("p1", true);
  let v = m.view("p1");
  eq(v.me?.idx, 1, "Anna ist dran");
  eq(v.me?.startedAt, null, "Übergabe-Bildschirm");
  m.playAll("p1", false);
  eq(m.view("p1").me?.done, true);
  eq(m.state.phase, "play", "p2 spielt noch");
  m.playAll("p2", false);
  eq(m.state.phase, "reveal");
  v = m.view("p2");
  eq(v.reveal?.rounds.length, 0, "Intro: noch nichts aufgedeckt");
  m.ok("p2", { type: "next", step: -1 });
  eq(m.view("p1").reveal?.rounds.length, 1);
  // doppelter Klick mit altem Schritt → ignoriert
  m.ok("p1", { type: "next", step: -1 });
  eq(m.state.revealStep, 0, "kein Doppel-Weiter");
  assert(m.move("p2", { type: "skip" }), "nur der Host darf vorspulen");
  for (let s = 0; s < QUESTIONS_PER_GAME; s++) m.ok("p1", { type: "next", step: s });
  eq(m.state.phase, "done");
  const res = m.result();
  assert(res, "Ergebnis da");
  eq(res.winners, ["p1"]);
  assert(res.message?.includes("Spieler1"), res.message);
  const ranking = m.view("p2").ranking!;
  eq(ranking[0].points, 1000);
  eq(ranking[0].hits, 10);
});

test("Timer: abgelaufene Frage zählt 0 Punkte und geht weiter; späte Antwort abgelehnt", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "settings", categories: [], seconds: 10 });
  m.ok("p1", { type: "go" });
  m.ok("p1", { type: "begin" });
  const start = m.state.cursors.p1.startedAt!;
  eq(kuizzler.nextDeadline!(m.state, m.ctx), start + 10_000 + LATE_GRACE_MS);
  m.advance(start - 1_000_000 + 10_000 + LATE_GRACE_MS + 1); // Uhr auf knapp nach der Deadline
  assert(m.move("p1", { type: "answer", q: 0, value: 0 }), "zu spät");
  m.timeout();
  eq(m.state.cursors.p1.q, 1, "nächste Frage");
  eq(m.state.answers["p1:0"][0], { value: null, timedOut: true, points: 0, hit: false });
});

test("Entspannt: kein Timer", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "settings", categories: [], seconds: 0 });
  m.ok("p1", { type: "go" });
  m.ok("p1", { type: "begin" });
  eq(kuizzler.nextDeadline!(m.state, m.ctx), null);
});

test("Antworten werden geprüft (Index, Bereich, falsche Frage)", () => {
  const m = makeMatch(1);
  m.ok("p1", { type: "go" });
  assert(m.move("p1", { type: "answer", q: 0, value: 1 }), "vor „Los“");
  m.ok("p1", { type: "begin" });
  m.advance(500);
  const q = m.current("p1");
  assert(m.move("p1", { type: "answer", q: 1, value: 0 }), "falsche Frage");
  if (q.type === "mc") {
    assert(m.move("p1", { type: "answer", q: 0, value: 4 }), "Index zu groß");
    assert(m.move("p1", { type: "answer", q: 0, value: 1.5 }), "kein ganzer Index");
  } else {
    assert(m.move("p1", { type: "answer", q: 0, value: q.max! + 1 }), "außerhalb");
  }
  assert(m.move("p1", { type: "answer", q: 0, value: "1" }), "kein String");
  m.ok("p1", { type: "answer", q: 0, value: null });
});

test("Host kann ein getrenntes Handy aus der Runde nehmen", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "go" });
  m.playAll("p1", true);
  m.playAll("p2", true);
  eq(m.state.phase, "play");
  assert(m.move("p2", { type: "drop", device: "p3" }), "nur Host");
  m.ok("p1", { type: "drop", device: "p3" });
  eq(m.state.phase, "reveal");
  eq(m.state.contestants.map((c) => c.device), ["p1", "p2"]);
});

test("Nochmal spielen übernimmt Einstellungen, Namen und meidet alte Fragen", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "settings", categories: ["food"], seconds: 30 });
  m.ok("p2", { type: "locals", names: ["Mia"] });
  m.ok("p1", { type: "go" });
  const carry = structuredClone(kuizzler.carryOver!(m.state));
  const n = makeMatch(2, { carry, seed: 9 });
  eq(n.state.settings, { categories: ["food"], seconds: 30 });
  eq(n.state.locals.p2, ["Mia"]);
  n.ok("p1", { type: "go" });
  const overlap = n.state.questions.filter((q) => m.state.questions.some((o) => o.id === q.id));
  eq(overlap.length, 0, "Wiederholungen");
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
