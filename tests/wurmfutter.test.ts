/**
 * Tests für „StöffStöff“: Server-Regeln (server.ts, rules.ts), Kampf-Regeln (logic.ts) und
 * der Netz-Teil (client-netz.ts) mit künstlicher Verzögerung, Ausfällen und Taktgeber-Wechsel.
 *
 *   npm test
 */
import game, { START_DELAY_MS, type Move, type State } from "../games/wurmfutter/server";
import { arrange, defaultConfig, farbe, leaders, lineup } from "../games/wurmfutter/rules";
import { SIM } from "../games/wurmfutter/logic";
import { Netz, clone, type World } from "../games/wurmfutter/client-netz";
import type { GameContext } from "../games/types";

const tests: { name: string; fn: () => void }[] = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const eq = (a: unknown, b: unknown, msg: string) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

let time = 1_000_000;
function mulberry(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function ctx(n: number, carry: unknown = null): GameContext {
  const random = mulberry(n * 77 + 5);
  return {
    players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: ["Anna", "Ben", "Cem", "Dana"][i], seat: i })),
    random,
    now: () => time,
    hostId: "p1",
    carry,
  };
}
function move(s: State, id: string, m: unknown, c: GameContext): State {
  const err = game.validateMove(s, id, m, c);
  assert(err === null, `Zug ${JSON.stringify(m)} von ${id} abgelehnt: ${err}`);
  return game.applyMove(s, id, m as Move, c);
}
const bad = (s: State, id: string, m: unknown, c: GameContext, msg: string) => assert(game.validateMove(s, id, m, c) !== null, msg);

// ------------------------------------------------------------------ Server

test("Vorbereitung: Rechte, Plätze, Einstellungen", () => {
  const c = ctx(3);
  let s = game.setup(c);
  eq(s.seats, ["p1", "p2", "p3", null], "Startplätze");
  bad(s, "p2", { type: "config", config: { karte: "sch" } }, c, "nur der Host stellt ein");
  bad(s, "p1", { type: "config", config: { wer: "duell" } }, c, "zu dritt kein Duell");
  bad(s, "p1", { type: "config", config: { modus: "rennen" } }, c, "zu dritt kein Rennen");
  bad(game.setup(ctx(4)), "p1", { type: "config", config: { wer: "drei" } }, ctx(4), "zu viert kein 1v1v1");
  bad(s, "p1", { type: "config", config: { karte: "loewe" } }, c, "unbekannte Karte");
  bad(s, "p1", { type: "config", config: { wer: "toString" } }, c, "geerbter Name");
  bad(s, "p2", { type: "seat", seat: 0 }, c, "besetzter Platz");
  bad(s, "p2", { type: "seat", seat: 1.5 }, c, "krummer Platz");
  bad(s, "p2", { type: "look", look: { waffe: "kanone", haar: "iro" } }, c, "unbekannte Waffe");
  for (const m of [null, 5, "go", {}, { type: "x" }]) bad(s, "p1", m, c, "Unsinn");
  bad(s, "p2", { type: "seat", seat: 3 }, c, "zu dritt gibt es nur drei Plätze");
  s = move(s, "p1", { type: "config", config: { wer: "alle" } }, c);
  s = move(s, "p2", { type: "seat", seat: 3 }, c);
  eq(s.seats, ["p1", null, "p3", "p2"], "umgesetzt");
  s = move(s, "p2", { type: "look", look: { waffe: "bogen", haar: "afro" } }, c);
  s = move(s, "p1", { type: "config", config: { wer: "team", karte: "sch" } }, c);
  s = move(s, "p1", { type: "mix" }, c);
  eq([...s.seats].filter(Boolean).sort(), ["p1", "p2", "p3"], "Mischen verliert niemanden");
  bad(s, "p2", { type: "go" }, c, "nur der Host startet");
  s = move(s, "p1", { type: "go" }, c);
  eq(s.match!.figs.length, 4, "vier Figuren");
  eq(s.match!.team, [0, 0, 1, 1], "Teams");
  assert(s.match!.figs.some((f) => f.id === "p2" && f.waffe === "bogen" && f.haar === "afro"), "Auswahl landet in der Figur");
  bad(s, "p1", { type: "config", config: {} }, c, "nach dem Start keine Einstellung");
});

test("Aufstellung mit und ohne Bots", () => {
  const cfg = { ...defaultConfig(3), wer: "alle" as const, bots: "leer" as const };
  eq(lineup(cfg, ["p1", null, "p2", "p3"], {}).map((f) => f.platz), [0, 2, 3], "zu dritt ohne Bot");
  eq(lineup({ ...cfg, wer: "team" }, ["p1", null, "p2", "p3"], {}).length, 4, "2 gegen 2 füllt immer auf");
  eq(lineup(cfg, ["p1", null, null, null], {}).length, 4, "allein immer mit Bots");
  eq(lineup({ ...cfg, wer: "duell" }, ["p1", "p2", null, null], {}).length, 2, "Duell");
  eq(lineup({ ...cfg, wer: "drei" }, ["p1", "p2", "p3", null], {}).length, 3, "1v1v1");
  eq(lineup({ ...cfg, wer: "drei", bots: "mittel" }, ["p1", null, null, null], {}).map((f) => f.id), ["p1", null, null], "1v1v1 mit Bots aufgefüllt");
  eq(arrange([null, null, "p1", "p1"], ["p1", "p2"], 2), ["p1", "p2", null, null], "Plätze aufräumen");
});

function started(n: number, config: object = {}) {
  const c = ctx(n);
  let s = game.setup(c);
  s = move(s, "p1", { type: "config", config }, c);
  s = move(s, "p1", { type: "go" }, c);
  time = s.match!.startAt + 30_000;
  return { s, c };
}

test("Punktestand: nur der Taktgeber, begrenzt, Sieg entscheidet der Server", () => {
  let { s, c } = started(2, { punkte: 5 });
  s = move(s, "p2", { type: "score", epoch: 1, score: [0, 5] }, c);
  eq(s.score, [0, 0], "p2 ist nicht Taktgeber");
  bad(s, "p1", { type: "score", epoch: 1, score: [0, 5000] }, c, "unmöglich viele Punkte");
  bad(s, "p1", { type: "score", epoch: 1, score: [1] }, c, "falsche Länge");
  bad(s, "p1", { type: "score", epoch: 1, score: [-1, 0] }, c, "negativ");
  s = move(s, "p1", { type: "score", epoch: 1, score: [3, 4] }, c);
  eq(game.getResult(s, c), null, "läuft noch");
  s = move(s, "p1", { type: "score", epoch: 1, score: [3, 5] }, c);
  eq(game.getResult(s, c)!.winners, ["p2"], "p2 gewinnt");
  eq(s.phase, "done", "fertig");
});

test("Team: Partner haben dieselbe Farbe, Gegner eine andere", () => {
  eq([0, 1, 2, 3].map((p) => farbe(p, true)), [0, 0, 1, 1], "Teamfarben");
  eq(new Set([0, 1, 2, 3].map((p) => farbe(p, false))).size, 4, "ohne Team vier Farben");
});

test("Team: Punkte zählen zusammen, beide gewinnen", () => {
  let { s, c } = started(4, { wer: "team", punkte: 5 });
  s = move(s, "p1", { type: "score", epoch: 1, score: [2, 2, 1, 3] }, c);
  eq(game.getResult(s, c), null, "4 : 4");
  s = move(s, "p1", { type: "score", epoch: 1, score: [2, 2, 1, 4] }, c);
  eq(game.getResult(s, c)!.winners, ["p3", "p4"], "Team 2");
  eq(leaders([2, 2, 4, 0], [0, 0, 1, 1]), [], "Gleichstand");
  eq(leaders([1, 3, 3], null), [], "Gleichstand jeder für sich");
});

test("Taktgeber wechselt, alte Meldungen zählen nicht, Entfernte werden Bots", () => {
  let { s, c } = started(3, { wer: "alle", punkte: 0 });
  s = move(s, "p2", { type: "lead", epoch: 1, to: "p2" }, c);
  eq([s.leader, s.epoch], ["p2", 2], "p2 übernimmt");
  s = move(s, "p3", { type: "lead", epoch: 1, to: "p3" }, c);
  eq([s.leader, s.epoch], ["p2", 2], "zu spät");
  bad(s, "p3", { type: "lead", epoch: 2, to: "p9" }, c, "unbekannter Spieler");
  s = move(s, "p1", { type: "score", epoch: 1, score: [1, 0, 0, 0] }, c);
  eq(s.score, [0, 0, 0, 0], "alter Taktgeber");
  s = move(s, "p2", game.kickMove, c);
  eq(s.leader, "p1", "nächster übernimmt");
  assert(s.match!.figs.filter((f) => f.id === null).length === 2, "Platz wird Bot");
  bad(s, "p1", { type: "ziel", epoch: s.epoch, win: 0 }, c, "kein Ziel in der Arena");
  s = move(s, "p1", { type: "score", epoch: s.epoch, score: [1, 0, 2, 0] }, c);
  s = move(s, "p1", { type: "end" }, c);
  eq(game.getResult(s, c)!.winners, ["p3"], "Host beendet: Führender gewinnt");
});

test("Vorauswahl passt zur Zahl der Leute", () => {
  eq([1, 2, 3, 4].map((n) => defaultConfig(n).wer), ["duell", "duell", "drei", "alle"], "Vorauswahl");
  assert([1, 2, 3, 4].every((n) => defaultConfig(n).modus === "arena"), "immer Arena");
  const { s, c } = started(2, { wer: "alle", karte: "sch" });
  const carry = clone(game.carryOver!(move(s, "p1", { type: "end" }, c)));
  eq(game.setup(ctx(2, carry)).config.wer, "alle", "gleiche Leute: Auswahl bleibt");
  eq(game.setup(ctx(3, carry)).config, { ...s.config, wer: "drei" }, "einer mehr: passender Modus, Karte bleibt");
});

test("Rennen und Übertrag in die nächste Runde", () => {
  let { s, c } = started(2, { modus: "rennen" });
  s = move(s, "p1", { type: "ziel", epoch: 1, win: 1 }, c);
  eq(game.getResult(s, c)!.winners, ["p2"], "Ziel erreicht");
  const carry = clone(game.carryOver!(s));
  eq(game.setup(ctx(2, carry)).config.modus, "rennen", "Modus bleibt");
  eq(game.setup(ctx(3, carry)).config, { ...s.config, modus: "arena", wer: "drei" }, "zu dritt kein Rennen mehr");
  eq(game.setup(ctx(2, { config: 5, seats: [], looks: {} })).config, defaultConfig(2), "kaputter Übertrag");
  assert(START_DELAY_MS > 1000, "Zeit für den Countdown");
});

// ------------------------------------------------------------------ Angriffe in der Luft

// Leere Testkarte: flacher Boden, nichts im Weg
(SIM.MAPS as any).leer = { id: "kol", w: 1900, top: -300, start: [600, 1000], pits: [], wet: [], solids: [], plats: [] };
const imFlug = (wpn: string, seed = 3) => {
  const w = SIM.create({ goal: 0, stop: 8, seed, map: "leer", wpn: [wpn, "degen"] } as any) as any;
  for (let i = 0; i < 90; i++) SIM.step(w, [0, 0]);
  const [f, o] = w.f;
  Object.assign(f, { x: 900, y: 0, vx: 0, vy: 0, face: 1, st: "free", t: 0, cd: 0, safe: 0, ground: true });
  Object.assign(o, { x: 1000, y: 0, vx: 0, vy: 0, face: -1, st: "free", t: 0, cd: 0, safe: 0, ground: true });
  return { w, f, o };
};
/** Springt und drückt in Schritt `at` die Taste; liefert alle Ereignisse und Zustände der Figur 0 */
const sprung = (w: any, at: number, taste: number, lang = 2, steps = 70, dir = 0) => {
  const ev: any[] = [], st = new Set<string>();
  for (let t = 0; t < steps; t++) {
    SIM.step(w, [dir | (t < at - 2 ? SIM.J : 0) | (t >= at && t < at + lang ? taste : 0), 0]);
    if (!w.f[0].ground) st.add(w.f[0].st);
    ev.push(...w.ev);
  }
  return { ev, st };
};

test("In der Luft greift jede Waffe wirklich an", () => {
  for (const [wpn, st] of [["degen", "lunge"], ["bogen", "draw"], ["lasso", "swirl"], ["stoss", "blast"]]) {
    const { w, o } = imFlug(wpn);
    o.x = 1150;
    const r = sprung(w, 9, SIM.A);
    assert(r.st.has(st) && !r.st.has("kick"), `${wpn}: ${[...r.st]}`);
  }
});

test("In der Luft: Degen und Pfeil treffen von oben, das Lasso fängt aus dem Sprung und fängt Springer", () => {
  const stich = imFlug("degen");
  assert(sprung(stich.w, 30, SIM.A).ev.some((e) => e.k === "kill" && e.how === "stab" && e.by === 0), "Stich von oben");
  const pfeil = imFlug("bogen");
  pfeil.o.x = 1150;
  const r = sprung(pfeil.w, 12, SIM.A, 14, 110);
  assert(r.ev.some((e) => e.k === "shoot") && r.ev.some((e) => e.k === "kill" && e.how === "arrow"), "Pfeil schräg nach unten");
  const seil = imFlug("lasso");
  seil.o.x = 900 + SIM.ROPE.far - 25;
  assert(sprung(seil.w, 9, SIM.A, 14, 130).ev.some((e) => e.k === "kill" && e.how === "slam"), "Lasso aus dem Sprung");
  // Springer fangen: der andere springt, während die Schlinge kreist
  let gefangen = 0;
  for (let j = 0; j < 16; j++) {
    const { w, o } = imFlug("lasso");
    o.x = 900 + SIM.ROPE.far - 25;
    for (let t = 0; t < 60; t++) {
      SIM.step(w, [t < 14 ? SIM.A : 0, t >= j && t < j + 14 ? SIM.J : 0]);
      if (w.ev.some((e: any) => e.k === "catch") && w.f[1].y < -20) gefangen++;
    }
  }
  assert(gefangen > 0, "Springer gefangen");
});

test("Flugkick: zweites Mal springen, einer pro Sprung; Stoß-Handschuhe erst Dash, dann Kick", () => {
  const a = imFlug("degen");
  a.o.x = 1150;
  const r = sprung(a.w, 12, SIM.J);
  assert(r.st.has("kick"), "zweites Springen kickt");
  assert(r.ev.some((e) => e.k === "knock") && !r.ev.some((e) => e.k === "kill"), "haut nur um");
  const s = imFlug("stoss");
  s.o.x = 1500;
  const taste = (t: number) => (t < 6 || (t >= 10 && t < 13) || (t >= 24 && t < 27) ? SIM.J : 0);
  const folge: string[] = [];
  for (let t = 0; t < 60; t++) {
    SIM.step(s.w, [taste(t), 0]);
    for (const e of s.w.ev) if (e.k === "dash" || e.k === "fly") folge.push(e.k);
  }
  eq(folge, ["dash", "fly"], "Dash, dann Kick");
  // Gedrückt halten löst nichts aus
  const h = imFlug("degen");
  h.o.x = 1500;
  for (let t = 0; t < 40; t++) {
    SIM.step(h.w, [SIM.J, 0]);
    assert(h.w.f[0].st !== "kick", "Halten kickt nicht");
  }
});

// ------------------------------------------------------------------ Karten: Hexenwald und Weltraum

/* eslint-disable @typescript-eslint/no-explicit-any */
const forest = (n = 2, seed = 1, team: number[] | null = null, extra = true): any =>
  SIM.create({ goal: 0, stop: 8, seed, map: "wald", wpn: Array(n).fill("degen"), team, extra } as any);
const put = (f: any, x: number, y: number, face: number) => Object.assign(f, { x, y, vx: 0, vy: 0, face, st: "free", t: 0, ground: y >= 0, plat: -1, safe: 0, fz: 0 });
/** Figur auf den bereiten Pilz fallen lassen, Rückgabe: Ereignis */
function drop(w: any): any {
  put(w.f[0], (SIM.MAPS as any)[w.map].w / 2, -110, 1);
  for (let t = 0; t < 60; t++) {
    SIM.step(w, w.f.map(() => 0));
    const e = w.ev.find((q: any) => q.k === "pilz");
    if (e) return e;
  }
  return null;
}
const asGnom = (f: any) => Object.assign(f, { fx: "gnom", fxT: SIM.PILZ.dauer, sword: false, cd: 0 });

test("Zauberpilz: lädt 15 Sekunden, trifft nur den Springer, wirkt 8 Sekunden", () => {
  const w = forest();
  assert(drop(w) === null, "am Anfang noch nicht bereit");
  w.pilz = 0;
  const e = drop(w);
  assert(e && e.v === 0 && w.f[0].fx && w.f[0].vy < -5, "Wirkung und Sprung nach oben");
  eq([w.f[1].fx, w.pilz], ["", 15 * 60], "der andere bekommt nichts, Pilz lädt");
  put(w.f[0], 200, 0, 1);
  put(w.f[1], 1500, 0, -1);
  let off = 0;
  let ready = 0;
  for (let t = 1; t <= 901; t++) {
    SIM.step(w, [0, 0]);
    if (!off && !w.f[0].fx) off = t;
    if (!ready && w.pilz === 0) ready = t;
  }
  assert(Math.abs(off - 480) <= 10 && Math.abs(ready - 900) <= 10, `Wirkung ${off}, bereit ${ready}`);
  assert(w.f[0].sword, "danach wieder bewaffnet");
  eq(forest(2, 1, null, false).pilz, -1, "Extra aus = kein Zauberpilz");
});

test("Zauberpilz: 25 % lahm, 25 % müder Arm, 30 % Schild, 20 % Gnom", () => {
  const n: Record<string, number> = {};
  for (let s = 1; s <= 2000; s++) {
    const w = forest(2, s * 7919);
    w.pilz = 0;
    const fx = drop(w).fx;
    n[fx] = (n[fx] ?? 0) + 1;
  }
  for (const [k, q] of [["lahm", 0.25], ["traege", 0.25], ["schild", 0.3], ["gnom", 0.2]] as const) assert(Math.abs(n[k] / 2000 - q) < 0.04, `${k}: ${n[k]}`);
});

test("Gnom: bohrt sich durch, ist dabei unverwundbar, danach 1,5 s Pause", () => {
  const w = forest();
  put(w.f[0], 500, 0, 1);
  put(w.f[1], 590, 0, -1);
  asGnom(w.f[0]);
  let hit = "";
  for (let t = 0; t < 40; t++) {
    SIM.step(w, [t === 0 ? SIM.A : 0, t === 4 ? SIM.A : 0]); // der andere sticht mitten hinein
    for (const e of w.ev) if (e.k === "kill") hit += `${e.v}:${e.how} `;
  }
  eq(hit, "1:bohr ", "nur der andere ist hin");
  const g = forest();
  put(g.f[0], 300, 0, 1);
  put(g.f[1], 1500, 0, -1);
  asGnom(g.f[0]);
  const starts: number[] = [];
  for (let t = 0; t < 300; t++) {
    SIM.step(g, [t % 6 === 0 ? SIM.A : 0, 0]);
    if (g.ev.some((e: any) => e.k === "bohrflug")) starts.push(t);
  }
  assert(starts.length >= 2 && starts[1] - starts[0] >= 90, `Pause: ${starts}`);
});

test("Gnom: am Schild prallt er ab und ist dann angreifbar", () => {
  const w = forest();
  put(w.f[0], 500, 0, 1);
  put(w.f[1], 600, 0, -1);
  asGnom(w.f[0]);
  const seen: string[] = [];
  for (let t = 0; t < 60 && !seen.includes("prall"); t++) {
    SIM.step(w, [t === 0 ? SIM.A : 0, SIM.B]);
    for (const e of w.ev) seen.push(e.k);
  }
  assert(seen.includes("prall") && !seen.includes("kill"), "abgeprallt, niemand tot");
  eq(w.f[0].st, "down", "liegt");
  assert(w.f[1].sh > 0 && w.f[1].st === "block", "ein Schild hält das aus");
});

test("Gnom: den Partner haut er nur um", () => {
  const w = forest(4, 3, [0, 0, 1, 1]);
  put(w.f[0], 600, 0, 1);
  put(w.f[1], 690, 0, -1);
  put(w.f[2], 2300, 0, -1);
  put(w.f[3], 2350, 0, -1);
  asGnom(w.f[0]);
  const seen: string[] = [];
  for (let t = 0; t < 40; t++) {
    SIM.step(w, [t === 0 ? SIM.A : 0, 0, 0, 0]);
    for (const e of w.ev) if (e.v === 1) seen.push(e.k);
  }
  assert(seen.includes("knock") && !seen.includes("kill"), `Partner: ${seen}`);
});

test("Weltraum: die Station hat keine Löcher, unter jeder Startfläche ist Boden", () => {
  for (const id of ["all", "all4"]) {
    const M = (SIM.MAPS as any)[id];
    eq(M.pits.length, 2, `${id}: nur außen geht es runter`);
    const [a, b] = [M.pits[0][1], M.pits[1][0]];
    assert(b - a > M.w * 0.5, `${id}: Station ist mindestens halb so breit wie die Karte`);
    for (const x of M.start) assert(x > a + 40 && x < b - 40, `${id}: Start auf der Station`);
    assert(M.plats.filter((p: any) => p.r).length >= 6, `${id}: Planeten zum Draufspringen`);
  }
});

const ship = (n: number, extra = true, seed = 3): any =>
  SIM.create({ goal: 0, stop: 8, seed, map: "geist", wpn: Array(n).fill("degen"), extra } as any);

test("Geisterschiff: die Lücken zum Wasser sind schmal, Start ist auf dem Deck", () => {
  for (const id of ["geist", "geist4"]) {
    const M = (SIM.MAPS as any)[id];
    const innen = M.pits.filter(([a, b]: number[]) => a > 0 && b < M.w);
    eq(innen.length, 2, `${id}: je eine Lücke zum Beiboot`);
    for (const [a, b] of innen) assert(b - a <= 80, `${id}: Lücke ${b - a}`);
    for (const x of M.start) assert(x > innen[0][1] + 40 && x < innen[1][0] - 40, `${id}: Start auf dem Deck`);
  }
});

test("Geisterschiff: alle 30 s Glocke, dann reißt die Welle um, wer unten steht", () => {
  const run = (y: number, extra: boolean) => {
    const w = ship(2, extra);
    const [a, b] = w.f;
    a.x = 850; b.x = 850; a.y = b.y = y; b.x += 90;
    const seen: string[] = [];
    let glocke = 0;
    for (let t = 1; t <= SIM.WOGE.per + 200; t++) {
      if (w.f[0].st === "free" && y) { w.f[0].y = y; w.f[0].vy = 0; w.f[0].ground = true; }
      SIM.step(w, [0, 0]);
      for (const e of w.ev) {
        if (e.k === "glocke") glocke = t;
        if (e.k === "knock" && e.how === "welle" && e.v === 0) seen.push("um");
        if (e.k === "kill") seen.push("tot");
      }
    }
    return { glocke, seen, x: w.f[0].x };
  };
  const unten = run(0, true);
  eq(unten.glocke, SIM.WOGE.per - SIM.WOGE.warn, "Glocke läutet vorher");
  eq(unten.seen, ["um"], "auf dem Deck: genau einmal umgeworfen, nicht tot");
  assert(unten.x > 950, `ein Stück mitgerissen: ${unten.x}`);
  eq(run(-232, true).seen, [], "oben trocken");
  const aus = run(0, false);
  eq([aus.glocke, aus.seen.length], [0, 0], "ohne Extra keine Welle");
});

test("Geisterschiff: über Bord durch die Welle bringt nur Punkte, wenn jemand vorher getroffen hat", () => {
  for (const n of [2, 4]) for (const vorher of [false, true]) {
    const w = ship(n);
    w.tick = SIM.WOGE.per - 1;
    w.score.fill(3);
    const f = w.f[0], M = SIM.MAPS[w.map as "bad"] as any, p = M.pits.find(([a, b]: number[]) => a > 0 && b > M.w / 2);
    f.x = p[0] - 90; f.y = 0;
    if (vorher) { f.by = 1; f.byT = 200; }
    let by: number | null = null;
    for (let t = 0; t < 400 && by === null; t++) {
      if (vorher) f.byT = Math.max(f.byT, 60);
      SIM.step(w, Array(n).fill(0));
      for (const e of w.ev) if (e.k === "kill" && e.v === 0) by = e.by as number;
    }
    eq(by, vorher ? 1 : -1, `${n} Spieler, vorher getroffen: ${vorher}`);
    eq([w.score[0], w.score[1]], [3, vorher ? 4 : 3], "Punkte");
  }
});

const cave = (n: number, extra = true): any =>
  SIM.create({ goal: 0, stop: 8, seed: 5, map: "drache", wpn: Array(n).fill("degen"), extra } as any);

test("Drachenhöhle: jede Standfläche gehört klar zu einer Etage", () => {
  for (const id of ["drache", "drache4"]) {
    const M = (SIM.MAPS as any)[id];
    const y = [...new Set([0, ...M.plats.map((p: any) => p.y), ...M.solids.map((p: any) => p.y)])] as number[];
    eq([0, 1, 2].map((n) => y.some((q) => SIM.etage(q) === n)), [true, true, true], `${id}: drei Etagen`);
    for (const p of M.pits) assert(p[1] - p[0] <= 100, `${id}: Lavaspalte schmal`);
  }
});

test("Drachenhöhle: nach genug Kills wacht der Drache auf und verbrennt genau eine Etage", () => {
  const D = SIM.DRACHE;
  const w = cave(3);
  for (let t = 0; t < 600; t++) SIM.step(w, [0, 0, 0]);
  eq(w.dr, { n: 0, t: 0, z: -1 }, "ohne Kills schläft er");
  w.dr.n = D.viele;
  const orte = [0, -118, -232];
  const log: string[] = [];
  let z = -1;
  for (let t = 1; t <= D.wach + D.glut + D.feuer + 5; t++) {
    w.f.forEach((f: any, i: number) => { if (f.st === "free") { f.x = [600, 530, 620][i]; f.y = orte[i]; f.vy = f.vx = 0; f.ground = true; } });
    SIM.step(w, [0, 0, 0]);
    for (const e of w.ev) {
      if (e.k === "wach" || e.k === "glut" || e.k === "feuer") log.push(`${e.k}@${t}`);
      if (e.k === "glut") z = e.z as number;
      if (e.k === "kill") log.push(`tot${e.v}:${e.how}:${e.by}`);
    }
  }
  eq(log, ["wach@1", `glut@${D.wach}`, `feuer@${D.wach + D.glut}`, `tot${z}:feuer:-1`], "Ablauf");
  eq(w.score, [0, 0, 0], "keine Punkte, kein Abzug");
  eq(w.dr, { n: 0, t: 0, z: -1 }, "danach schläft er wieder");
  eq(cave(2, false).dr, null, "ohne Extra kein Drache");
});

test("Drachenhöhle: Bots verlassen die glühende Etage meistens", () => {
  let tot = 0, runden = 0;
  for (let s = 1; s <= 24; s++) {
    const w = cave(4);
    w.seed = s * 977;
    const bots = [0, 1, 2, 3].map((i) => SIM.bot("schwer", i, s * 13 + i));
    for (let t = 0; t < 240; t++) SIM.step(w, bots.map((b) => b(w)));
    w.dr.n = 9;
    runden++;
    for (let t = 0; t < 240; t++) { SIM.step(w, bots.map((b) => b(w))); tot += w.ev.filter((e: any) => e.how === "feuer").length; }
  }
  assert(tot < runden * 1.2, `verbrannt: ${tot} in ${runden} Feuern`);
});

const temple = (wpn: string[], extra = true): any =>
  SIM.create({ goal: 0, stop: 8, seed: 5, map: "samurai", wpn, extra } as any);
/** Lässt alle einsteigen und stellt sie dann dorthin, wo sie gebraucht werden */
const place = (w: any, xs: number[]): void => {
  for (let t = 0; t < 80; t++) SIM.step(w, w.f.map(() => 0));
  w.f.forEach((f: any, i: number) => { f.x = xs[i]; f.y = 0; f.vx = f.vy = 0; f.st = "free"; f.t = 0; f.ground = true; f.plat = -1; f.safe = 0; f.face = f.x < xs[1 - i]! ? 1 : -1; });
};

test("Samurai-Tempel: Papier hält Pfeile auf, von beiden Seiten", () => {
  const q = (SIM.MAPS as any).samurai.papier[0];
  for (const [a, b] of [[q.x0 - 110, q.x0 + 60], [q.x0 + 60, q.x0 - 110]]) for (const extra of [true, false]) {
    const w = temple(["bogen", "degen"], extra);
    place(w, [a!, b!]);
    let tot = 0, riss = 0;
    for (let t = 0; t < 120; t++) {
      SIM.step(w, [t < 3 ? SIM.A : 0, 0]);
      for (const e of w.ev) { if (e.k === "kill") tot++; if (e.k === "riss") riss++; }
    }
    eq([tot, riss], [extra ? 0 : 1, 0], `Pfeil von ${a} nach ${b}, Papier ${extra}`);
  }
});

test("Samurai-Tempel: ein Stich reißt die Wand auf und trifft durch sie hindurch, nach 15 s ist sie wieder da", () => {
  const w = temple(["degen", "degen"]), q = (SIM.MAPS as any).samurai.papier[0];
  place(w, [q.x0 - 40, q.x0 + 26]);
  assert(SIM.hinter(w, w.f[1].x, 0) === 0 && SIM.hinter(w, w.f[0].x, 0) === -1, "der eine steht dahinter, der andere nicht");
  const log: string[] = [];
  let heil = 0;
  for (let t = 1; t <= SIM.PAPIER.weg + 40; t++) {
    SIM.step(w, [t === 1 ? SIM.A : 0, 0]);
    for (const e of w.ev) { if (t < 40 && (e.k === "kill" || e.k === "riss")) log.push(e.k as string); if (e.k === "heil") heil = t; }
  }
  eq(log.sort(), ["kill", "riss"], "Wand auf, Gegner getroffen");
  assert(heil > SIM.PAPIER.weg && heil < SIM.PAPIER.weg + 30, `wieder heil: ${heil}`);
});

test("El Dorado: es blubbert erst, dann trägt jede Fontäne auf ihren Balkon und tötet nicht", () => {
  for (const [map, n] of [["gold", 2], ["gold4", 4]] as const) for (const extra of [true, false]) {
    const quell = (SIM.MAPS as any)[map].quell;
    eq(quell.length, 3, "drei Fontänen");
    quell.forEach((p: any, k: number) => {
      const w: any = SIM.create({ goal: 0, stop: 8, seed: 5, map, wpn: Array(n).fill("degen"), extra } as any);
      // warten, bis alle da sind und diese Fontäne gerade ruht
      for (let t = 0; t < 80 || SIM.quelle(w.tick, k) !== null; t++) SIM.step(w, w.f.map(() => 0));
      w.f.forEach((f: any, i: number) => { f.x = i ? 90 + i * 30 : p.x; f.y = i ? -116 : p.y; f.vx = f.vy = 0; f.st = "free"; f.ground = true; f.plat = -1; });
      const f = w.f[0];
      let blubb = 0, hoch = 0, oben = 0;
      for (let t = 1; t <= SIM.QUELL.per + 200 && !oben; t++) {
        SIM.step(w, w.f.map(() => 0));
        for (const e of w.ev) { if (e.k === "blubb" && e.x === p.x) blubb = t; assert(e.k !== "kill", "niemand stirbt"); }
        if (!hoch && f.y < p.y - 5) hoch = t;
        if (f.ground && f.y === p.o) oben = t;
      }
      if (extra) assert(blubb > 0 && hoch - blubb >= SIM.QUELL.warn - 2 && oben > hoch, `${map} Fontäne ${k}: blubb ${blubb}, hoch ${hoch}, oben ${oben}`);
      else eq([blubb, hoch, oben], [0, 0, 0], "abgeschaltet passiert nichts");
    });
  }
});

// ------------------------------------------------------------------ Netz

const CREATE = { goal: 0, stop: 8 };
const world = (n: number, map: string, seed: number, team: number[] | null = null): World =>
  SIM.create({ ...CREATE, seed, map, wpn: Array(n).fill("wechsel"), team }) as unknown as World;

interface Peer {
  net: Netz;
  key: () => number;
  events: string[];
  on: boolean;
  rate: number;
  acc: number;
  kills: number;
}
/** Ein Mensch, der wild, aber mit Haltezeiten drückt */
function fingers(seed: number) {
  const r = mulberry(seed);
  let key = 0;
  let left = 0;
  return () => {
    if (--left <= 0) {
      left = 3 + Math.floor(r() * 22);
      key = (r() < 0.45 ? 1 : r() < 0.7 ? 2 : 0) | (r() < 0.35 ? 16 : 0) | (r() < 0.3 ? 32 : 0) | (r() < 0.15 ? 64 : 0) | (r() < 0.1 ? 8 : 0);
    }
    return key;
  };
}

/** Kleine Netz-Nachbildung: Nachrichten kommen verzögert, aber in Reihenfolge (WebSocket) */
class Lab {
  peers: Peer[] = [];
  t = 0;
  leader = 0;
  epoch = 1;
  bytes = 0;
  biggest = 0;
  count = 0;
  private wire: { at: number; from: number; to: number; msg: string }[] = [];
  private lastAt: number[][];
  constructor(
    public n: number,
    public humans: number,
    public map: string,
    public seed: number,
    public delay: (r: () => number) => number,
    public team: number[] | null = null,
  ) {
    this.lastAt = Array.from({ length: n }, () => Array(n).fill(0));
    for (let i = 0; i < humans; i++) this.peers.push(this.join(i, true));
  }
  private r = mulberry(99);
  join(i: number, ready: boolean): Peer {
    const net = new Netz(
      world(this.n, this.map, this.seed, this.team),
      {
        me: i,
        step: (w, inp) => void SIM.step(w, inp),
        bot: (slot) => SIM.bot("schwer", slot, 5 + slot) as unknown as (w: World) => number,
        send: (m, to) => this.send(i, m, to),
        claim: (epoch) => this.claim(i, epoch),
      },
      this.leader,
      Array.from({ length: this.n }, (_, k) => k < this.humans),
      ready,
    );
    net.epoch = this.epoch;
    return { net, key: fingers(this.seed + i * 13), events: [], on: true, rate: 1, acc: 0, kills: 0 };
  }
  claim(i: number, epoch: number) {
    if (epoch !== this.epoch || !this.peers[i].on) return;
    this.epoch++;
    this.leader = i;
    for (const p of this.peers) if (p.on) p.net.setLeader(i, this.epoch);
  }
  send(from: number, m: object, to?: number) {
    if (this.peers[from] && !this.peers[from].on) return;
    const msg = JSON.stringify(m);
    this.count++;
    this.bytes += msg.length;
    this.biggest = Math.max(this.biggest, JSON.stringify({ type: "relay", data: m, to: "p1" }).length);
    for (let k = 0; k < this.humans; k++) {
      if (k === from || (to !== undefined && to !== k)) continue;
      const at = Math.max(this.lastAt[from][k], this.t + this.delay(this.r));
      this.lastAt[from][k] = at;
      this.wire.push({ at, from, to: k, msg });
    }
  }
  step() {
    this.t++;
    const due = this.wire.filter((m) => m.at <= this.t);
    this.wire = this.wire.filter((m) => m.at > this.t);
    for (const m of due) if (this.peers[m.to].on) this.peers[m.to].net.receive(m.from, JSON.parse(m.msg));
    for (const p of this.peers) {
      if (!p.on) continue;
      p.acc += p.net.rate * p.rate;
      while (p.acc >= 1) {
        p.acc--;
        for (const e of p.net.tick(p.key())) {
          p.events.push(e.k);
          if (e.k === "kill") p.kills++;
        }
      }
    }
  }
  run(ticks: number) {
    for (let i = 0; i < ticks; i++) this.step();
  }
  /** Alle sicheren Welten auf denselben Schritt bringen und vergleichen */
  check(msg: string) {
    const on = this.peers.filter((p) => p.on);
    const lead = this.peers[this.leader].net;
    for (const p of on) {
      assert(p.net.epoch === this.epoch, `${msg}: falsche Epoche`);
      assert(p.net.ready, `${msg}: Welt fehlt`);
      assert(Math.abs(p.net.now - lead.now) < 14, `${msg}: Uhren laufen auseinander (${p.net.now} / ${lead.now})`);
    }
    for (let g = 0; g < 200; g++) {
      const t = Math.min(...on.map((p) => p.net.tc));
      if (on.every((p) => p.net.tc === t)) break;
      this.step();
      if (g === 199) return this.compareScores(on, msg);
    }
    const a = JSON.stringify(on[0].net.C);
    for (const p of on) assert(JSON.stringify(p.net.C) === a, `${msg}: Welten sind verschieden`);
  }
  private compareScores(on: Peer[], msg: string) {
    for (const p of on) assert(p.net.stats.desync === 0, `${msg}: auseinandergelaufen`);
  }
}

for (const map of ["bad", "bau", "all", "kol", "sch", "wald", "geist", "drache", "samurai", "gold"]) {
  test(`Netz: vier Handys, 40–90 ms Verzögerung, Karte ${map}`, () => {
    const lab = new Lab(4, 4, map, 4711, (r) => 2.5 + r() * 3);
    lab.peers[1].rate = 1.004; // Uhren gehen nie ganz gleich
    lab.peers[2].rate = 0.996;
    lab.run(3600);
    lab.check(map);
    for (const p of lab.peers) assert(p.net.stats.desync === 0, "auseinandergelaufen");
    const kills = lab.peers.map((p) => p.kills);
    assert(kills[0] > 2, `es passiert etwas (${kills})`);
    assert(Math.max(...kills) - Math.min(...kills) <= 1, `alle sehen dieselben Treffer: ${kills}`);
    assert(lab.biggest < 4000, `Nachricht zu groß: ${lab.biggest}`);
    assert(lab.count / 60 / 4 < 24, `zu viele Nachrichten: ${lab.count / 60 / 4}/s pro Handy`);
  });
}

test("Netz: Duell mit schlechtem Netz (bis 250 ms) bleibt gleich", () => {
  const lab = new Lab(2, 2, "bau", 99, (r) => 5 + (r() < 0.05 ? 12 : r() * 4));
  lab.run(3600);
  lab.check("schlecht");
  eq(lab.peers.map((p) => p.net.stats.desync), [0, 0], "Abweichungen");
});

test("Netz: zwei Menschen + zwei Bots, Bot-Tasten kommen rechtzeitig", () => {
  const lab = new Lab(4, 2, "sch", 31, (r) => 2.5 + r() * 1.5, [0, 0, 1, 1]);
  lab.run(3600);
  lab.check("Bots");
  const s = lab.peers[1].net.stats;
  assert(s.resims < 1200, `zu oft neu gerechnet: ${s.resims}`);
});

test("Netz: Mitspieler bricht ab, Bot übernimmt, danach wieder dabei", () => {
  const lab = new Lab(3, 3, "kol", 8, () => 3);
  lab.run(600);
  lab.peers[2].on = false;
  lab.run(600);
  lab.check("ohne den Dritten");
  lab.peers[2].on = true;
  lab.run(300);
  assert(lab.peers[2].net.stats.states >= 1, "Welt wurde nachgeliefert");
  lab.check("wieder da");
  // Seite neu geladen: fängt ganz ohne Welt an
  lab.peers[2] = lab.join(2, false);
  lab.run(300);
  lab.check("neu geladen");
});

test("Netz: Taktgeber fällt aus, ein anderer übernimmt nahtlos", () => {
  const lab = new Lab(4, 4, "bad", 21, (r) => 3 + r());
  lab.run(900);
  const before = lab.peers[1].net.now;
  lab.peers[0].on = false;
  lab.run(400);
  assert(lab.leader !== 0, "neuer Taktgeber");
  assert(lab.peers[1].net.now > before + 150, "es geht weiter");
  lab.check("nach dem Wechsel");
  lab.peers[0].on = true;
  lab.peers[0].net.setLeader(lab.leader, lab.epoch);
  lab.run(300);
  lab.check("alter Taktgeber ist wieder dabei");
});

test("Netz: Taktgeber lädt die Seite neu und holt sich die Welt zurück", () => {
  const lab = new Lab(2, 2, "all", 5, () => 3);
  lab.run(600);
  lab.peers[0] = lab.join(0, false);
  lab.run(200);
  lab.check("Taktgeber neu geladen");
  assert(lab.peers[0].net.now > 600, "macht dort weiter, wo die anderen sind");
});

test("Netz: läuft ein Handy auseinander, wird es bemerkt und geheilt", () => {
  const lab = new Lab(2, 2, "bad", 12, () => 3);
  lab.run(300);
  lab.peers[1].net.C.f[0].x += 40;
  lab.run(400);
  assert(lab.peers[1].net.stats.desync > 0, "bemerkt");
  assert(lab.peers[1].net.stats.states > 0, "Welt neu geholt");
  lab.check("geheilt");
});

test("Netz: Unsinn von Mitspielern stürzt nichts ab", () => {
  const lab = new Lab(2, 2, "bad", 3, () => 2);
  lab.run(120);
  const net = lab.peers[0].net;
  for (const m of [null, 1, "x", [], {}, { t: "i" }, { t: "i", e: 1, n: -4 }, { t: "i", e: 1, n: 100, i: [[9, 1, "zz"], [1, 1e9, "00"], [0, 130, "7f7f"], 4], c: "a", f: 5 }, { t: "s", e: 1, n: 1, id: 1, m: 1, p: 0, k: 1, d: "{" }, { t: "s", e: 1, n: 1, id: 1, m: 9e9, p: 0, k: 1, d: "" }])
    net.receive(1, m);
  net.receive(7, { t: "i", e: 1, n: 1, i: [] });
  lab.run(300);
  lab.check("nach dem Unsinn");
});

test("Netz: allein wird nichts gesendet und sofort reagiert", () => {
  const lab = new Lab(4, 1, "kol", 3, () => 2);
  lab.run(1200);
  eq(lab.count, 0, "Nachrichten");
  assert(lab.peers[0].net.now === 1200, "läuft");
  assert(lab.peers[0].kills > 3, "Bots kämpfen");
});

// ------------------------------------------------------------------ Los

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`✔ ${t.name}`);
  } catch (e) {
    failed++;
    console.error(`✘ ${t.name}\n   ${(e as Error).message}`);
  }
}
console.log(failed ? `\n${failed} Test(s) fehlgeschlagen` : `\nAlle ${tests.length} StöffStöff-Tests bestanden`);
if (failed) (globalThis as unknown as { process: { exit(c: number): void } }).process.exit(1);
