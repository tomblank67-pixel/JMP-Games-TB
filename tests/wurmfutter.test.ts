/**
 * Tests für „StöffStöff“: Server-Regeln (server.ts, rules.ts), Kampf-Regeln (logic.ts) und
 * der Netz-Teil (client-netz.ts) mit künstlicher Verzögerung, Ausfällen und Taktgeber-Wechsel.
 *
 *   npm test
 */
import game, { START_DELAY_MS, type Move, type State } from "../games/wurmfutter/server";
import { arrange, defaultConfig, leaders, lineup } from "../games/wurmfutter/rules";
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
  bad(s, "p1", { type: "config", config: { karte: "loewe" } }, c, "unbekannte Karte");
  bad(s, "p1", { type: "config", config: { wer: "toString" } }, c, "geerbter Name");
  bad(s, "p2", { type: "seat", seat: 0 }, c, "besetzter Platz");
  bad(s, "p2", { type: "seat", seat: 1.5 }, c, "krummer Platz");
  bad(s, "p2", { type: "look", look: { waffe: "kanone", haar: "iro" } }, c, "unbekannte Waffe");
  for (const m of [null, 5, "go", {}, { type: "x" }]) bad(s, "p1", m, c, "Unsinn");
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
  const cfg = { ...defaultConfig(3), bots: "leer" as const };
  eq(lineup(cfg, ["p1", null, "p2", "p3"], {}).map((f) => f.platz), [0, 2, 3], "zu dritt ohne Bot");
  eq(lineup({ ...cfg, wer: "team" }, ["p1", null, "p2", "p3"], {}).length, 4, "2 gegen 2 füllt immer auf");
  eq(lineup(cfg, ["p1", null, null, null], {}).length, 4, "allein immer mit Bots");
  eq(lineup({ ...cfg, wer: "duell" }, ["p1", "p2", null, null], {}).length, 2, "Duell");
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
  let { s, c } = started(3, { punkte: 0 });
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

test("Rennen und Übertrag in die nächste Runde", () => {
  let { s, c } = started(2, { modus: "rennen" });
  s = move(s, "p1", { type: "ziel", epoch: 1, win: 1 }, c);
  eq(game.getResult(s, c)!.winners, ["p2"], "Ziel erreicht");
  const carry = clone(game.carryOver!(s));
  eq(game.setup(ctx(2, carry)).config.modus, "rennen", "Modus bleibt");
  eq(game.setup(ctx(3, carry)).config, { ...s.config, modus: "arena", wer: "alle" }, "zu dritt kein Rennen mehr");
  eq(game.setup(ctx(2, { config: 5, seats: [], looks: {} })).config, defaultConfig(2), "kaputter Übertrag");
  assert(START_DELAY_MS > 1000, "Zeit für den Countdown");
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

for (const map of ["bad", "bau", "all", "kol", "sch"]) {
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
