/**
 * Logik-Tests für „TomTelefono“ (games/tomtelefono/server.ts + rules.ts).
 *
 *   npm test
 *
 * Läuft ohne Test-Framework: esbuild bündelt diese Datei, Node führt sie aus.
 * Der Mini-Harness bildet nach, was src/room.ts mit einem Spiel macht.
 */
import game, { type Move, type State, type View } from "../games/tomtelefono/server";
import {
  GRACE_MS,
  IMAGE_BUDGET,
  MAX_IMAGE_CHARS,
  albumFor,
  drawingCount,
  imageError,
  imageLimit,
  kindAt,
  stepCount,
  workerSeat,
  type Mode,
} from "../games/tomtelefono/rules";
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

/** Gültiges Mini-WebP (Kopf stimmt, Inhalt ist egal) – `tag` macht es eindeutig */
function webp(tag: string, pad = 60): string {
  const body = Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.from([0, 0, 0, 0]),
    Buffer.from("WEBPVP8 "),
    Buffer.from(tag.padEnd(pad, "#")),
  ]);
  let b64 = body.toString("base64");
  while (b64.length % 4) b64 += "=";
  return `data:image/webp;base64,${b64}`;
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
  let state: State = structuredClone(game.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
    },
    now: () => clock,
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
    view(playerId: string): View {
      return JSON.parse(JSON.stringify(game.getView(state, playerId, ctx)));
    },
    timeout() {
      const d = game.nextDeadline!(state, ctx);
      assert(d !== null, "keine Deadline");
      clock = Math.max(clock, d);
      state = structuredClone(game.onTimeout!(state, ctx));
    },
    result: () => game.getResult(state, ctx),
    ids: () => ctx.players.map((p) => p.id),
  };
  return m;
}
type Match = ReturnType<typeof makeMatch>;

/** Alle geben im aktuellen Schritt etwas Passendes ab */
function playStep(m: Match) {
  const step = m.state.step;
  const kind = kindAt(m.state.mode, step);
  for (const id of m.ids()) {
    if (kind === "text") m.ok(id, { type: "submit", step, text: `Satz von ${id} in ${step}` });
    else m.ok(id, { type: "submit", step, img: webp(`${id}-${step}`) });
  }
}

function start(m: Match, mode: Mode = "klassik") {
  m.ok("p1", { type: "settings", mode });
  m.ok("p1", { type: "go" });
}

// ------------------------------------------------------------------ Regeln

test("Rotation: jeder Platz bearbeitet pro Schritt genau ein Album, nie zweimal hintereinander dasselbe", () => {
  for (let n = 3; n <= 12; n++) {
    for (let s = 0; s < n + 4; s++) {
      const seen = new Set<number>();
      for (let seat = 0; seat < n; seat++) {
        const a = albumFor(seat, s, n);
        eq(workerSeat(a, s, n), seat);
        seen.add(a);
        if (s > 0) assert(albumFor(seat, s - 1, n) !== a, "gleiches Album zweimal hintereinander");
      }
      eq(seen.size, n);
    }
  }
});

test("Schritte: Klassik = Spielerzahl, abwechselnd Text/Bild; Daumenkino = Thema + 6–8 Bilder", () => {
  eq(stepCount("klassik", 5), 5);
  eq([0, 1, 2, 3].map((s) => kindAt("klassik", s)), ["text", "draw", "text", "draw"]);
  eq(stepCount("daumenkino", 3), 7);
  eq(stepCount("daumenkino", 12), 9);
  eq([0, 1, 2].map((s) => kindAt("daumenkino", s)), ["text", "draw", "draw"]);
});

test("Speicherbudget: alle Bilder einer Partie passen zusammen in einen Storage-Wert", () => {
  for (const mode of ["klassik", "chaos", "daumenkino"] as Mode[]) {
    for (let n = 3; n <= 12; n++) {
      const lim = imageLimit(mode, n);
      assert(lim <= MAX_IMAGE_CHARS && lim >= 9000, `Grenze ${lim}`);
      assert(lim * drawingCount(mode, n) <= IMAGE_BUDGET, `${mode}/${n}: ${lim * drawingCount(mode, n)} zu groß`);
    }
  }
});

test("Bildprüfung: Format, magische Bytes und Größe", () => {
  eq(imageError(webp("x"), 10_000), null);
  assert(imageError(webp("x"), 50), "zu groß nicht erkannt");
  assert(imageError("data:image/webp;base64,AAAA", 10_000));
  assert(imageError(webp("x").replace("webp", "png"), 10_000), "falscher Typ nicht erkannt");
  assert(imageError("data:image/svg+xml;base64," + "A".repeat(80), 10_000));
  assert(imageError(42, 10_000));
});

// ------------------------------------------------------------------ Vorbereitung

test("Vorbereitung: nur der Host stellt ein und startet, Werte werden geprüft", () => {
  const m = makeMatch(4);
  eq(m.state.phase, "prep");
  assert(m.move("p2", { type: "settings", mode: "chaos" }));
  assert(m.move("p1", { type: "settings", mode: "turbo" }));
  assert(m.move("p1", { type: "settings", drawSec: 33 }));
  assert(m.move("p1", { type: "settings", writeSec: 0 }));
  m.ok("p1", { type: "settings", drawSec: 0, writeSec: 30 });
  eq([m.state.drawSec, m.state.writeSec], [0, 30]);
  assert(m.move("p2", { type: "go" }));
  m.ok("p1", { type: "go" });
  eq(m.state.phase, "play");
  eq(m.state.albums.length, 4);
  eq(m.state.endsAt, m.now() + 30_000);
  assert(m.move("p1", { type: "settings", mode: "chaos" }), "Einstellung nach dem Start");
});

test("Übertrag: Einstellungen bleiben, Unsinn wird ersetzt", () => {
  const m = makeMatch(3, { carry: { mode: "daumenkino", drawSec: 90, writeSec: 60 } });
  eq([m.state.mode, m.state.drawSec, m.state.writeSec], ["daumenkino", 90, 60]);
  const b = makeMatch(3, { carry: { mode: "x", drawSec: 7, writeSec: "y" } });
  eq([b.state.mode, b.state.drawSec, b.state.writeSec], ["klassik", 60, 45]);
  eq(game.carryOver!(m.state), { mode: "daumenkino", drawSec: 90, writeSec: 60 });
});

// ------------------------------------------------------------------ Ablauf

test("Ablauf: Abgaben landen im richtigen Album, weiter erst wenn alle fertig sind", () => {
  const m = makeMatch(4);
  start(m);
  m.ok("p2", { type: "submit", step: 0, text: "  Ein   Hai\nmit Hut " });
  eq(m.state.albums[1].entries[0]?.text, "Ein Hai mit Hut");
  eq(m.state.step, 0);
  assert(m.move("p2", { type: "submit", step: 0, text: "nochmal" }), "doppelt abgegeben");
  assert(m.move("p3", { type: "submit", step: 1, text: "falscher Schritt" }));
  assert(m.move("p3", { type: "submit", step: 0, img: webp("x") }), "Bild statt Text");
  m.ok("p1", { type: "submit", step: 0, text: "A" });
  m.ok("p3", { type: "submit", step: 0, text: "C" });
  m.ok("p4", { type: "submit", step: 0, text: "D" });
  eq(m.state.step, 1);
  eq(m.state.ready, []);
  // Schritt 1: Platz 0 bekommt Album 3 (von p4) usw.
  assert(m.move("p1", { type: "submit", step: 1, text: "Text statt Bild" }));
  m.ok("p1", { type: "submit", step: 1, img: webp("p1") });
  eq(m.state.albums[3].entries[1]?.by, "p1");
  m.ok("p2", { type: "submit", step: 1, img: null });
  eq(m.state.albums[0].entries[1]?.missing, true);
});

test("Fertig abwählen: geht nur, solange noch Zeit ist; die Abgabe darf ersetzt werden", () => {
  const m = makeMatch(3);
  start(m);
  m.ok("p1", { type: "submit", step: 0, text: "erst so" });
  m.ok("p1", { type: "unready", step: 0 });
  eq(m.state.ready, []);
  eq(m.view("p1").task?.mine?.text, "erst so", "Entwurf nach dem Abwählen weg");
  m.ok("p1", { type: "submit", step: 0, text: "dann so" });
  eq(m.state.albums[0].entries[0]?.text, "dann so");
  assert(m.move("p2", { type: "unready", step: 0 }), "nicht fertig, trotzdem abgewählt");
  m.advance(46_000);
  assert(m.move("p1", { type: "unready", step: 0 }), "nach Ablauf abgewählt");
  // Nach Ablauf (in der Gnadenfrist) darf noch automatisch abgegeben werden
  m.ok("p2", { type: "submit", step: 0, text: "auto" });
});

test("Zeit abgelaufen: Startsatz wird zur Zufalls-Idee, fehlende Bilder/Sätze bleiben als Lücke", () => {
  const m = makeMatch(3);
  start(m);
  m.ok("p1", { type: "submit", step: 0, text: "Satz 1" });
  const d = game.nextDeadline!(m.state, m.ctx)!;
  eq(d, m.state.endsAt + GRACE_MS);
  m.timeout();
  eq(m.state.step, 1);
  for (const a of m.state.albums.slice(1)) {
    const e = a.entries[0]!;
    assert(e.auto && e.text.length > 0 && !e.missing, "keine Zufalls-Idee eingesetzt");
  }
  m.timeout(); // niemand malt
  for (const a of m.state.albums) eq(a.entries[1]?.missing, true);
  eq(m.state.step, 2);
  m.timeout(); // niemand schreibt
  eq(m.state.phase, "show");
  eq(game.nextDeadline!(m.state, m.ctx), null);
});

test("Unbegrenzte Zeit: keine Anzeige-Frist, aber Notbremse; Host kann überspringen", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "settings", writeSec: 30, drawSec: 0 });
  m.ok("p1", { type: "go" });
  playStep(m);
  eq(m.state.step, 1);
  eq(m.state.endsAt, 0);
  const d = game.nextDeadline!(m.state, m.ctx);
  assert(d !== null && d > m.now() + 5 * 60_000, "Notbremse fehlt");
  m.ok("p2", { type: "submit", step: 1, img: webp("p2") });
  assert(m.move("p2", { type: "skip" }), "Nicht-Host darf überspringen");
  m.ok("p1", { type: "skip" });
  eq(m.state.step, 2);
});

test("Chaos: jeder bekommt eine eigene Start-Idee, die bei Zeitablauf eingesetzt wird", () => {
  const m = makeMatch(5, { seed: 7 });
  start(m, "chaos");
  const ideas = m.ids().map((id) => m.state.suggest[id]);
  eq(new Set(ideas).size, 5);
  eq(m.view("p3").task?.suggest, m.state.suggest.p3);
  eq(m.state.endsAt, m.now() + 25_000);
  m.timeout();
  eq(m.state.albums[2].entries[0]?.text, m.state.suggest.p3);
  eq(m.state.endsAt, m.now() + 35_000, "Chaos-Zeichenzeit");
});

test("Daumenkino: fehlendes Bild wiederholt das vorige, Thema bleibt sichtbar", () => {
  const m = makeMatch(3);
  start(m, "daumenkino");
  eq(m.state.steps, 7);
  playStep(m);
  playStep(m); // erstes Bild
  m.timeout(); // zweites Bild fehlt überall
  const a0 = m.state.albums[0];
  eq(a0.entries[2]?.img, a0.entries[1]?.img);
  eq(a0.entries[2]?.auto, true);
  const v = m.view("p1");
  assert(v.task?.title, "Thema fehlt");
  eq(v.task?.kind, "draw");
});

// ------------------------------------------------------------------ Geheimnisse

test("Sicht: im Spiel nur der vorige Eintrag des eigenen Albums, keine Bilder als Daten", () => {
  const m = makeMatch(4);
  start(m);
  playStep(m);
  playStep(m);
  // Schritt 2: Text zu einem Bild – nur dieses Bild, KEIN Startsatz
  for (const id of m.ids()) {
    const v = m.view(id);
    const json = JSON.stringify(v);
    assert(!json.includes("data:image"), "Bilddaten in der Sicht");
    eq(v.albums, []);
    eq(v.task?.kind, "text");
    assert(v.task?.prev?.img, "Bild fehlt");
    const seat = m.ids().indexOf(id);
    const a = albumFor(seat, 2, 4);
    eq(v.task?.prev?.by, m.state.albums[a].entries[1]!.by);
    for (const other of m.ids()) assert(!json.includes(`Satz von ${other} in 0`), `${id} sieht einen Startsatz`);
  }
  // Schritt 3: malen – sieht nur den Satz aus Schritt 2
  playStep(m);
  const v = m.view("p1");
  assert(v.task?.prev?.text.includes("in 2"));
  assert(!JSON.stringify(v).includes("in 0"), "alter Satz sichtbar");
});

test("Asset: nur mit passendem Hash, falsche Schlüssel liefern nichts", () => {
  const m = makeMatch(3);
  start(m);
  playStep(m);
  playStep(m);
  const key = m.view("p1").task!.prev!.img!;
  const url = game.getAsset!(m.state, key);
  assert(url && url.startsWith("data:image/webp"), "Asset fehlt");
  eq(game.getAsset!(m.state, key.replace(/-[0-9a-f]{8}$/, "-00000000")), null);
  eq(game.getAsset!(m.state, "a99-1-00000000"), null);
  eq(game.getAsset!(m.state, "../../etc"), null);
});

// ------------------------------------------------------------------ Show + Galerie

test("Show: deckt Schritt für Schritt auf, nur Host/Besitzer blättert, dann Galerie", () => {
  const m = makeMatch(3);
  start(m);
  while (m.state.phase === "play") playStep(m);
  eq(m.state.phase, "show");
  let v = m.view("p3");
  eq(v.albums.length, 1);
  eq(v.albums[0].entries.length, 1);
  eq(v.show?.nextBy, m.state.albums[0].entries[1]!.by);
  assert(v.show?.nextImg, "Vorlade-Schlüssel fehlt");
  assert(m.move("p3", { type: "next" }), "Fremder blättert");
  m.ok("p1", { type: "next" }); // p1 = Host und Besitzer von Album 0
  m.ok("p1", { type: "next" });
  m.ok("p1", { type: "next" }); // → Album 1
  v = m.view("p3");
  eq([v.show?.album, v.show?.shown], [1, 1]);
  eq(v.albums[0].entries.length, 3);
  eq(v.albums[1].entries.length, 1);
  m.ok("p2", { type: "next" }); // Besitzer von Album 1 darf
  assert(m.move("p2", { type: "back" }), "nur Host darf zurück");
  m.ok("p1", { type: "back" });
  eq(m.state.show.shown, 1);
  m.ok("p1", { type: "back" });
  eq([m.state.show.album, m.state.show.shown], [0, 3]);
  eq(m.result(), null);
  m.ok("p1", { type: "finish" });
  eq(m.state.phase, "done");
  const r = m.result();
  assert(r && r.winners.length === 0 && r.title, "Ergebnis fehlt");
  v = m.view("p2");
  eq(v.albums.length, 3);
  for (const a of v.albums) eq(a.entries.length, 3);
});

test("Show Daumenkino: nach dem Thema kommt der ganze Film auf einmal", () => {
  const m = makeMatch(3);
  start(m, "daumenkino");
  while (m.state.phase === "play") playStep(m);
  m.ok("p1", { type: "next" });
  eq(m.state.show.shown, m.state.steps);
  m.ok("p1", { type: "back" });
  eq(m.state.show.shown, 1);
});

test("Komplette Partie mit 12 Spielern und Zeitabläufen läuft durch", () => {
  for (const mode of ["klassik", "chaos", "daumenkino"] as Mode[]) {
    const m = makeMatch(12, { seed: 3 });
    start(m, mode);
    let guard = 0;
    while (m.state.phase === "play" && guard++ < 50) {
      // Abwechselnd: mal geben alle ab, mal läuft die Zeit ab
      if (m.state.step % 3 === 2) m.timeout();
      else playStep(m);
    }
    eq(m.state.phase, "show");
    while (m.state.phase === "show") m.ok("p1", { type: "next" });
    eq(m.state.phase, "done");
    const size = JSON.stringify(m.state).length;
    assert(size < 2_000_000, `Zustand zu groß: ${size}`);
  }
});

// ------------------------------------------------------------------ Ausführen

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
console.log(failed ? `\ntomtelefono: ${failed} von ${tests.length} Tests fehlgeschlagen` : `\ntomtelefono: alle ${tests.length} Tests grün`);
if (failed) process.exit(1);
