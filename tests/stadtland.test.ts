/**
 * Logik-Tests für „Stadt, Land, Fluss“ (games/stadtland/server.ts + rules.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht.
 */
import game, { type Move, type State, type View } from "../games/stadtland/server";
import { SPIN_MS, answerKey, scoreCategory, startsWithLetter, vetoesNeeded } from "../games/stadtland/rules";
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

function makeMatch(playerCount = 3, opts: { seed?: number; carry?: unknown } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(game.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
      const d = game.nextDeadline!(state, ctx);
      if (d !== null && clock >= d) state = structuredClone(game.onTimeout!(state, ctx));
    },
    move(playerId: string, move: unknown): string | null {
      const err = game.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(game.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move).slice(0, 80)} von ${playerId} abgelehnt: ${err}`);
    },
    view: (playerId: string): View => JSON.parse(JSON.stringify(game.getView(state, playerId, ctx))),
    result: () => game.getResult(state, ctx),
    ids: () => ctx.players.map((p) => p.id),
  };
  return m;
}
type Match = ReturnType<typeof makeMatch>;

/** Start → Buchstabe → Schreibphase */
function toWrite(m: Match) {
  if (m.state.phase === "prep") m.ok("p1", { type: "start" });
  eq(m.state.phase, "spin");
  m.advance(SPIN_MS);
  eq(m.state.phase, "write");
}

/** Antworten für alle: fn(id, kategorie-index, buchstabe) */
function write(m: Match, fn: (id: string, i: number, l: string) => string) {
  for (const id of m.ids()) m.ok(id, { type: "answers", answers: m.state.active.map((_, i) => fn(id, i, m.state.letter)) });
}

// ------------------------------------------------------------------ Regeln

test("Anfangsbuchstabe: Artikel, Umlaute, Groß/Klein", () => {
  assert(startsWithLetter("Der Rhein", "R"));
  assert(startsWithLetter("die Donau", "D"));
  assert(startsWithLetter("Ägypten", "A"));
  assert(startsWithLetter("  berlin", "B"));
  assert(!startsWithLetter("Paris", "B"));
  assert(!startsWithLetter("", "B"));
  eq(answerKey("Der Rhein"), answerKey("rhein "));
});

test("Punkte: 20 einzig, 10 eigen, 5 doppelt, 0 leer/falsch/gestrichen", () => {
  const rows = scoreCategory(
    [
      { id: "a", text: "Berlin" },
      { id: "b", text: "berlin" },
      { id: "c", text: "Bonn" },
      { id: "d", text: "" },
      { id: "e", text: "Paris" },
      { id: "f", text: "Bremen" },
    ],
    "B",
    (id) => (id === "f" ? 3 : 0),
    6,
  );
  eq(rows.map((r) => r.pts), [5, 5, 10, 0, 0, 0]);
  eq(rows.map((r) => r.status), ["ok", "ok", "ok", "empty", "letter", "veto"]);
  assert(rows[0].group === rows[1].group && rows[0].group > 0, "Duplikate gruppiert");
  const solo = scoreCategory([{ id: "a", text: "Bonn" }, { id: "b", text: "" }], "B", () => 0, 2);
  eq(solo.map((r) => r.pts), [20, 0]);
});

test("Mehrheit der anderen streicht", () => {
  eq(vetoesNeeded(2), 1);
  eq(vetoesNeeded(3), 2);
  eq(vetoesNeeded(4), 2);
  eq(vetoesNeeded(5), 3);
  eq(vetoesNeeded(12), 6);
});

// ------------------------------------------------------------------ Vorbereitung

test("Kategorien: Host fügt aktiv hinzu, Mitspieler schlagen vor, Host schaltet frei", () => {
  const m = makeMatch(3);
  eq(m.state.cats.filter((c) => c.on).length, 7);
  m.ok("p1", { type: "addCat", name: "  Döner-Zutat  " });
  const d = m.state.cats.find((c) => c.name === "Döner-Zutat")!;
  assert(d.on && d.by === null);
  assert(m.move("p2", { type: "addCat", name: "döner zutat" }) !== null, "Duplikat abgelehnt");
  m.ok("p2", { type: "addCat", name: "Insider-Begriff" });
  const sug = m.state.cats.find((c) => c.name === "Insider-Begriff")!;
  assert(!sug.on && sug.by === "p2", "Vorschlag ist aus");
  assert(m.move("p2", { type: "toggleCat", id: sug.id }) !== null, "nur Host schaltet");
  assert(m.move("p3", { type: "delCat", id: sug.id }) !== null, "fremder Vorschlag nicht löschbar");
  m.ok("p1", { type: "toggleCat", id: sug.id });
  assert(m.state.cats.find((c) => c.id === sug.id)!.on);
  m.ok("p1", { type: "settings", patch: { suggest: false } });
  assert(m.move("p3", { type: "addCat", name: "Hobby" }) !== null, "Vorschläge aus");
  assert(m.move("p2", { type: "settings", patch: { rounds: 3 } }) !== null, "nur Host stellt ein");
  assert(m.move("p1", { type: "settings", patch: { rounds: 4 } }) !== null, "ungültige Rundenzahl");
});

test("Preset lädt Set, eigene bleiben (aus) erhalten", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "addCat", name: "Grund für Polizeikontrolle" });
  m.ok("p1", { type: "preset", preset: "gaming" });
  eq(m.state.cats.filter((c) => c.on).map((c) => c.name), ["Videospiel", "Film/Serie", "Marke", "Song/Band", "Essen/Getränk"]);
  assert(m.state.cats.some((c) => c.name === "Grund für Polizeikontrolle" && !c.on));
});

test("Start braucht mindestens 3 Kategorien", () => {
  const m = makeMatch(2);
  for (const c of m.state.cats.slice(2)) m.ok("p1", { type: "toggleCat", id: c.id });
  assert(m.move("p1", { type: "start" }) !== null);
  assert(m.move("p2", { type: "start" }) !== null, "nur Host");
});

// ------------------------------------------------------------------ Ablauf

test("Ganze Runde: Timer → Nachfrist → Auswertung → Zwischenstand", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "settings", patch: { rounds: 3, timer: 45 } });
  toWrite(m);
  assert(/^[A-Z]$/.test(m.state.letter));
  assert(!["Q", "X", "Y"].includes(m.state.letter), "schwere Buchstaben weg");
  write(m, (id, i, l) => (id === "p3" ? "" : i === 0 ? `${l}stadt` : `${l}${id}${i}`));
  // Leck-Prüfung: andere Antworten nicht sichtbar
  const v2 = m.view("p2");
  assert(!JSON.stringify(v2).includes(`${m.state.letter}p11`), "keine fremden Antworten in der Sicht");
  eq(v2.write!.mine[1], `${m.state.letter}p21`, "eigene Antworten sichtbar");
  eq(v2.write!.filled.p1, 7);
  eq(v2.write!.filled.p3, 0);
  m.advance(45_000);
  eq(m.state.phase, "collect");
  for (const id of m.ids()) m.ok(id, { type: "answers", answers: m.state.answers[id] });
  eq(m.state.phase, "review");
  const r = m.view("p1").review!;
  eq(r.entries.map((e) => e.pts), [5, 5, 0], "Kategorie 1: p1+p2 gleich");
  // alle bestätigen → nächste Kategorie
  for (const id of m.ids()) m.ok(id, { type: "ready" });
  eq(m.state.idx, 1);
  eq(m.view("p2").review!.entries.map((e) => e.pts), [10, 10, 0]);
  for (let i = 1; i < 7; i++) m.ok("p1", { type: "next" });
  eq(m.state.phase, "board");
  eq(m.state.gained, { p1: 65, p2: 65, p3: 0 });
  const sheet = m.view("p3").sheet!;
  eq(sheet.length, 3);
  eq(sheet[0].answers[0].pts, 5);
  assert(m.result() === null);
  assert(m.move("p2", { type: "next" }) !== null, "nur Host startet Runde");
  m.ok("p1", { type: "next" });
  eq(m.state.phase, "spin");
  eq(m.state.round, 2);
});

test("STOPP: nur mit allen Feldern, Endspurt verkürzt", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "settings", patch: { timer: 0, endspurt: 5 } });
  toWrite(m);
  eq(m.state.endsAt, null, "Stopp-Modus ohne Timer");
  const l = m.state.letter;
  const full = m.state.active.map(() => `${l}x`);
  const half = full.map((x, i) => (i < 3 ? x : ""));
  assert(m.move("p2", { type: "stop", answers: half }) !== null, "nicht alles ausgefüllt");
  m.ok("p2", { type: "stop", answers: full });
  eq(m.state.stopBy, "p2");
  eq(m.state.endsAt, m.ctx.now() + 5000);
  assert(m.move("p3", { type: "stop", answers: full }) !== null, "nur einmal STOPP");
  m.ok("p3", { type: "answers", answers: half });
  m.advance(5000);
  eq(m.state.phase, "collect");
  m.advance(3000);
  eq(m.state.phase, "review", "Nachfrist läuft ab, auch ohne alle");
  eq(m.state.answers.p3.filter(Boolean).length, 3);
});

test("Zweifel: Mehrheit streicht, Rücknahme möglich, eigene nicht", () => {
  const m = makeMatch(3);
  toWrite(m);
  write(m, (id, i, l) => `${l}-${id}-${i}`);
  m.advance(60_000);
  m.advance(3000);
  eq(m.state.phase, "review");
  assert(m.move("p1", { type: "veto", target: "p1", on: true }) !== null, "nicht bei sich selbst");
  m.ok("p2", { type: "veto", target: "p1", on: true });
  eq(m.view("p3").review!.entries[0].status, "ok", "1 von 2 reicht nicht");
  m.ok("p3", { type: "veto", target: "p1", on: true });
  const e = m.view("p1").review!.entries;
  eq(e[0].status, "veto");
  eq(e[0].pts, 0);
  eq(e[1].pts, 10);
  m.ok("p3", { type: "veto", target: "p1", on: false });
  eq(m.view("p1").review!.entries[0].pts, 10);
});

test("Sterne landen bei den besten Antworten, Spielende mit Gewinner", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "settings", patch: { rounds: 3 } });
  const letters: string[] = [];
  for (let round = 1; round <= 3; round++) {
    toWrite(m);
    letters.push(m.state.letter);
    write(m, (id, i, l) => (id === "p1" ? `${l}eins${i}` : i === 0 ? `${l}zwei` : ""));
    m.advance(60_000);
    m.advance(3000);
    if (round === 1) m.ok("p2", { type: "like", target: "p1", on: true });
    for (let i = 0; i < m.state.active.length; i++) m.ok("p1", { type: "next" });
    if (round < 3) {
      eq(m.state.phase, "board");
      m.ok("p1", { type: "next" });
    }
  }
  eq(new Set(letters).size, 3, "kein Buchstabe doppelt");
  eq(m.state.phase, "done");
  const res = m.result()!;
  eq(res.winners, ["p1"]);
  const best = m.view("p2").best!;
  eq(best[0].likes, 1);
  eq(best[0].by, "p1");
});

test("Nochmal spielen: Einstellungen + Kategorien bleiben, Punkte neu", () => {
  const m = makeMatch(2);
  m.ok("p1", { type: "settings", patch: { rounds: 7, timer: 90 } });
  m.ok("p1", { type: "addCat", name: "Superheld" });
  toWrite(m);
  const carry = structuredClone(game.carryOver!(m.state));
  const m2 = makeMatch(2, { carry, seed: 5 });
  eq(m2.state.settings.rounds, 7);
  eq(m2.state.settings.timer, 90);
  assert(m2.state.cats.some((c) => c.name === "Superheld" && c.on));
  eq(m2.state.scores, { p1: 0, p2: 0 });
  m2.ok("p1", { type: "addCat", name: "Neu" });
  eq(new Set(m2.state.cats.map((c) => c.id)).size, m2.state.cats.length, "IDs eindeutig");
});

test("Ungültige Züge werden abgefangen", () => {
  const m = makeMatch(2);
  assert(m.move("p1", null) !== null);
  assert(m.move("p1", { type: "answers", answers: ["a"] }) !== null, "nicht in prep");
  toWrite(m);
  assert(m.move("p1", { type: "answers", answers: ["a"] }) !== null, "falsche Länge");
  assert(m.move("p1", { type: "answers", answers: m.state.active.map(() => 5) }) !== null, "keine Strings");
  assert(m.move("p1", { type: "answers", answers: m.state.active.map(() => "x".repeat(500)) }) !== null, "zu lang");
  assert(m.move("p1", { type: "veto", target: "p2", on: true }) !== null, "nicht in write");
  assert(m.move("p1", { type: "addCat", name: "x" }) !== null, "nicht nach Start");
});

test("Zustand ist JSON-/structured-clone-fähig", () => {
  const m = makeMatch(3);
  toWrite(m);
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
