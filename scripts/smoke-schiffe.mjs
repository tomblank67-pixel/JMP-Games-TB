#!/usr/bin/env node
/**
 * E2E-Test „Schiffe versenken“ gegen einen laufenden Server: zwei Spieler + ein Zuschauer.
 * Prüft Platzierung, Bereit, Zugwechsel, Treffer/Versenkt, Reconnect mitten im Spiel,
 * Spielende – und dass über das Netz NIE gegnerische Schiffspositionen ankommen.
 *
 *   npm run dev                 (Terminal 1)
 *   npm run smoke:schiffe       (Terminal 2; Standard-URL http://localhost:8787)
 */
const BASE = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const WS_BASE = BASE.replace(/^http/, "ws");

let failed = false;
const ok = (cond, msg) => {
  console.log(`${cond ? "✔" : "✘"} ${msg}`);
  if (!cond) failed = true;
};

/** Alle Nachrichten, die je bei einem Client ankamen (für den Leak-Check) */
const wire = new Map();

function client(code, name, token = crypto.randomUUID().replaceAll("-", "")) {
  const ws = new WebSocket(`${WS_BASE}/ws/${code}?token=${token}&name=${encodeURIComponent(name)}`);
  const c = { ws, token, snap: null, errors: [], waiters: [] };
  if (!wire.has(name)) wire.set(name, []);
  ws.onmessage = (ev) => {
    wire.get(name).push(ev.data);
    const msg = JSON.parse(ev.data);
    if (msg.type === "snapshot") c.snap = msg.room;
    if (msg.type === "error") c.errors.push(msg.message);
    c.waiters.forEach((w) => w());
  };
  c.until = (pred, ms = 3000) =>
    new Promise((resolve, reject) => {
      if (c.snap && pred(c.snap)) return resolve(c.snap);
      const t = setTimeout(() => reject(new Error(`Timeout bei ${name}`)), ms);
      const w = () => {
        if (c.snap && pred(c.snap)) {
          clearTimeout(t);
          c.waiters = c.waiters.filter((x) => x !== w);
          resolve(c.snap);
        }
      };
      c.waiters.push(w);
    });
  c.send = (m) => ws.send(JSON.stringify(m));
  c.move = (move) => c.send({ type: "move", move });
  c.open = new Promise((r) => (ws.onopen = r));
  return c;
}

const FLEET = [
  ["traeger", 5],
  ["schlachtschiff", 4],
  ["kreuzer", 3],
  ["uboot", 3],
  ["zerstoerer", 2],
];
/** p1 und p2 bekommen unterschiedliche, feste Aufstellungen */
const layoutA = FLEET.map(([id], i) => ({ id, x: 0, y: i * 2, o: "h" }));
const layoutB = FLEET.map(([id], i) => ({ id, x: i * 2, y: 0, o: "v" }));
const cells = (layout) =>
  layout.flatMap((s) => {
    const size = FLEET.find(([id]) => id === s.id)[1];
    return Array.from({ length: size }, (_, k) => (s.y + (s.o === "v" ? k : 0)) * 10 + s.x + (s.o === "h" ? k : 0));
  });

try {
  const games = await (await fetch(`${BASE}/api/games`)).json();
  ok(games.some((g) => g.id === "schiffe"), "GET /api/games listet „Schiffe versenken“");

  const res = await fetch(`${BASE}/api/rooms`, { method: "POST", body: JSON.stringify({ gameId: "schiffe" }) });
  const { code } = await res.json();
  ok(res.status === 201, `Raum erstellt: ${code}`);

  const a = client(code, "Anna");
  await a.until((s) => s.players.length === 1);
  const b = client(code, "Ben");
  await b.until((s) => s.players.length === 2);
  const z = client(code, "Zoe");
  await z.until((s) => s.players.length === 3);
  a.send({ type: "start" });
  await a.until((s) => s.phase === "playing");
  const v = (c) => c.snap.view;
  ok(v(a).phase === "placement" && v(z).role === "spectator", "Platzierungsphase, Zoe ist Zuschauerin");

  for (const s of layoutA) a.move({ type: "place", shipId: s.id, x: s.x, y: s.y, o: s.o });
  for (const s of layoutB) b.move({ type: "place", shipId: s.id, x: s.x, y: s.y, o: s.o });
  await a.until((s) => s.view.boards.p1.ships.length === 5);
  await b.until((s) => s.view.boards.p2.ships.length === 5);
  ok(v(a).boards.p2.ships.length === 0, "Anna sieht Bens Aufstellung NICHT");

  b.move({ type: "place", shipId: "zerstoerer", x: 1, y: 0, o: "h" }); // berührt/überlappt
  await new Promise((r) => setTimeout(r, 200));
  ok(b.errors.length > 0, `Ungültige Platzierung abgelehnt („${b.errors.at(-1)}“)`);

  a.move({ type: "ready", ready: true });
  b.move({ type: "ready", ready: true });
  await a.until((s) => s.view.phase === "battle");
  ok(true, `Schlacht beginnt, ${v(a).turn} fängt an`);

  // Reconnect mitten im Spiel: Anna lädt neu (gleiches Token)
  a.ws.close();
  const a2 = client(code, "Anna", a.token);
  await a2.until((s) => s.view?.phase === "battle");
  ok(a2.snap.you === "p1" && a2.snap.view.boards.p1.ships.length === 5, "Reconnect: gleicher Platz, eigene Flotte wieder da");

  // Spielen: Anna trifft alles, Ben schießt ins Wasser (Felder 99, 98, … sind bei layoutA frei)
  const players = { p1: a2, p2: b };
  const targetsForA = cells(layoutB);
  const waterForB = Array.from({ length: 100 }, (_, i) => 99 - i).filter((c) => !cells(layoutA).includes(c));
  let ti = 0;
  let wi = 0;
  let sawSunk = false;
  let turnErrorChecked = false;
  while (a2.snap.view.phase === "battle") {
    const turn = a2.snap.view.turn;
    const seq = a2.snap.view.lastShot?.seq ?? 0;
    if (!turnErrorChecked) {
      const other = turn === "p1" ? b : a2;
      const before = other.errors.length;
      other.move({ type: "fire", cell: 50 });
      await new Promise((r) => setTimeout(r, 150));
      ok(other.errors.length > before, "Wer nicht dran ist, darf nicht schießen");
      turnErrorChecked = true;
    }
    if (turn === "p1") players.p1.move({ type: "fire", cell: targetsForA[ti++] });
    else players.p2.move({ type: "fire", cell: waterForB[wi++] });
    await a2.until((s) => (s.view.lastShot?.seq ?? 0) > seq);
    if (a2.snap.view.lastShot.result === "sunk") sawSunk = true;
    if (ti === 2 && turn === "p1") {
      ok(a2.snap.view.boards.p2.ships.length === 0, "Getroffenes, nicht versenktes Schiff bleibt verborgen");
    }
  }
  ok(sawSunk, "„Versenkt“ wurde gemeldet");
  await a2.until((s) => s.phase === "finished");
  ok(a2.snap.result?.winners?.[0] === "p1", `Ergebnis: ${a2.snap.result?.message}`);
  ok(a2.snap.view.stats.p1.hits === 17 && a2.snap.view.stats.p2.shipsLeft === 0, "Statistik stimmt");

  // Leak-Check über ALLE Nachrichten, die vor Spielende ankamen
  const leak = (msgs, layout) =>
    msgs.some((raw) => {
      const m = JSON.parse(raw);
      if (m.type !== "snapshot" || m.room.phase === "finished") return false;
      return layout.some((s) => {
        const sunk = m.room.view?.boards ? Object.values(m.room.view.boards).some((bv) => bv.sunk.includes(s.id) && bv.ships.some((x) => x.id === s.id && x.x === s.x && x.y === s.y && x.o === s.o)) : false;
        return !sunk && raw.includes(JSON.stringify(s));
      });
    });
  ok(!leak(wire.get("Anna"), layoutB), "Anna hat über das Netz nie ein unversenktes Schiff von Ben bekommen");
  ok(!leak(wire.get("Ben"), layoutA), "Ben hat über das Netz nie ein Schiff von Anna bekommen");
  ok(!leak(wire.get("Zoe"), layoutA) && !leak(wire.get("Zoe"), layoutB), "Zuschauerin hat nie ungetroffene Schiffe bekommen");

  for (const c of [a2, b, z]) c.ws.close();
} catch (e) {
  console.error(e);
  failed = true;
}
console.log(failed ? "\nFEHLGESCHLAGEN" : "\nAlles grün ✔");
process.exit(failed ? 1 : 0);
