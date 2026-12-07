/**
 * Logik-Tests für „Imposter“ (games/imposter/server.ts + rules.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht.
 */
import imposter, { type Move, type State, type View } from "../games/imposter/server";
import { CUSTOM_CAT, guessMatches, maxImposters, normalize, parseCustomWords, readSettings } from "../games/imposter/rules";
import { CATEGORY_NAMES } from "../games/imposter/words";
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

function makeMatch(playerCount = 5, opts: { seed?: number; carry?: unknown } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(imposter.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
    },
    move(playerId: string, move: unknown): string | null {
      const err = imposter.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(imposter.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move).slice(0, 80)} von ${playerId} abgelehnt: ${err}`);
    },
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(imposter.getView(state, playerId, ctx)));
    },
    timeout() {
      const d = imposter.nextDeadline!(state, ctx);
      if (d !== null && clock >= d) state = structuredClone(imposter.onTimeout!(state, ctx));
    },
    result: () => imposter.getResult(state, ctx),
    ids: () => ctx.players.map((p) => p.id),
    byRole: (r: string) => ctx.players.map((p) => p.id).filter((id) => state.roles[id] === r),
  };
  return m;
}
type Match = ReturnType<typeof makeMatch>;

/** Starten, alle bereit → Diskussion */
function toTalk(m: Match, settings: Record<string, unknown> = {}) {
  if (Object.keys(settings).length) m.ok("p1", { type: "settings", patch: settings });
  m.ok("p1", { type: "start" });
  for (const id of m.ids()) m.ok(id, m.state.mode === "fragen" ? { type: "ready", answer: `A-${id}` } : { type: "ready" });
  eq(m.state.phase, "talk");
}

/** Alle Lebenden wählen `target` (wer target ist, wählt jemand anderen Lebenden) */
function voteOut(m: Match, target: string) {
  if (m.state.phase === "talk") m.ok("p1", { type: "toVote" });
  const alive = m.ids().filter((id) => !m.state.out.some((o) => o.id === id));
  for (const id of alive) {
    const t = id === target ? alive.find((x) => x !== target)! : target;
    m.ok(id, { type: "vote", target: t });
  }
}

// ------------------------------------------------------------------ Regeln

test("Höchstzahl Imposter: Crew startet immer in der Überzahl", () => {
  eq(maxImposters(3, false), 1);
  eq(maxImposters(5, false), 2);
  eq(maxImposters(5, true), 1);
  eq(maxImposters(8, false), 3);
});

test("Eigene Wörter: Komma/Zeilen, Hinweis mit =, Dubletten raus", () => {
  eq(parseCustomWords("Pizza = Italien, sushi\nSushi\n\n Onkel Heinz : Bart"), [
    { w: "Pizza", h: "Italien" },
    { w: "sushi", h: "" },
    { w: "Onkel Heinz", h: "Bart" },
  ]);
});

test("Rate-Vergleich ignoriert Groß/Klein, Umlaute, Leerzeichen", () => {
  assert(guessMatches("  tannenbaum ", "Tannenbaum"));
  assert(guessMatches("Kaesefondue", "Käsefondue"));
  assert(guessMatches("der könig der löwen", "Der König der Löwen"));
  assert(!guessMatches("Baum", "Tannenbaum"));
  assert(!guessMatches("!!!", "Tannenbaum"));
  eq(normalize("Straße"), "strasse");
});

test("readSettings verwirft Unsinn", () => {
  const s = readSettings({ mode: "hack", imposters: 99, timer: 17, cats: ["Tiere", "Gibtsnicht"], custom: "x", jester: true });
  eq(s.mode, "klassisch");
  eq(s.imposters, 1);
  eq(s.timer, 180);
  eq(s.cats.length, CATEGORY_NAMES.length);
  eq(s.jester, true);
});

// ------------------------------------------------------------------ Einstellungen

test("Nur der Host stellt ein und startet; Werte werden geprüft", () => {
  const m = makeMatch();
  assert(m.move("p2", { type: "settings", patch: { mode: "chaos" } }));
  assert(m.move("p1", { type: "settings", patch: { mode: "quatsch" } }));
  assert(m.move("p1", { type: "settings", patch: { timer: 45 } }));
  assert(m.move("p1", { type: "settings", patch: { cats: ["Tiere", "Tiere"] } }));
  assert(m.move("p1", { type: "settings", patch: { __proto__x: 1 } }));
  assert(m.move("p2", { type: "start" }));
  m.ok("p1", { type: "settings", patch: { mode: "undercover", timer: 60, cats: ["Tiere"] } });
  eq(m.state.settings.mode, "undercover");
  m.ok("p1", { type: "settings", patch: { cats: [] } });
  eq(m.move("p1", { type: "start" }), "Wähle mindestens eine Kategorie");
});

test("Eigene Wörter: nur der Host sieht die Liste; Kategorie wird automatisch gewählt", () => {
  const m = makeMatch();
  m.ok("p1", { type: "custom", text: "Onkel Heinz = Bart, Omas Kuchen, Vereinsheim" });
  assert(m.state.settings.cats.includes(CUSTOM_CAT));
  eq(m.view("p1").settings.custom?.length, 3);
  eq(m.view("p2").settings.custom, null, "andere sehen die Wörter nicht");
  eq(m.view("p2").settings.customCount, 3);
  m.ok("p1", { type: "settings", patch: { cats: [CUSTOM_CAT] } });
  m.ok("p1", { type: "start" });
  assert(["Onkel Heinz", "Omas Kuchen", "Vereinsheim"].includes(m.state.word));
  eq(m.view("p1").settings.custom, null, "im Spiel auch für den Host weg");
});

// ------------------------------------------------------------------ Karten & Geheimnisse

test("Klassisch: richtige Rollenzahl, Crew sieht Wort, Imposter nicht", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const m = makeMatch(6, { seed });
    m.ok("p1", { type: "settings", patch: { imposters: 2, jester: true, hint: true } });
    m.ok("p1", { type: "start" });
    eq(m.byRole("imposter").length, 2);
    eq(m.byRole("jester").length, 1);
    for (const id of m.ids()) {
      const v = m.view(id);
      const json = JSON.stringify(v);
      const role = m.state.roles[id];
      if (role === "imposter") {
        eq(v.card?.kind, "imposter");
        assert(!json.includes(`"${m.state.word}"`), "Imposter darf das Wort nicht sehen");
        if (v.card?.kind === "imposter") eq(v.card.count, 2);
      } else {
        assert(json.includes(m.state.word));
      }
      assert(!json.includes('"roles"'), "keine Rollenliste in der View");
    }
  }
});

test("Undercover: Imposter hat anderes Wort und erfährt seine Rolle nicht", () => {
  const m = makeMatch(5, { seed: 3 });
  m.ok("p1", { type: "settings", patch: { mode: "undercover" } });
  m.ok("p1", { type: "start" });
  const imp = m.byRole("imposter")[0];
  const crew = m.byRole("crew")[0];
  const ci = m.view(imp).card;
  const cc = m.view(crew).card;
  assert(ci?.kind === "word" && cc?.kind === "word");
  assert(ci.word !== cc.word);
  eq(ci.word, m.state.iword);
  const json = JSON.stringify(m.view(imp));
  assert(!json.includes('"imposter"') && !json.includes(m.state.word), "kein Hinweis auf die Rolle oder das Crew-Wort");
});

test("Fragen: Antworten erst sichtbar, wenn alle bereit sind; Imposter-Frage bleibt geheim", () => {
  const m = makeMatch(4, { seed: 5 });
  m.ok("p1", { type: "settings", patch: { mode: "fragen" } });
  m.ok("p1", { type: "start" });
  assert(m.move("p2", { type: "ready" }), "Antwort Pflicht");
  m.ok("p2", { type: "ready", answer: "Sieben" });
  eq(m.view("p3").qa, null);
  assert(!JSON.stringify(m.view("p3")).includes("Sieben"));
  for (const id of ["p1", "p3", "p4"]) m.ok(id, { type: "ready", answer: `x${id}` });
  eq(m.state.phase, "talk");
  const v = m.view("p3");
  eq(v.qa?.question, m.state.q);
  eq(v.qa?.answers.find((a) => a.id === "p2")?.text, "Sieben");
  const crew = m.byRole("crew")[0];
  assert(!JSON.stringify(m.view(crew)).includes(m.state.iq), "Crew sieht die Imposter-Frage nicht");
});

test("Host kann nicht-bereite Spieler überspringen", () => {
  const m = makeMatch(4);
  m.ok("p1", { type: "start" });
  m.ok("p2", { type: "ready" });
  assert(m.move("p2", { type: "forceTalk" }));
  m.ok("p1", { type: "forceTalk" });
  eq(m.state.phase, "talk");
});

// ------------------------------------------------------------------ Diskussion

test("Timer: Pause, +30 s, Ablauf startet die Abstimmung", () => {
  const m = makeMatch(4);
  toTalk(m, { timer: 60 });
  const end = m.state.talkEnds!;
  m.advance(10_000);
  m.ok("p1", { type: "pause" });
  eq(imposter.nextDeadline!(m.state, m.ctx), null, "pausiert = kein Alarm");
  m.advance(100_000);
  m.ok("p1", { type: "resume" });
  m.ok("p1", { type: "addTime" });
  eq(m.state.talkEnds, end + 100_000 + 30_000);
  m.advance(200_000);
  m.timeout();
  eq(m.state.phase, "vote");
});

test("Ohne Timer: kein Alarm; nur der Host startet die Abstimmung", () => {
  const m = makeMatch(4);
  toTalk(m, { timerOn: false });
  eq(imposter.nextDeadline!(m.state, m.ctx), null);
  assert(m.move("p2", { type: "toVote" }));
  m.ok("p1", { type: "toVote" });
  eq(m.state.phase, "vote");
});

// ------------------------------------------------------------------ Abstimmung

test("Geheime Abstimmung: nur wer gewählt hat, nicht wen; kein Selbst-Votum", () => {
  const m = makeMatch(5);
  toTalk(m);
  m.ok("p1", { type: "toVote" });
  assert(m.move("p2", { type: "vote", target: "p2" }));
  assert(m.move("p2", { type: "vote", target: null }), "Niemand nur im Chaos");
  m.ok("p2", { type: "vote", target: "p3" });
  m.ok("p2", { type: "vote", target: "p4" }); // umentscheiden
  const v = m.view("p3");
  eq(v.vote?.voted, ["p2"]);
  eq(v.vote?.mine, undefined);
  eq(m.view("p2").vote?.mine, "p4");
  assert(!JSON.stringify(v).includes('"p2":"p4"'));
});

test("Crew wählt den Imposter raus (ohne letzte Chance) → Crew gewinnt", () => {
  const m = makeMatch(5, { seed: 7 });
  toTalk(m, { lastChance: false });
  const imp = m.byRole("imposter")[0];
  voteOut(m, imp);
  eq(m.state.phase, "done");
  const r = m.result()!;
  eq(r.winners.sort(), m.byRole("crew").sort());
  assert(r.message!.includes("Crew"));
  for (const id of m.byRole("crew")) eq(m.state.scores[id], 1);
  eq(m.view("p2").final?.word, m.state.word);
});

test("Unschuldiger raus → Runde 2; bei Gleichstand gewinnt der Imposter", () => {
  const m = makeMatch(4, { seed: 2 });
  toTalk(m);
  const imp = m.byRole("imposter")[0];
  const crew = m.byRole("crew");
  voteOut(m, crew[0]);
  eq(m.state.phase, "out");
  const v = m.view(crew[1]);
  eq(v.elim, { id: crew[0], imposter: false, wrongGuess: false });
  eq(v.impAlive, 1);
  assert(m.move(crew[0], { type: "vote", target: imp }), "Ausgeschiedene stimmen nicht");
  m.ok("p1", { type: "next" });
  eq(m.state.phase, "talk");
  eq(m.state.round, 2);
  voteOut(m, crew[1]);
  eq(m.state.phase, "done");
  eq(m.result()!.winners, [imp]);
});

test("Gleichstand → Stichwahl; erneuter Gleichstand → Los", () => {
  const m = makeMatch(4, { seed: 11 });
  toTalk(m, { lastChance: false });
  m.ok("p1", { type: "toVote" });
  m.ok("p1", { type: "vote", target: "p2" });
  m.ok("p2", { type: "vote", target: "p1" });
  m.ok("p3", { type: "vote", target: "p1" });
  m.ok("p4", { type: "vote", target: "p2" });
  eq(m.state.phase, "vote");
  assert(m.state.runoff);
  eq(m.state.candidates.sort(), ["p1", "p2"]);
  assert(m.move("p1", { type: "vote", target: "p3" }), "nur Stichwahl-Kandidaten");
  m.ok("p1", { type: "vote", target: "p2" });
  m.ok("p2", { type: "vote", target: "p1" });
  m.ok("p3", { type: "vote", target: "p1" });
  m.ok("p4", { type: "vote", target: "p2" });
  assert(m.state.lastVote?.byLot);
  assert(["p1", "p2"].includes(m.state.lastVote!.picked!));
  assert(m.state.out.length === 1 || m.state.phase === "done");
});

test("Host kann die Abstimmung vorzeitig auswerten", () => {
  const m = makeMatch(5, { seed: 4 });
  toTalk(m);
  m.ok("p1", { type: "toVote" });
  assert(m.move("p1", { type: "endVote" }), "ohne Stimmen nicht");
  const crew = m.byRole("crew").filter((id) => id !== "p2");
  m.ok("p2", { type: "vote", target: crew[0] });
  m.ok("p1", { type: "endVote" });
  eq(m.state.lastVote?.picked, crew[0]);
});

test("Jester rausgewählt → Jester gewinnt allein (+2)", () => {
  const m = makeMatch(5, { seed: 9 });
  toTalk(m, { jester: true });
  const j = m.byRole("jester")[0];
  voteOut(m, j);
  eq(m.result()!.winners, [j]);
  eq(m.state.scores[j], 2);
});

// ------------------------------------------------------------------ Raten

test("Letzte Chance: genau richtig geraten → Imposter gewinnt automatisch", () => {
  const m = makeMatch(5, { seed: 12 });
  toTalk(m);
  const imp = m.byRole("imposter")[0];
  voteOut(m, imp);
  eq(m.state.phase, "guess");
  assert(m.move("p1" === imp ? "p2" : "p1", { type: "guess", text: "x" }), "nur der Imposter rät");
  m.ok(imp, { type: "guess", text: ` ${m.state.word.toUpperCase()} ` });
  eq(m.state.phase, "done");
  eq(m.result()!.winners, [imp]);
});

test("Ungenauer Tipp: Crew entscheidet; Imposter darf nicht urteilen", () => {
  const m = makeMatch(5, { seed: 13 });
  toTalk(m);
  const imp = m.byRole("imposter")[0];
  voteOut(m, imp);
  m.ok(imp, { type: "guess", text: "Irgendwas" });
  eq(m.view(imp).guess?.canJudge, false);
  assert(m.move(imp, { type: "judge", correct: true }));
  const crew = m.byRole("crew")[0];
  eq(m.view(crew).guess?.text, "Irgendwas");
  m.ok(crew, { type: "judge", correct: false });
  eq(m.state.phase, "done");
  eq(m.result()!.winners.sort(), m.byRole("crew").sort());
});

test("Imposter meldet sich freiwillig; Crew-Mitglied darf nicht", () => {
  const m = makeMatch(5, { seed: 14 });
  toTalk(m);
  const imp = m.byRole("imposter")[0];
  const crew = m.byRole("crew")[0];
  eq(m.move(crew, { type: "claim" }), "Du bist kein Imposter 😉");
  m.ok(imp, { type: "claim" });
  eq(m.state.phase, "guess");
  assert(m.view(crew).guess?.claimed);
  if (imp !== "p1") {
    m.ok("p1", { type: "skipGuess" }); // Host überspringt → zählt als falsch
    assert(m.state.out.some((o) => o.id === imp) || m.state.phase === "done");
  }
});

test("Undercover: kein freiwilliges Raten", () => {
  const m = makeMatch(5, { seed: 15 });
  toTalk(m, { mode: "undercover" });
  eq(m.move(m.byRole("imposter")[0], { type: "claim" }), "Im Undercover-Modus nicht möglich");
});

// ------------------------------------------------------------------ Chaos

test("Chaos: „Niemand“ wählbar; Imposter-Zahl geheim", () => {
  let sawZero = false;
  for (let seed = 1; seed <= 40; seed++) {
    const m = makeMatch(6, { seed });
    toTalk(m, { mode: "chaos" });
    eq(m.view("p1").impAlive, null);
    m.ok("p1", { type: "toVote" });
    for (const id of m.ids()) m.ok(id, { type: "vote", target: null });
    eq(m.state.phase, "done");
    const r = m.result()!;
    if (m.state.impCount === 0) {
      sawZero = true;
      eq(r.winners.length, 6, "alle Crew gewinnen");
    } else {
      eq(r.winners.sort(), m.byRole("imposter").sort());
    }
  }
  assert(sawZero, "in 40 Partien mindestens einmal ohne Imposter");
});

// ------------------------------------------------------------------ Nochmal

test("Nochmal spielen: Einstellungen, Punkte und benutzte Wörter bleiben", () => {
  const m = makeMatch(5, { seed: 21 });
  m.ok("p1", { type: "settings", patch: { mode: "klassisch", timer: 120, cats: ["Tiere"] } });
  toTalk(m, { lastChance: false });
  const imp = m.byRole("imposter")[0];
  voteOut(m, imp);
  const word = m.state.word;
  const carry = structuredClone(imposter.carryOver!(m.state));
  const m2 = makeMatch(5, { seed: 21, carry });
  eq(m2.state.settings.timer, 120);
  eq(m2.state.settings.cats, ["Tiere"]);
  eq(m2.state.scores, m.state.scores);
  m2.ok("p1", { type: "start" });
  assert(m2.state.word !== word, "Wort wiederholt sich nicht direkt");
});

test("Zustand ist JSON-/structured-clone-fähig", () => {
  const m = makeMatch(5);
  toTalk(m, { mode: "fragen" });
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
