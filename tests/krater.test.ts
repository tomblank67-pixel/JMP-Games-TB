/**
 * Logik-Tests für „Kraterkrawall“ (games/krater/*).
 *
 *   npm test
 *
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht
 * (validateMove → applyMove → getResult / nextDeadline → onTimeout, Zustand per structured clone).
 */
import krater, { type Move, type State } from "../games/krater/server";
import {
  FUEL_PER_TURN,
  MAPS,
  MAX_GROUND,
  WEAPONS,
  driveAlong,
  generateMap,
  groundAt,
  pathLen,
  simulateShot,
  type MapId,
} from "../games/krater/logic";
import type { GameContext } from "../games/types";

const tests: { name: string; fn: () => void }[] = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });

function assert(cond: unknown, msg = "Bedingung nicht erfüllt"): asserts cond {
  if (!cond) throw new Error(msg);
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
  const err = krater.validateMove(state, pid, m, ctx);
  if (err) throw new Error(`Zug abgelehnt (${JSON.stringify(m)}): ${err}`);
  return structuredClone(krater.applyMove(state, pid, m as Move, ctx));
}

function rejected(state: State, pid: string, m: unknown, ctx: GameContext): string {
  const err = krater.validateMove(state, pid, m, ctx);
  assert(err, `Zug hätte abgelehnt werden müssen: ${JSON.stringify(m)}`);
  return err;
}

/** Zeit vorspulen bis zur nächsten Deadline und onTimeout laufen lassen (wie der Raum-Alarm). */
function tick(state: State, ctx: GameContext & { clock: number }): State {
  const d = krater.nextDeadline!(state, ctx);
  assert(d !== null, "keine Deadline");
  ctx.clock = Math.max(ctx.clock + 1, d);
  return structuredClone(krater.onTimeout!(state, ctx));
}

function checkInvariants(s: State) {
  for (const t of s.tanks) {
    assert(t.hp >= 0 && t.hp <= 100, `HP außerhalb: ${t.hp}`);
    assert(t.alive === t.hp > 0 || (!t.alive && t.hp === 0), "alive/hp passen nicht");
    assert(Math.abs(t.y - groundAt(s.terrain, t.x)) < 0.2, `${t.name} schwebt (${t.y} vs ${groundAt(s.terrain, t.x)})`);
    for (const n of Object.values(t.ammo)) assert(n >= -1, "negative Munition");
    for (const n of Object.values(t.items)) assert(n >= 0, "negative Items");
  }
  for (const h of s.terrain) assert(h >= 0 && h <= MAX_GROUND && Number.isFinite(h), `Gelände kaputt: ${h}`);
  assert(s.crates.length <= 3, "zu viele Kisten");
}

/** Partie nur mit Bots (+ evtl. Zielscheiben) bis zum Ende laufen lassen */
function simulate(opts: { seed: number; map: MapId | "zufall"; teams?: boolean; bots: string[]; humans?: number }) {
  const humans = opts.humans ?? 1;
  const ctx = makeCtx(humans, opts.seed);
  let s = structuredClone(krater.setup(ctx));
  s = move(s, "p1", { type: "config", map: opts.map, teams: !!opts.teams, turnSec: 30 }, ctx);
  while (s.prep.bots.length) s = move(s, "p1", { type: "removeBot", index: 0 }, ctx);
  for (const lvl of opts.bots) {
    s = move(s, "p1", { type: "addBot" }, ctx);
    s = move(s, "p1", { type: "botLevel", index: s.prep.bots.length - 1, level: lvl as never }, ctx);
  }
  if (opts.teams) {
    // Menschen ins Team 0, Bots abwechselnd
    s.prep.bots.forEach((b, i) => (b.team = (i % 2 === 0 ? 1 : 0) as 0 | 1));
  }
  s = move(s, "p1", { type: "start" }, ctx);
  assert(s.phase === "play", "Partie nicht gestartet");
  checkInvariants(s);
  let steps = 0;
  let pickups = 0;
  while (!krater.getResult(s, ctx) && steps < 1500) {
    steps++;
    const cur = s.tanks[s.turn];
    if (!cur.bot) {
      // Mensch: einfach Knallerbse grob Richtung Mitte, damit es weitergeht
      ctx.clock = Math.max(ctx.clock, s.busyUntil);
      s = move(s, cur.id, { type: "fire", weapon: "erbse", angle: cur.x < 500 ? 60 : 120, power: 55 }, ctx);
    } else s = tick(s, ctx);
    pickups = s.tanks.reduce((n, t) => n + t.stats.crates, 0);
    checkInvariants(s);
  }
  const result = krater.getResult(s, ctx);
  return { s, steps, result, pickups };
}

// ------------------------------------------------------------------ Tests

test("Alle Karten erzeugen gültiges Gelände", () => {
  for (const m of MAPS) {
    for (let seed = 1; seed < 6; seed++) {
      const g = generateMap(m.id, seeded(seed));
      assert(g.terrain.length === 500, "falsche Länge");
      for (const h of g.terrain) assert(h >= 20 && h <= MAX_GROUND - 70, `${m.id}: Höhe ${h}`);
      assert(g.sides[0][0] < g.sides[0][1] && g.sides[1][0] < g.sides[1][1], `${m.id}: Seiten`);
    }
  }
});

test("Fahren klebt am Boden und kostet Weglänge – auch an Wänden", () => {
  const terrain = new Array(500).fill(100);
  for (let i = 250; i < 500; i++) terrain[i] = 160; // senkrechte Wand (60 hoch) bei x=500
  const r = driveAlong(terrain, 480, 1, FUEL_PER_TURN);
  assert(r.x > 500, `Wand nicht hochgefahren (x=${r.x})`);
  assert(Math.abs(pathLen(terrain, 480, r.x) - r.used) < 1.5, "Verbrauch passt nicht zur Weglänge");
  assert(r.x < 480 + FUEL_PER_TURN - 50, "Wand hätte Treibstoff kosten müssen");
  assert(groundAt(terrain, r.x) === 160, "nicht oben angekommen");
  const flat = driveAlong(terrain, 100, 1, 50);
  assert(Math.abs(flat.x - 150) < 0.6, `flach: ${flat.x}`);
});

test("Jede Waffe lässt sich simulieren", () => {
  for (const w of WEAPONS) {
    const g = generateMap("huegel", seeded(3));
    const tanks = [
      { id: "a", x: 200, y: groundAt(g.terrain, 200), alive: true },
      { id: "b", x: 700, y: groundAt(g.terrain, 700), alive: true },
    ];
    const r = simulateShot(g.terrain, tanks, { shooter: "a", weapon: w.id, angle: 50, power: 65, wind: 3 });
    assert(r.duration > 0 && r.duration < 20, `${w.id}: Dauer ${r.duration}`);
    if (w.id !== "laser") assert(r.tracks.length > 0, `${w.id}: keine Bahn`);
    for (const h of g.terrain) assert(Number.isFinite(h) && h >= 0, `${w.id}: Gelände kaputt`);
  }
});

test("Vorbereitung: Rechte, Farben, Teams, Start", () => {
  const ctx = makeCtx(3, 7);
  let s = structuredClone(krater.setup(ctx));
  assert(s.phase === "prep", "nicht in Vorbereitung");
  rejected(s, "p2", { type: "start" }, ctx);
  rejected(s, "p2", { type: "addBot" }, ctx);
  rejected(s, "p1", { type: "fire", weapon: "erbse", angle: 45, power: 50 }, ctx);
  const colors = new Set(Object.values(s.prep.style).map((st) => st.color));
  assert(colors.size === 3, "Farben nicht eindeutig");
  const taken = s.prep.style.p2.color;
  rejected(s, "p1", { type: "style", color: taken }, ctx);
  s = move(s, "p2", { type: "style", hat: "krone", flag: "pirat" }, ctx);
  s = move(s, "p1", { type: "config", teams: true }, ctx);
  s = move(s, "p2", { type: "team", team: 0 }, ctx);
  s = move(s, "p3", { type: "team", team: 0 }, ctx);
  s = move(s, "p1", { type: "team", team: 0 }, ctx);
  assert(rejected(s, "p1", { type: "start" }, ctx).includes("Teams"), "Team-Prüfung fehlt");
  s = move(s, "p1", { type: "addBot" }, ctx);
  s = move(s, "p1", { type: "botTeam", index: 0 }, ctx);
  if (s.prep.bots[0].team !== 1) s = move(s, "p1", { type: "botTeam", index: 0 }, ctx);
  s = move(s, "p1", { type: "start" }, ctx);
  assert(s.phase === "play", "nicht gestartet");
  assert(s.tanks.length === 4, "4 Panzer erwartet");
  // Teams abwechselnd: das Bot-Team kommt an Platz 0 oder 1 dran
  assert(s.tanks.findIndex((t) => t.team === 1) <= 1, "Teams nicht abwechselnd");
  // Startset: wenig Waffen
  const t = s.tanks[0];
  assert(t.ammo.erbse === -1 && t.ammo.atombombe === 0 && t.ammo.brummer === 0, "Startset falsch");
  assert(s.tanks.find((x) => x.id === "p2")!.style.hat === "krone", "Aussehen nicht übernommen");
  // Kisten-Inhalt ist geheim
  const view = krater.getView(s, "p1", ctx);
  assert(view.crates.every((c) => !("loot" in c)), "Kisten-Inhalt in der View!");
});

test("Fahren: Weg prüfen, Treibstoff, Kisten einsammeln", () => {
  const ctx = makeCtx(2, 11);
  let s = structuredClone(krater.setup(ctx));
  s = move(s, "p1", { type: "start" }, ctx);
  const cur = s.tanks[s.turn];
  const other = s.tanks.find((t) => t.id !== cur.id)!;
  rejected(s, other.id, { type: "drive", x: other.x + 5 }, ctx);
  rejected(s, cur.id, { type: "drive", x: cur.x + 600 }, ctx);
  // Kiste direkt neben den Panzer legen
  const dir = cur.x < 500 ? 1 : -1;
  s.crates = [{ id: 99, x: cur.x + dir * 20, y: groundAt(s.terrain, cur.x + dir * 20), loot: 0 }];
  const target = driveAlong(s.terrain, cur.x, dir as 1 | -1, 30).x;
  s = move(s, cur.id, { type: "drive", x: target }, ctx);
  const me = s.tanks.find((t) => t.id === cur.id)!;
  assert(me.fuel < FUEL_PER_TURN, "kein Verbrauch");
  assert(s.crates.length === 0 && me.stats.crates === 1, "Kiste nicht eingesammelt");
  assert(me.ammo.rakete === 2, "Inhalt nicht gutgeschrieben");
});

test("Doppelschuss: zweimal schießen, dann Wechsel", () => {
  const ctx = makeCtx(2, 5, { practice: true });
  let s = structuredClone(krater.setup(ctx));
  s = move(s, "p1", { type: "config", practice: false }, ctx);
  s = move(s, "p1", { type: "start" }, ctx);
  const cur = s.tanks[s.turn];
  s.tanks[s.turn].items.doppelschuss = 1;
  s = move(s, cur.id, { type: "item", item: "doppelschuss" }, ctx);
  ctx.clock = s.busyUntil;
  s = move(s, cur.id, { type: "fire", weapon: "erbse", angle: 90, power: 5 }, ctx);
  if (!krater.getResult(s, ctx)) {
    assert(s.tanks[s.turn].id === cur.id, "nach dem ersten Schuss gewechselt");
    ctx.clock = s.busyUntil;
    s = move(s, cur.id, { type: "fire", weapon: "erbse", angle: 90, power: 5 }, ctx);
    assert(krater.getResult(s, ctx) || s.tanks[s.turn].id !== cur.id, "nach dem zweiten Schuss nicht gewechselt");
  }
});

test("Übungsmodus: Zielscheibe, alles unbegrenzt", () => {
  const ctx = makeCtx(1, 9);
  let s = structuredClone(krater.setup(ctx));
  assert(s.prep.bots.length === 1, "allein → Bot automatisch dabei");
  s = move(s, "p1", { type: "removeBot", index: 0 }, ctx);
  rejected(s, "p1", { type: "start" }, ctx);
  s = move(s, "p1", { type: "config", practice: true }, ctx);
  assert(s.prep.bots[0]?.level === "ziel", "Zielscheibe fehlt");
  s = move(s, "p1", { type: "start" }, ctx);
  const me = s.tanks.find((t) => t.id === "p1")!;
  assert(me.ammo.atombombe === -1, "Übung: nicht unbegrenzt");
  // Zielscheibe gibt den Zug einfach weiter
  if (s.tanks[s.turn].bot) s = tick(s, ctx);
  assert(s.tanks[s.turn].id === "p1", "Zielscheibe hat nicht weitergegeben");
});

test("Bot-Partien auf allen Karten enden (Jeder gegen jeden)", () => {
  let pickups = 0;
  for (const [i, m] of MAPS.entries()) {
    const r = simulate({ seed: 200 + i, map: m.id, bots: ["schwer", "mittel", "leicht"], humans: 1 });
    assert(r.result, `${m.id}: kein Ende nach ${r.steps} Schritten`);
    pickups += r.pickups;
  }
  assert(pickups > 0, "nie eine Kiste eingesammelt");
});

test("Team-Partien enden mit Team-Sieg", () => {
  for (let seed = 300; seed < 306; seed++) {
    const r = simulate({ seed, map: "zufall", teams: true, bots: ["mittel", "schwer", "mittel"], humans: 1 });
    assert(r.result, `kein Ende (seed ${seed})`);
    assert(/Team|Unentschieden/.test(r.result.message ?? ""), `Meldung: ${r.result.message}`);
  }
});

test("Schwere Bots treffen öfter als leichte", () => {
  const acc = (lvl: string) => {
    let shots = 0;
    let hits = 0;
    for (let seed = 400; seed < 410; seed++) {
      const r = simulate({ seed, map: "flach", bots: [lvl, "ziel"], humans: 1 });
      const bot = r.s.tanks.find((t) => t.bot === lvl)!;
      shots += bot.stats.shots;
      hits += bot.stats.hits;
    }
    return hits / Math.max(1, shots);
  };
  const hard = acc("schwer");
  const easy = acc("leicht");
  assert(hard > easy, `schwer ${hard.toFixed(2)} ≤ leicht ${easy.toFixed(2)}`);
  assert(hard > 0.4, `schwer trifft zu selten (${hard.toFixed(2)})`);
});

test("Nochmal spielen: Einstellungen bleiben (carryOver)", () => {
  const ctx = makeCtx(2, 13);
  let s = structuredClone(krater.setup(ctx));
  s = move(s, "p1", { type: "config", map: "burgen", teams: true, turnSec: 60 }, ctx);
  s = move(s, "p2", { type: "style", hat: "zylinder" }, ctx);
  s = move(s, "p1", { type: "addBot" }, ctx);
  const carry = structuredClone(krater.carryOver!(s));
  const s2 = krater.setup(makeCtx(2, 14, carry));
  assert(s2.prep.map === "burgen" && s2.prep.teams && s2.prep.turnSec === 60, "Einstellungen verloren");
  assert(s2.prep.style.p2.hat === "zylinder", "Aussehen verloren");
  assert(s2.prep.bots.length === 1, "Bot verloren");
});

// ------------------------------------------------------------------ Runner

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`✓ ${t.name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${t.name}\n  ${(e as Error).stack?.split("\n").slice(0, 3).join("\n  ")}`);
  }
}
console.log(failed ? `\n${failed} Test(s) fehlgeschlagen` : `\nAlle ${tests.length} krater-Tests grün`);
if (failed) process.exit(1);
