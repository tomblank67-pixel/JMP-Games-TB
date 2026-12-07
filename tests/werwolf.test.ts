/**
 * Logik-Tests für „Werwolf“ (games/werwolf/server.ts + rules.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht.
 */
import werwolf, { type Move, type State, type View } from "../games/werwolf/server";
import { buildDeck, checkWinner, DEFAULT_SETTINGS, maxWolves, readSettings, type RoleId } from "../games/werwolf/rules";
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

function makeMatch(n = 6, opts: { seed?: number; settings?: Record<string, unknown>; roles?: RoleId[] } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: "p1",
    carry: null,
  };
  let state: State = structuredClone(werwolf.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    set state(s: State) {
      state = s;
    },
    advance(ms: number) {
      clock += ms;
    },
    move(pid: string, move: unknown): string | null {
      const err = werwolf.validateMove(state, pid, move, ctx);
      if (err) return err;
      state = structuredClone(werwolf.applyMove(state, pid, move as Move, ctx));
      return null;
    },
    ok(pid: string, move: unknown) {
      const err = m.move(pid, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${pid} abgelehnt: ${err}`);
    },
    view(pid: string): View {
      return JSON.parse(JSON.stringify(werwolf.getView(state, pid, ctx)));
    },
    timeout() {
      const d = werwolf.nextDeadline!(state, ctx);
      if (d !== null && clock >= d) state = structuredClone(werwolf.onTimeout!(state, ctx));
    },
    result: () => werwolf.getResult(state, ctx),
    who: (r: RoleId) => Object.keys(state.roles).filter((id) => state.roles[id] === r),
  };
  if (opts.settings) m.ok("p1", { type: "settings", patch: opts.settings });
  m.ok("p1", { type: "start" });
  // Rollen für den Test fest vorgeben (Reihenfolge = Spieler ohne Spielleiter)
  if (opts.roles) {
    const ids = Object.keys(state.roles);
    ids.forEach((id, i) => (state.roles[id] = opts.roles![i]));
  }
  return m;
}
type Match = ReturnType<typeof makeMatch>;

function allReady(m: Match) {
  for (const id of Object.keys(m.state.roles)) m.ok(id, { type: "ready" });
}

/** Fake-Schritte (tote Rolle) per Zeit überspringen */
function skipFake(m: Match) {
  while (m.state.phase === "night" && m.state.stepFake) {
    m.advance(20_000);
    m.timeout();
  }
}

// ------------------------------------------------------------------ Regeln

test("Kartenstapel: Wolfszahl automatisch, Dorf in der Überzahl", () => {
  const d = buildDeck(DEFAULT_SETTINGS, 8) as RoleId[];
  eq(d.length, 8);
  eq(d.filter((r) => r === "wolf").length, 2);
  assert(d.includes("seherin") && d.includes("hexe") && d.includes("jaeger"));
  eq(maxWolves(5), 2);
  const many = buildDeck({ ...DEFAULT_SETTINGS, wolves: 6 }, 7) as RoleId[];
  eq(many.filter((r) => r === "wolf").length, 3);
  assert(typeof buildDeck({ ...DEFAULT_SETTINGS, mode: "leiter", amor: true }, 5) === "string", "zu viele Rollen für 4 Karten");
});

test("Siegbedingungen inkl. gemischtem Liebespaar", () => {
  const wolf = (id: string) => id === "w";
  eq(checkWinner(["a", "b", "w"], wolf, null), null);
  eq(checkWinner(["a", "w"], wolf, null), "wolf");
  eq(checkWinner(["a", "b"], wolf, null), "dorf");
  eq(checkWinner(["a", "w"], wolf, ["a", "w"]), "paar");
  eq(checkWinner([], wolf, null), "none");
});

test("readSettings verwirft Unsinn", () => {
  const s = readSettings({ mode: "x", wolves: 99, seherin: "ja", vote: "digital" });
  eq(s.mode, "app");
  eq(s.wolves, 0);
  eq(s.seherin, true);
  eq(s.vote, "digital");
});

// ------------------------------------------------------------------ Ablauf

test("Nur der Host stellt ein und teilt aus", () => {
  let clock = 0;
  const ctx: GameContext = {
    players: Array.from({ length: 5 }, (_, i) => ({ id: `p${i + 1}`, name: `S${i + 1}`, seat: i })),
    random: seeded(3),
    now: () => clock++,
    hostId: "p1",
  };
  const s = werwolf.setup(ctx);
  assert(werwolf.validateMove(s, "p2", { type: "start" }, ctx));
  assert(werwolf.validateMove(s, "p1", { type: "settings", patch: { hack: 1 } }, ctx));
  eq(werwolf.validateMove(s, "p1", { type: "settings", patch: { amor: true } }, ctx), null);
});

test("Sicht: Rollen geheim, Wölfe kennen ihr Rudel", () => {
  const m = makeMatch(7, { roles: ["wolf", "wolf", "seherin", "hexe", "jaeger", "dorf", "dorf"] });
  const v1 = m.view("p1");
  eq(v1.me.role, "wolf");
  eq(v1.me.pack, ["p2"]);
  const v3 = m.view("p3");
  eq(v3.me.pack, []);
  eq(v3.ghost, null);
  eq(v3.lead, null);
  const raw = JSON.stringify(v3);
  assert(!raw.includes('"wolf"') || !raw.includes("p1\":\"wolf"), "keine fremden Rollen");
  eq(v3.deck, { wolf: 2, seherin: 1, hexe: 1, jaeger: 1, dorf: 2 });
});

test("Ganze Nacht: Wölfe einig → Seherin → Hexe heilt → niemand stirbt", () => {
  const m = makeMatch(7, { roles: ["wolf", "wolf", "seherin", "hexe", "jaeger", "dorf", "dorf"] });
  allReady(m);
  eq(m.state.phase, "night");
  eq(m.view("p1").step, "wolves");
  assert(m.move("p3", { type: "wolf", target: "p6" }), "Nicht-Wolf darf nicht wählen");
  assert(m.move("p1", { type: "wolf", target: "p2" }), "Wolf frisst keinen Wolf");
  m.ok("p1", { type: "wolf", target: "p6" });
  eq(m.view("p2").act?.kind === "wolves" && m.view("p2").act, { kind: "wolves", targets: ["p3", "p4", "p5", "p6", "p7"], votes: { p1: "p6" } });
  m.ok("p2", { type: "wolf", target: "p7" });
  eq(m.view("p1").step, "wolves", "uneinig → weiter warten");
  m.ok("p2", { type: "wolf", target: "p6" });
  eq(m.view("p1").step, "seherin");
  assert(m.view("p1").act === null, "Wolf sieht keine Seher-Aufgabe");
  m.ok("p3", { type: "seer", target: "p1" });
  const sv = m.view("p3");
  eq(sv.act?.kind === "seherin" && sv.act.pick, { target: "p1", wolf: true, round: 1 });
  assert(m.move("p3", { type: "seer", target: "p2" }), "nur ein Blick pro Nacht");
  m.ok("p3", { type: "seerDone" });
  eq(m.view("p4").step, "hexe");
  const hv = m.view("p4").act;
  assert(hv?.kind === "hexe" && hv.victim === "p6", "Hexe sieht das Opfer");
  assert(m.view("p5").act === null, "nur die Hexe sieht das Opfer");
  m.ok("p4", { type: "witch", heal: true, poison: null });
  eq(m.state.phase, "day");
  eq(m.view("p6").news, []);
  eq(m.state.alive.length, 7);
  eq(m.view("p4").me.potions, { heal: false, poison: true });
  eq(m.view("p3").me.seen.length, 1);
});

test("Tag live: Host verbannt, Rolle wird gezeigt, Nacht 2 ohne Amor", () => {
  const m = makeMatch(7, { roles: ["wolf", "wolf", "seherin", "hexe", "jaeger", "dorf", "dorf"] });
  allReady(m);
  m.ok("p1", { type: "wolf", target: "p6" });
  m.ok("p2", { type: "wolf", target: "p6" });
  m.ok("p3", { type: "seer", target: "p7" });
  m.ok("p3", { type: "seerDone" });
  m.ok("p4", { type: "witch", heal: false, poison: null });
  eq(m.state.phase, "day");
  eq(m.view("p2").news, ["p6"]);
  eq(m.view("p2").deaths[0].role, "dorf");
  eq(m.view("p2").deaths[0].how, "nacht");
  assert(m.move("p2", { type: "banish", target: "p1" }), "nur Host");
  m.ok("p1", { type: "banish", target: "p2" });
  eq(m.state.phase, "verdict");
  eq(m.view("p3").verdict?.id, "p2");
  m.ok("p1", { type: "night" });
  eq(m.state.round, 2);
  eq(m.state.steps, ["wolves", "seherin", "hexe"]);
});

test("Tote Seherin: Schritt läuft mit Schein-Dauer weiter", () => {
  const m = makeMatch(7, { roles: ["wolf", "wolf", "seherin", "hexe", "jaeger", "dorf", "dorf"] });
  allReady(m);
  m.ok("p1", { type: "wolf", target: "p3" });
  m.ok("p2", { type: "wolf", target: "p3" });
  m.ok("p3", { type: "seer", target: "p5" });
  m.ok("p3", { type: "seerDone" });
  m.ok("p4", { type: "witch", heal: false, poison: null });
  m.ok("p1", { type: "banish", target: null });
  m.ok("p1", { type: "night" });
  m.ok("p1", { type: "wolf", target: "p6" });
  m.ok("p2", { type: "wolf", target: "p6" });
  eq(m.view("p5").step, "seherin");
  assert(m.state.stepFake, "Schein-Schritt");
  const d = werwolf.nextDeadline!(m.state, m.ctx)!;
  assert(d - m.ctx.now() >= 7000, "dauert ein paar Sekunden");
  m.advance(d - m.ctx.now());
  m.timeout();
  eq(m.view("p5").step, "hexe");
});

test("Liebespaar stirbt gemeinsam, Jäger reißt jemanden mit", () => {
  const m = makeMatch(8, {
    settings: { amor: true },
    roles: ["wolf", "wolf", "seherin", "hexe", "jaeger", "amor", "dorf", "dorf"],
  });
  allReady(m);
  eq(m.view("p6").step, "amor");
  assert(m.move("p6", { type: "amor", a: "p7", b: "p7" }), "zwei verschiedene");
  m.ok("p6", { type: "amor", a: "p5", b: "p7" });
  eq(m.view("p5").me.lover, "p7");
  eq(m.view("p8").me.lover, null);
  m.ok("p1", { type: "wolf", target: "p7" });
  m.ok("p2", { type: "wolf", target: "p7" });
  m.ok("p3", { type: "seer", target: "p8" });
  m.ok("p3", { type: "seerDone" });
  m.ok("p4", { type: "witch", heal: false, poison: null });
  // p7 tot → Geliebter p5 (Jäger) stirbt mit → Jäger schießt
  eq(m.state.phase, "hunter");
  eq(m.view("p8").hunter?.id, "p5");
  assert(m.view("p8").act === null);
  eq(m.view("p5").act?.kind, "hunter");
  m.ok("p5", { type: "hunter", target: "p1" });
  eq(m.state.phase, "day");
  eq(m.view("p8").news.sort(), ["p1", "p5", "p7"]);
  eq(m.view("p8").deaths.find((d) => d.id === "p1")?.how, "jaeger");
  eq(m.view("p8").deaths.find((d) => d.id === "p5")?.how, "nacht", "Liebeskummer nachts bleibt geheim");
});

test("Digitale Abstimmung: Gleichstand → niemand, Mehrheit → verbannt; Dorf gewinnt", () => {
  const m = makeMatch(5, { settings: { vote: "digital", hexe: false, jaeger: false }, roles: ["wolf", "seherin", "dorf", "dorf", "dorf"] });
  allReady(m);
  m.ok("p1", { type: "wolf", target: "p5" });
  m.ok("p2", { type: "seer", target: "p1" });
  m.ok("p2", { type: "seerDone" });
  eq(m.state.phase, "day");
  m.ok("p1", { type: "toVote" });
  assert(m.move("p5", { type: "vote", target: "p1" }), "Tote stimmen nicht");
  assert(m.move("p2", { type: "vote", target: "p2" }), "nicht sich selbst");
  m.ok("p1", { type: "vote", target: "p2" });
  m.ok("p2", { type: "vote", target: "p1" });
  eq(m.view("p3").vote?.voted.sort(), ["p1", "p2"]);
  eq(m.view("p3").vote?.mine, undefined);
  m.ok("p3", { type: "vote", target: "p1" });
  m.ok("p4", { type: "vote", target: "p2" });
  eq(m.state.phase, "verdict");
  eq(m.view("p1").verdict?.id, null, "Gleichstand");
  m.ok("p1", { type: "night" });
  m.ok("p1", { type: "wolf", target: "p4" });
  m.ok("p2", { type: "seer", target: "p3" });
  m.ok("p2", { type: "seerDone" });
  m.ok("p1", { type: "toVote" });
  m.ok("p2", { type: "vote", target: "p1" });
  m.ok("p3", { type: "vote", target: "p1" });
  m.ok("p1", { type: "vote", target: "p2" });
  eq(m.state.phase, "done");
  const r = m.result()!;
  eq(r.winners.sort(), ["p2", "p3", "p4", "p5"]);
  const f = m.view("p1").final!;
  eq(f.winner, "dorf");
  eq(f.roles.length, 5);
});

test("Wölfe gewinnen bei Gleichstand der Zahl", () => {
  const m = makeMatch(5, { settings: { hexe: false, jaeger: false }, roles: ["wolf", "seherin", "dorf", "dorf", "dorf"] });
  allReady(m);
  m.ok("p1", { type: "wolf", target: "p2" });
  // Die Seherin stirbt erst im Morgengrauen – in dieser Nacht ist sie noch dran
  m.ok("p2", { type: "seer", target: "p3" });
  m.ok("p2", { type: "seerDone" });
  m.ok("p1", { type: "banish", target: "p3" });
  m.ok("p1", { type: "night" });
  m.ok("p1", { type: "wolf", target: "p4" });
  skipFake(m);
  eq(m.state.phase, "done");
  eq(m.result()!.winners, ["p1"]);
});

test("Zeitlimit: uneinige Wölfe → eine der Stimmen zählt; Jäger-Timeout", () => {
  const m = makeMatch(7, { roles: ["wolf", "wolf", "seherin", "hexe", "jaeger", "dorf", "dorf"] });
  allReady(m);
  m.ok("p1", { type: "wolf", target: "p6" });
  m.ok("p2", { type: "wolf", target: "p5" });
  m.advance(200_000);
  m.timeout();
  eq(m.view("p3").step, "seherin");
  assert(m.state.victim === "p5" || m.state.victim === "p6");
  m.advance(200_000);
  m.timeout();
  m.advance(200_000);
  m.timeout();
  if (m.state.phase === "hunter") {
    m.advance(200_000);
    m.timeout();
  }
  eq(m.state.phase, "day");
});

test("Spielleiter-Modus: Host ohne Karte, sieht alle Rollen, beendet das Spiel", () => {
  const m = makeMatch(6, { settings: { mode: "leiter" } });
  eq(m.state.leader, "p1");
  eq(Object.keys(m.state.roles).length, 5);
  eq(m.view("p1").me.role, null);
  allReady(m);
  eq(m.state.phase, "leiter");
  const lv = m.view("p1");
  assert(lv.lead && Object.keys(lv.lead.roles).length === 5);
  eq(m.view("p2").lead, null);
  assert(m.move("p2", { type: "lkill", id: "p3", alive: false }), "nur Spielleiter");
  m.ok("p1", { type: "lkill", id: "p3", alive: false });
  eq(m.view("p2").alive.includes("p3"), false);
  m.ok("p1", { type: "ltime", night: false });
  eq(m.view("p2").time, "day");
  m.ok("p1", { type: "lend", winner: "dorf" });
  eq(m.state.phase, "done");
  assert(!m.result()!.winners.includes("p1"), "Spielleiter gewinnt nicht mit");
});

test("Geisterblick nur für Ausgeschiedene (wenn erlaubt)", () => {
  const m = makeMatch(7, { roles: ["wolf", "wolf", "seherin", "hexe", "jaeger", "dorf", "dorf"] });
  allReady(m);
  m.ok("p1", { type: "wolf", target: "p6" });
  m.ok("p2", { type: "wolf", target: "p6" });
  m.ok("p3", { type: "seer", target: "p7" });
  m.ok("p3", { type: "seerDone" });
  m.ok("p4", { type: "witch", heal: false, poison: null });
  assert(m.view("p6").ghost, "Toter sieht alle Rollen");
  eq(m.view("p7").ghost, null);
});

test("„Nochmal spielen“ behält die Einstellungen", () => {
  const m = makeMatch(6, { settings: { amor: true, vote: "digital" } });
  const carry = werwolf.carryOver!(m.state);
  const s2 = werwolf.setup({ ...m.ctx, carry });
  eq(s2.settings.amor, true);
  eq(s2.settings.vote, "digital");
});

// ------------------------------------------------------------------ Lauf

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`  ✓ ${t.name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${t.name}\n    ${(e as Error).message}`);
  }
}
console.log(failed ? `\nwerwolf: ${failed} von ${tests.length} Tests fehlgeschlagen` : `\nwerwolf: alle ${tests.length} Tests grün`);
if (failed) process.exit(1);
