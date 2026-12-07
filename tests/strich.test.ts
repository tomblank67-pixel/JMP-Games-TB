/**
 * Logik-Tests für „Strich-Imposter“ (games/strich/server.ts + rules.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht.
 */
import strich, { type Move, type State, type View } from "../games/strich/server";
import {
  BOARD,
  MAX_POINTS,
  POINTS_CREW,
  POINTS_IMPOSTER,
  REVEAL_MS,
  ROUNDS,
  TURN_MS,
  guessMatches,
  normalizeTerm,
  simplifyStroke,
  strokeError,
} from "../games/strich/rules";
import { TERMS } from "../games/strich/words";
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

function makeMatch(playerCount = 4, opts: { seed?: number; carry?: unknown; hostId?: string } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: opts.hostId ?? "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(strich.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
    },
    move(playerId: string, move: unknown): string | null {
      const err = strich.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(strich.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move).slice(0, 80)} von ${playerId} abgelehnt: ${err}`);
    },
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(strich.getView(state, playerId, ctx)));
    },
    /** Raum-Alarm nachbilden */
    timeout() {
      const d = strich.nextDeadline!(state, ctx);
      assert(d !== null, "keine Deadline");
      clock = Math.max(clock, d);
      state = structuredClone(strich.onTimeout!(state, ctx));
    },
    result: () => strich.getResult(state, ctx),
    ids: () => ctx.players.map((p) => p.id),
    crew: () => ctx.players.map((p) => p.id).filter((id) => id !== state.imposter),
  };
  return m;
}

type Match = ReturnType<typeof makeMatch>;
const LINE = [100, 100, 500, 500, 900, 120];

/** Bis zur Abstimmung durchspielen (alle bereit, alle zeichnen) */
function toVote(m: Match) {
  m.ok("p1", { type: "go" });
  for (const id of m.ids()) m.ok(id, { type: "ready" });
  while (m.state.phase === "draw") {
    const cur = m.state.order[m.state.turn % m.state.order.length];
    m.ok(cur, { type: "stroke", pts: LINE });
  }
  eq(m.state.phase, "vote");
}

/** Alle stimmen für `target` (wer selbst `target` ist, für jemand anderen) */
function allVote(m: Match, target: string) {
  for (const id of m.ids()) {
    const t = id === target ? m.ids().find((x) => x !== id)! : target;
    m.ok(id, { type: "vote", target: t });
  }
}

// ------------------------------------------------------------------ Aufbau

test("Setup: ein Imposter, Reihenfolge = alle, Imposter fängt nie an", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const m = makeMatch(5, { seed });
    eq(m.state.phase, "prep");
    eq([...m.state.order].sort(), m.ids());
    assert(m.ids().includes(m.state.imposter));
    assert(m.state.order[0] !== m.state.imposter, "Imposter beginnt");
    assert(m.state.term >= 0 && m.state.term < TERMS.length);
  }
});

test("Setup: Hinweis-Einstellung, Punkte und zuletzt gespielte Begriffe werden übernommen", () => {
  const recent = TERMS.map((_, i) => i).slice(0, 40);
  const m = makeMatch(3, { carry: { hint: false, scores: { p1: 5, pX: 2 }, recent } });
  eq(m.state.hint, false);
  eq(m.state.scores, { p1: 5, p2: 0, p3: 0 });
  assert(!recent.includes(m.state.term), "zuletzt gespielter Begriff wiederholt");
  const broken = makeMatch(3, { carry: { hint: "ja", scores: "x", recent: [-1, 9999, 1.5] } });
  eq(broken.state.hint, true);
  eq(broken.state.scores, { p1: 0, p2: 0, p3: 0 });
});

test("Vorbereitung: nur der Host stellt ein und startet", () => {
  const m = makeMatch(3);
  assert(m.move("p2", { type: "hint", on: false }));
  assert(m.move("p1", { type: "hint", on: "nein" }));
  m.ok("p1", { type: "hint", on: false });
  eq(m.state.hint, false);
  assert(m.move("p2", { type: "go" }));
  m.ok("p1", { type: "go" });
  eq(m.state.phase, "reveal");
  assert(m.move("p1", { type: "hint", on: true }), "Einstellung nach dem Start");
});

// ------------------------------------------------------------------ Geheimnisse

test("Sicht: Imposter sieht den Begriff nie vor der Auflösung, Kategorie nur mit Hinweis", () => {
  for (const hint of [true, false]) {
    const m = makeMatch(4, { carry: { hint } });
    const term = TERMS[m.state.term];
    // In der Vorbereitung sieht niemand etwas
    for (const id of m.ids()) {
      const v = m.view(id);
      eq(v.word, null);
      eq(v.you.imposter, false, "Rolle schon in der Vorbereitung verraten");
    }
    m.ok("p1", { type: "go" });
    const imp = m.state.imposter;
    for (const id of m.ids()) {
      const v = m.view(id);
      eq(v.imposter, null, "Imposter verraten");
      if (id === imp) {
        eq(v.you.imposter, true);
        eq(v.word, null);
        eq(v.category, hint ? term.category : null);
        assert(!JSON.stringify(v).includes(term.word), "Begriff in der Imposter-Sicht");
      } else {
        eq(v.you.imposter, false);
        eq(v.word, term.word);
        eq(v.category, term.category);
      }
    }
  }
});

test("Sicht: keine Imposter-Info für Mitspieler, Stimmen geheim bis alle abgestimmt haben", () => {
  const m = makeMatch(4);
  toVote(m);
  const crew = m.crew();
  m.ok(crew[0], { type: "vote", target: crew[1] });
  for (const id of m.ids()) {
    const v = m.view(id);
    eq(v.votes, null);
    eq(v.imposter, null);
    eq(v.voted, [crew[0]]);
    eq(v.myVote, id === crew[0] ? crew[1] : null);
    if (id !== m.state.imposter) eq(v.you.imposter, false);
  }
});

// ------------------------------------------------------------------ Bereit + Zeichnen

test("Bereit: erst wenn alle bereit sind – oder nach Ablauf der Zeit", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "go" });
  m.ok("p1", { type: "ready" });
  assert(m.move("p1", { type: "ready" }), "doppelt bereit");
  m.ok("p2", { type: "ready" });
  eq(m.state.phase, "reveal");
  m.ok("p3", { type: "ready" });
  eq(m.state.phase, "draw");

  const t = makeMatch(3);
  t.ok("p1", { type: "go" });
  eq(strich.nextDeadline!(t.state, t.ctx), 1_000_000 + REVEAL_MS);
  t.timeout();
  eq(t.state.phase, "draw");
});

test("Zeichnen: reihum, nur wer dran ist, ROUNDS Runden lang", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "go" });
  for (const id of m.ids()) m.ok(id, { type: "ready" });
  const order = m.state.order;
  const wrong = order[1];
  assert(m.move(wrong, { type: "stroke", pts: LINE }), "falscher Spieler durfte zeichnen");
  for (let r = 0; r < ROUNDS; r++) {
    for (const id of order) {
      eq(m.view(id).current, id);
      eq(m.view(id).round, r + 1);
      m.ok(id, { type: "stroke", pts: LINE });
    }
  }
  eq(m.state.phase, "vote");
  eq(m.state.strokes.length, order.length * ROUNDS);
  eq(m.state.strokes.map((s) => s.by), [...order, ...order]);
});

test("Zeichnen: Zeit abgelaufen → Zug verfällt (leerer Strich), Nächster ist dran", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "go" });
  for (const id of m.ids()) m.ok(id, { type: "ready" });
  const [a, b] = m.state.order;
  eq(strich.nextDeadline!(m.state, m.ctx), 1_000_000 + TURN_MS);
  m.timeout();
  eq(m.state.strokes, [{ by: a, pts: [] }]);
  eq(m.view(b).current, b);
});

test("Strich-Prüfung: Form, Bereich, Länge", () => {
  eq(strokeError([1, 2]), null);
  eq(strokeError([0, 0, BOARD, BOARD]), null);
  assert(strokeError([]));
  assert(strokeError([1, 2, 3]));
  assert(strokeError([1.5, 2]));
  assert(strokeError([-1, 2]));
  assert(strokeError([BOARD + 1, 2]));
  assert(strokeError(["1", 2]));
  assert(strokeError("1,2"));
  assert(strokeError(new Array(MAX_POINTS * 2 + 2).fill(1)));
  eq(strokeError(new Array(MAX_POINTS * 2).fill(1)), null);
});

test("Vereinfachen: rundet, klemmt ins Feld, entfernt Doppelte, max. MAX_POINTS Punkte", () => {
  eq(simplifyStroke([10.4, 20.6, 10.4, 20.6, -5, 2000]), [10, 21, 0, 1000]);
  // gerade Linie → zwei Punkte
  const straight: number[] = [];
  for (let i = 0; i <= 100; i++) straight.push(i * 5, i * 5);
  eq(simplifyStroke(straight), [0, 0, 500, 500]);
  // wildes Gekritzel → wird auf die Höchstzahl gebracht und ist gültig
  const rnd = seeded(7);
  const scribble: number[] = [];
  for (let i = 0; i < 5000; i++) scribble.push(rnd() * BOARD, rnd() * BOARD);
  const s = simplifyStroke(scribble);
  assert(s.length <= MAX_POINTS * 2, `zu viele Punkte: ${s.length / 2}`);
  eq(strokeError(s), null);
});

// ------------------------------------------------------------------ Abstimmung + Auflösung

test("Abstimmung: nicht für sich selbst, nur einmal, nur echte Spieler", () => {
  const m = makeMatch(3);
  toVote(m);
  assert(m.move("p1", { type: "vote", target: "p1" }));
  assert(m.move("p1", { type: "vote", target: "p9" }));
  assert(m.move("p1", { type: "vote", target: 2 }));
  m.ok("p1", { type: "vote", target: "p2" });
  assert(m.move("p1", { type: "vote", target: "p3" }), "Stimme geändert");
});

test("Imposter nicht erwischt (Unschuldiger vorne) → Imposter gewinnt, +2", () => {
  const m = makeMatch(4);
  toVote(m);
  const innocent = m.crew()[0];
  allVote(m, innocent);
  eq(m.state.phase, "done");
  eq(m.state.winner, "imposter");
  eq(m.result()!.winners, [m.state.imposter]);
  eq(m.state.gained[m.state.imposter], POINTS_IMPOSTER);
  eq(m.state.scores[innocent], 0);
  // Jetzt ist alles aufgedeckt
  const v = m.view(m.state.imposter);
  eq(v.word, TERMS[m.state.term].word);
  eq(v.imposter, m.state.imposter);
});

test("Gleichstand → nicht erwischt", () => {
  const m = makeMatch(4);
  toVote(m);
  const imp = m.state.imposter;
  const [c1, c2, c3] = m.crew();
  // 2 Stimmen Imposter, 2 Stimmen c1
  m.ok(c1, { type: "vote", target: imp });
  m.ok(c2, { type: "vote", target: imp });
  m.ok(c3, { type: "vote", target: c1 });
  m.ok(imp, { type: "vote", target: c1 });
  eq(m.state.accused, null);
  eq(m.state.winner, "imposter");
  assert(m.result()!.message!.includes("Keine Mehrheit"));
});

test("Erwischt + falsch geraten → Maler gewinnen; Imposter sieht Begriff erst danach", () => {
  const m = makeMatch(4);
  toVote(m);
  const imp = m.state.imposter;
  allVote(m, imp);
  eq(m.state.phase, "guess");
  const v = m.view(imp);
  eq(v.word, null, "Begriff vor dem Raten verraten");
  eq(v.imposter, imp);
  assert(m.move(m.crew()[0], { type: "guess", text: "Haus" }), "Mitspieler darf raten");
  assert(m.move(imp, { type: "guess", text: "   " }));
  assert(m.move(imp, { type: "guess", text: "x".repeat(41) }));
  m.ok(imp, { type: "guess", text: "Quatschwort" });
  eq(m.state.winner, "crew");
  eq(m.result()!.winners.sort(), m.crew().sort());
  for (const id of m.crew()) eq(m.state.gained[id], POINTS_CREW);
  eq(m.state.gained[imp], 0);
});

test("Erwischt + richtig geraten (tolerant) → Imposter gewinnt trotzdem", () => {
  const m = makeMatch(4);
  toVote(m);
  const imp = m.state.imposter;
  allVote(m, imp);
  const word = TERMS[m.state.term].word;
  m.ok(imp, { type: "guess", text: `  ${word.toUpperCase()} ` });
  eq(m.state.guessCorrect, true);
  eq(m.state.winner, "imposter");
  eq(m.result()!.winners, [imp]);
});

test("Zeit beim Abstimmen abgelaufen → Enthaltungen; beim Raten → Maler gewinnen", () => {
  const m = makeMatch(4);
  toVote(m);
  const imp = m.state.imposter;
  const [c1, c2] = m.crew();
  m.ok(c1, { type: "vote", target: imp });
  m.ok(c2, { type: "vote", target: imp });
  eq(strich.nextDeadline!(m.state, m.ctx) !== null, true);
  m.timeout();
  eq(m.state.phase, "guess");
  eq(strich.nextDeadline!(m.state, m.ctx), m.state.deadline);
  m.timeout();
  eq(m.state.phase, "done");
  eq(m.state.winner, "crew");
  eq(strich.nextDeadline!(m.state, m.ctx), null);

  // Niemand stimmt ab → keine Mehrheit
  const n = makeMatch(3);
  toVote(n);
  n.timeout();
  eq(n.state.winner, "imposter");
});

test("Punktestand wandert per carryOver in die nächste Partie", () => {
  const m = makeMatch(3);
  toVote(m);
  allVote(m, m.crew()[0]);
  const carry = strich.carryOver!(m.state);
  const next = makeMatch(3, { carry, seed: 2 });
  eq(next.state.scores, m.state.scores);
  eq(next.state.scores[m.state.imposter], POINTS_IMPOSTER);
  assert(next.state.term !== m.state.term, "gleicher Begriff direkt nochmal");
});

// ------------------------------------------------------------------ Raten (Vergleich)

test("Raten: tolerant bei Groß/klein, Umlauten, Artikeln, kleinen Tippfehlern, Alternativen", () => {
  eq(normalizeTerm("Die Schildkröte!"), "schildkroete");
  assert(guessMatches("fahrrad", ["Fahrrad", "Rad", "Velo"]));
  assert(guessMatches("Ein Fahrad", ["Fahrrad", "Rad", "Velo"]));
  assert(guessMatches("velo", ["Fahrrad", "Rad", "Velo"]));
  assert(guessMatches("Schildkroete", ["Schildkröte"]));
  assert(guessMatches("schildkrote", ["Schildkröte"]));
  assert(guessMatches("Katzen", ["Katze"]));
  assert(!guessMatches("Auto", ["Fahrrad", "Rad", "Velo"]));
  assert(!guessMatches("Hut", ["Hose"]));
  assert(!guessMatches("Ei", ["Eis"]), "kurze Wörter müssen exakt passen");
  assert(!guessMatches("", ["Ei"]));
  // Ein anderer echter Begriff ist kein Tippfehler
  assert(guessMatches("Kirsch", ["Kirsche"], ["Kirche"]));
  assert(!guessMatches("Kirche", ["Kirsche"], ["Kirche"]));
  assert(!guessMatches("Engel", ["Angel"], ["Engel"]));
});

test("Wortliste: kein Begriff wird als Tippfehler eines anderen gewertet", () => {
  for (const a of TERMS) {
    for (const b of TERMS) {
      if (a === b) continue;
      const others = TERMS.flatMap((t) => (t === b ? [] : t.accepted));
      for (const x of a.accepted) assert(!guessMatches(x, b.accepted, others), `„${x}“ zählt als „${b.word}“`);
    }
  }
});

test("Wortliste: keine doppelten Schreibweisen über verschiedene Begriffe", () => {
  const seen = new Map<string, string>();
  for (const t of TERMS) {
    for (const a of t.accepted) {
      const n = normalizeTerm(a);
      assert(n.length > 0, `leere Schreibweise bei ${t.word}`);
      assert(!seen.has(n) || seen.get(n) === t.word, `„${a}“ doppelt (${seen.get(n)} / ${t.word})`);
      seen.set(n, t.word);
    }
  }
  assert(TERMS.length >= 80, "zu wenige Begriffe");
});

test("Zustand ist JSON-/structured-clone-fähig", () => {
  const m = makeMatch(4);
  toVote(m);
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
