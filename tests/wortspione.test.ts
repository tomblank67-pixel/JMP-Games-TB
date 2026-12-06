/**
 * Logik-Tests für „Wortspione“ (games/wortspione/server.ts + rules.ts + words.ts).
 *
 *   npm test
 *
 * Mini-Harness wie in tests/schiffe.test.ts: validateMove → applyMove → getResult,
 * Zustand per structured clone gespeichert, Views laufen durch JSON wie über das Netz.
 */
import ws, { type Move, type State, type Team, type View } from "../games/wortspione/server";
import { RULES, clueError, otherTeam } from "../games/wortspione/rules";
import { WORDS } from "../games/wortspione/words";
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

function makeMatch(playerCount = 4, opts: { seed?: number; carry?: unknown } = {}) {
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => 1_000_000,
    hostId: "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(ws.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    move(playerId: string, move: unknown): string | null {
      const err = ws.validateMove(state, playerId, move, ctx);
      if (err) return err;
      state = structuredClone(ws.applyMove(state, playerId, move as Move, ctx));
      return null;
    },
    ok(playerId: string, move: unknown) {
      const err = m.move(playerId, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${playerId} abgelehnt: ${err}`);
    },
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(ws.getView(state, playerId, ctx)));
    },
    result: () => ws.getResult(state, ctx),
    /** Wer hat welche Rolle? */
    who(team: Team, role: "chef" | "agent"): string {
      const id = Object.keys(state.members).find((k) => state.members[k].team === team && state.members[k].role === role);
      if (!id) throw new Error(`kein ${role} in ${team}`);
      return id;
    },
    /** Feste Teams: p1 Chef Rot, p2 Agent Rot, p3 Chef Blau, p4 Agent Blau */
    fixedTeams() {
      m.ok("p1", { type: "join", team: "rot", role: "chef" });
      m.ok("p2", { type: "join", team: "rot", role: "agent" });
      m.ok("p3", { type: "join", team: "blau", role: "chef" });
      m.ok("p4", { type: "join", team: "blau", role: "agent" });
    },
    indexOf(color: string, skip = 0): number {
      const idx = state.cards.map((c, i) => (c.color === color && !c.revealed ? i : -1)).filter((i) => i >= 0);
      return idx[skip];
    },
  };
  return m;
}

/** Startet mit festen Teams, liefert Chef/Agent des Startteams. */
function started(seed = 1) {
  const m = makeMatch(4, { seed });
  m.fixedTeams();
  m.ok("p1", { type: "begin" });
  const team = m.state.turn;
  const chef = team === "rot" ? "p1" : "p3";
  const agent = team === "rot" ? "p2" : "p4";
  const otherAgent = team === "rot" ? "p4" : "p2";
  const otherChef = team === "rot" ? "p3" : "p1";
  return { m, team, chef, agent, otherAgent, otherChef };
}

// ------------------------------------------------------------------ Wörter

test("Wörterpool: groß, eindeutig, kurze Einzelwörter", () => {
  assert(WORDS.length >= 1000, `nur ${WORDS.length} Wörter`);
  const lower = new Set(WORDS.map((w) => w.toLocaleLowerCase("de")));
  eq(lower.size, WORDS.length, "Duplikate:");
  for (const w of WORDS) {
    assert(/^\p{Lu}\p{Ll}+$/u.test(w), `seltsames Wort: ${w}`);
    assert(w.length <= 12, `zu lang: ${w}`);
  }
});

// ------------------------------------------------------------------ Aufbau

test("Setup: 25 verschiedene Karten, 9/8/7/1 verteilt, Teams ausgeglichen", () => {
  const m = makeMatch(5);
  const s = m.state;
  eq(s.cards.length, 25);
  eq(new Set(s.cards.map((c) => c.word)).size, 25);
  const count = (c: string) => s.cards.filter((x) => x.color === c).length;
  eq(count(s.startTeam), RULES.startCards);
  eq(count(otherTeam(s.startTeam)), RULES.startCards - 1);
  eq(count("neutral"), RULES.neutral);
  eq(count("bombe"), RULES.bombs);
  const teams = Object.values(s.members).map((x) => x.team);
  assert(Math.abs(teams.filter((t) => t === "rot").length - teams.filter((t) => t === "blau").length) <= 1);
  for (const t of ["rot", "blau"] as Team[]) {
    eq(Object.values(s.members).filter((x) => x.team === t && x.role === "chef").length, 1, `Chefs ${t}`);
  }
  eq(s.phase, "teams");
});

test("Teamwahl: keine Karten in der View, Chef-Wechsel, nur Host startet", () => {
  const m = makeMatch(4);
  eq(m.view("p2").cards.length, 0);
  m.fixedTeams();
  // p2 will Chef Rot werden → p1 wird Agent
  m.ok("p2", { type: "join", team: "rot", role: "chef" });
  eq(m.state.members.p1.role, "agent");
  eq(m.state.members.p2.role, "chef");
  assert(m.move("p2", { type: "begin" }) !== null, "Nicht-Host darf nicht starten");
  assert(m.view("p1").canBegin && !m.view("p2").canBegin);
  // p3 wechselt zu Rot → Blau hat keinen Chef mehr
  m.ok("p3", { type: "join", team: "rot", role: "agent" });
  assert(m.move("p1", { type: "begin" })?.includes("Spionchef"), "fehlender Chef");
  // p4 wird Chef Blau → Blau hat keinen Agenten
  m.ok("p4", { type: "join", team: "blau", role: "chef" });
  assert(m.move("p1", { type: "begin" })?.includes("Agenten"), "fehlender Agent");
  m.ok("p3", { type: "join", team: "blau", role: "agent" });
  m.ok("p1", { type: "begin" });
  eq(m.state.phase, "clue");
  eq(m.state.turn, m.state.startTeam);
});

// ------------------------------------------------------------------ Geheimhaltung

test("Agenten sehen keine Farben verdeckter Karten, Chefs schon", () => {
  const { m, agent, chef, otherChef } = started();
  const av = m.view(agent);
  assert(av.cards.every((c) => c.color === null), "Agent sieht Farben!");
  assert(!JSON.stringify(av).includes("bombe"), "Bombe in Agenten-View");
  assert(m.view(chef).cards.every((c) => c.color !== null));
  assert(m.view(otherChef).cards.every((c) => c.color !== null));
});

test("Markierungen sieht nur das eigene Team", () => {
  const { m, agent, otherAgent, chef } = started();
  m.ok(agent, { type: "mark", index: 3 });
  eq(m.view(agent).cards[3].marks, [agent]);
  eq(m.view(chef).cards[3].marks, [agent]);
  eq(m.view(otherAgent).cards[3].marks, []);
  m.ok(agent, { type: "mark", index: 3 });
  eq(m.view(agent).cards[3].marks, []);
  assert(m.move(chef, { type: "mark", index: 3 }) !== null, "Chef darf nicht markieren");
});

// ------------------------------------------------------------------ Hinweise

test("Hinweis-Regeln: ein Wort, nicht vom Tisch, nicht als Wortteil", () => {
  eq(clueError("Obst", ["Apfel", "Birne"]), null);
  assert(clueError("zwei Wörter", []));
  assert(clueError("apfel", ["Apfel"]));
  assert(clueError("Apfelbaum", ["Apfel"]));
  assert(clueError("Hausboot", ["Boot"]));
  assert(clueError("Baer", ["Bär"]));
  eq(clueError("Eis", ["Kreide"]), null);
  eq(clueError("Science-Fiction", []), null);
  assert(clueError("x", []));
});

test("Nur der Chef am Zug gibt Hinweise; Zahl wird geprüft", () => {
  const { m, chef, agent, otherChef } = started();
  assert(m.move(agent, { type: "clue", word: "Test", number: 1 }));
  assert(m.move(otherChef, { type: "clue", word: "Test", number: 1 }));
  assert(m.move(chef, { type: "clue", word: "Test", number: 10 }));
  assert(m.move(chef, { type: "clue", word: "Test", number: 1.5 }));
  assert(m.move(chef, { type: "clue", word: m.state.cards[0].word, number: 1 }));
  assert(m.move(agent, { type: "reveal", index: 0 }), "Raten vor dem Hinweis");
  m.ok(chef, { type: "clue", word: "Test", number: 1 });
  eq(m.state.phase, "guess");
  eq(m.view(agent).clue?.word, "Test");
  eq(m.view(agent).guessesLeft, 2);
});

// ------------------------------------------------------------------ Raten

test("Richtig geraten → weiter, Zahl+1 Versuche, dann Wechsel", () => {
  const { m, team, chef, agent, otherAgent } = started();
  m.ok(chef, { type: "clue", word: "Test", number: 1 });
  assert(m.move(otherAgent, { type: "reveal", index: m.indexOf(team) }), "anderes Team darf nicht raten");
  assert(m.move(chef, { type: "reveal", index: m.indexOf(team) }), "Chef darf nicht raten");
  assert(m.move(agent, { type: "pass" }), "Passen erst nach einem Versuch");
  m.ok(agent, { type: "reveal", index: m.indexOf(team) });
  eq(m.state.turn, team);
  eq(m.state.phase, "guess");
  m.ok(agent, { type: "reveal", index: m.indexOf(team) });
  eq(m.state.turn, otherTeam(team), "nach Zahl+1 ist Schluss");
  eq(m.state.phase, "clue");
});

test("Passant oder Gegnerkarte beendet den Zug, Passen auch", () => {
  const { m, team, chef, agent, otherChef, otherAgent } = started();
  m.ok(chef, { type: "clue", word: "Test", number: 3 });
  m.ok(agent, { type: "reveal", index: m.indexOf("neutral") });
  eq(m.state.turn, otherTeam(team));
  m.ok(otherChef, { type: "clue", word: "Noch", number: 0 });
  eq(m.view(otherAgent).guessesLeft, null, "0 = unbegrenzt");
  m.ok(otherAgent, { type: "reveal", index: m.indexOf(otherTeam(team)) });
  m.ok(otherAgent, { type: "pass" });
  eq(m.state.turn, team);
  m.ok(chef, { type: "clue", word: "Wieder", number: null });
  m.ok(agent, { type: "reveal", index: m.indexOf(otherTeam(team)) });
  eq(m.state.turn, otherTeam(team));
  assert(m.move(agent, { type: "reveal", index: 0 }));
});

test("Bombe → anderes Team gewinnt, alle sehen danach die Farben", () => {
  const { m, team, chef, agent } = started();
  m.ok(chef, { type: "clue", word: "Test", number: 2 });
  m.ok(agent, { type: "reveal", index: m.indexOf("bombe") });
  eq(m.state.phase, "over");
  eq(m.state.winner, otherTeam(team));
  const r = m.result();
  assert(r);
  eq(r.winners.sort(), (team === "rot" ? ["p3", "p4"] : ["p1", "p2"]).sort());
  assert(m.view(agent).cards.every((c) => c.color !== null));
  assert(m.move(agent, { type: "reveal", index: 0 }));
});

test("Alle eigenen Karten gefunden → Sieg (auch wenn der Gegner die letzte aufdeckt)", () => {
  const { m, team, chef, agent, otherChef, otherAgent } = started(7);
  const other = otherTeam(team);
  // Startteam deckt 8 eigene Karten auf (unbegrenzt)
  m.ok(chef, { type: "clue", word: "Alles", number: null });
  for (let i = 0; i < RULES.startCards - 1; i++) m.ok(agent, { type: "reveal", index: m.indexOf(team) });
  m.ok(agent, { type: "pass" });
  // Anderes Team deckt die letzte Karte des Startteams auf → Startteam gewinnt
  m.ok(otherChef, { type: "clue", word: "Hm", number: 1 });
  m.ok(otherAgent, { type: "reveal", index: m.indexOf(team) });
  eq(m.state.phase, "over");
  eq(m.state.winner, team);
  eq(m.state.reason, "cards");
  assert(m.result()?.message?.includes("gefunden"));
  eq(m.view(otherAgent).remaining[team], 0);
  void other;
});

test("Spionchef übernehmen (Notfall)", () => {
  const { m, chef, agent } = started();
  m.ok(agent, { type: "takeover" });
  eq(m.state.members[agent].role, "chef");
  eq(m.state.members[chef].role, "agent");
  assert(m.view(agent).cards.every((c) => c.color !== null));
});

test("Ungültige Züge werden sauber abgelehnt", () => {
  const { m, agent } = started();
  for (const bad of [null, 1, "x", {}, { type: "reveal" }, { type: "reveal", index: 25 }, { type: "mark", index: -1 }, { type: "join", team: "grün", role: "chef" }]) {
    assert(m.move(agent, bad) !== null, `angenommen: ${JSON.stringify(bad)}`);
  }
  assert(m.move("p99", { type: "pass" }) !== null);
});

// ------------------------------------------------------------------ Nochmal spielen

test("carryOver: Teams bleiben, Chef rückt weiter, Wörter wiederholen sich nicht", () => {
  const m = makeMatch(6);
  const words1 = new Set(m.state.cards.map((c) => c.word));
  const carry = structuredClone(ws.carryOver!(m.state));
  const n = makeMatch(7, { carry, seed: 2 });
  for (const id of ["p1", "p2", "p3", "p4", "p5", "p6"]) eq(n.state.members[id].team, m.state.members[id].team, id);
  for (const t of ["rot", "blau"] as Team[]) {
    assert(n.who(t, "chef") !== m.who(t, "chef"), `Chef ${t} hat nicht gewechselt`);
  }
  assert(n.state.members.p7, "Neuer Spieler bekommt ein Team");
  assert(n.state.cards.every((c) => !words1.has(c.word)), "Wörter wiederholt");
  const kaputt = makeMatch(4, { carry: { members: 5, usedWords: "x" } });
  eq(Object.keys(kaputt.state.members).length, 4);
});

// ------------------------------------------------------------------ Koop (2–3 Spieler)

function koop(players = 2, seed = 3) {
  const m = makeMatch(players, { seed });
  m.ok("p1", { type: "join", team: "rot", role: "chef" });
  for (let i = 2; i <= players; i++) m.ok(`p${i}`, { type: "join", team: "rot", role: "agent" });
  m.ok("p1", { type: "begin" });
  return m;
}

test("Koop: 2–3 Spieler alle in Rot, Rot beginnt mit 9 Karten, ab 4 Versus", () => {
  for (const n of [2, 3]) {
    const m = makeMatch(n);
    eq(m.state.mode, "koop");
    eq(m.state.startTeam, "rot");
    assert(Object.values(m.state.members).every((x) => x.team === "rot"), "alle in Rot");
    eq(Object.values(m.state.members).filter((x) => x.role === "chef").length, 1);
    eq(m.state.cards.filter((c) => c.color === "rot").length, 9);
    assert(m.move("p2", { type: "join", team: "blau", role: "chef" }), "Blau ist der Computer");
    m.ok("p1", { type: "shuffle" });
    assert(Object.values(m.state.members).every((x) => x.team === "rot"), "Mischen bleibt in Rot");
    eq(m.view("p1").missing, "");
  }
  eq(makeMatch(4).state.mode, "versus");
  const m = makeMatch(2);
  m.ok("p1", { type: "join", team: "rot", role: "agent" });
  m.ok("p2", { type: "join", team: "rot", role: "agent" });
  assert(m.move("p1", { type: "begin" })?.includes("Spionchef"));
});

test("Koop: nach jedem Zug deckt der Computer eine blaue Karte auf", () => {
  const m = koop(3);
  m.ok("p1", { type: "clue", word: "Test", number: 1 });
  m.ok("p2", { type: "reveal", index: m.indexOf("rot") });
  eq(m.state.phase, "guess");
  m.ok("p3", { type: "reveal", index: m.indexOf("neutral") });
  eq(m.state.phase, "clue");
  eq(m.state.turn, "rot", "Menschen bleiben dran");
  eq(m.view("p2").remaining.blau, 7, "Computer hat eine Karte aufgedeckt");
  const last = m.state.log[m.state.log.length - 1];
  eq(last.by, "computer");
  eq(last.guesses[0].color, "blau");
  eq(m.state.lastReveal?.by, "computer");
  // Passen löst ebenfalls einen Computerzug aus
  m.ok("p1", { type: "clue", word: "Weiter", number: 2 });
  m.ok("p2", { type: "reveal", index: m.indexOf("rot") });
  m.ok("p2", { type: "pass" });
  eq(m.view("p2").remaining.blau, 6);
  // Eine blaue Karte selbst aufdecken: Zug vorbei, Computer deckt zusätzlich eine auf
  m.ok("p1", { type: "clue", word: "Hm", number: 1 });
  m.ok("p2", { type: "reveal", index: m.indexOf("blau") });
  eq(m.view("p2").remaining.blau, 4);
});

test("Koop: Computer schneller → verloren (keine Gewinner, Titel „Verloren!“)", () => {
  const m = koop(2);
  for (let i = 0; i < 8 && m.state.phase !== "over"; i++) {
    m.ok("p1", { type: "clue", word: "Nix", number: 1 });
    m.ok("p2", { type: "reveal", index: m.indexOf("neutral") >= 0 ? m.indexOf("neutral") : m.indexOf("blau") });
  }
  eq(m.state.phase, "over");
  eq(m.state.winner, "blau");
  const r = m.result();
  assert(r);
  eq(r.winners, []);
  eq(r.title, "Verloren!");
  assert(r.message?.includes("Gegner"));
});

test("Koop: alle eigenen Karten gefunden → alle gewinnen; Bombe → verloren", () => {
  const m = koop(3);
  m.ok("p1", { type: "clue", word: "Alles", number: null });
  for (let i = 0; i < 9; i++) m.ok(i % 2 ? "p3" : "p2", { type: "reveal", index: m.indexOf("rot") });
  eq(m.state.winner, "rot");
  const r = m.result();
  eq(r?.winners, ["p1", "p2", "p3"]);
  assert(r?.message?.includes("8 Karten"), r?.message);

  const b = koop(2);
  b.ok("p1", { type: "clue", word: "Bumm", number: 1 });
  b.ok("p2", { type: "reveal", index: b.indexOf("bombe") });
  eq(b.result()?.title, "Verloren!");
  eq(b.result()?.winners, []);
});

test("Koop/Versus-Wechsel über „Nochmal spielen“", () => {
  const a = koop(2);
  const chef1 = a.who("rot", "chef");
  const k2 = makeMatch(2, { carry: structuredClone(ws.carryOver!(a.state)), seed: 9 });
  assert(k2.who("rot", "chef") !== chef1, "Chef rückt weiter");
  const v = makeMatch(4, { carry: structuredClone(ws.carryOver!(a.state)), seed: 9 });
  eq(v.state.mode, "versus");
  for (const t of ["rot", "blau"] as Team[]) {
    eq(Object.values(v.state.members).filter((x) => x.team === t).length, 2, `Team ${t}`);
    v.who(t, "chef");
  }
  const back = makeMatch(3, { carry: structuredClone(ws.carryOver!(v.state)), seed: 4 });
  eq(back.state.mode, "koop");
  assert(Object.values(back.state.members).every((x) => x.team === "rot"));
  eq(Object.values(back.state.members).filter((x) => x.role === "chef").length, 1);
});

test("Zustand ist JSON-/structured-clone-fähig", () => {
  const { m } = started();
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
