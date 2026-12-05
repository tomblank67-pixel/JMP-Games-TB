#!/usr/bin/env node
/**
 * Smoke-Test: zwei simulierte Spieler spielen „Wer klickt zuerst“.
 * Prüft: Raum erstellen, beitreten, Wartebereich, Start, Züge, Sicht pro Spieler,
 * Reconnect und Spielende.
 *
 *   npm run dev          (in einem Terminal)
 *   npm run smoke        (im zweiten; Standard-URL http://localhost:8787)
 *   npm run smoke -- https://jmp-games.<account>.workers.dev
 */
const BASE = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const WS_BASE = BASE.replace(/^http/, "ws");

let failed = false;
const ok = (cond, msg) => {
  console.log(`${cond ? "✔" : "✘"} ${msg}`);
  if (!cond) failed = true;
};

function client(code, name, token = crypto.randomUUID().replaceAll("-", "")) {
  const ws = new WebSocket(`${WS_BASE}/ws/${code}?token=${token}&name=${encodeURIComponent(name)}`);
  const c = { ws, token, snap: null, errors: [], waiters: [], closed: null };
  ws.onmessage = (ev) => {
    if (ev.data === "pong") return c.waiters.forEach((w) => w("pong"));
    const msg = JSON.parse(ev.data);
    if (msg.type === "snapshot") c.snap = msg.room;
    if (msg.type === "error") c.errors.push(msg.message);
    c.waiters.forEach((w) => w(msg));
  };
  ws.onclose = (ev) => (c.closed = ev.code);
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
  c.send = (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m));
  c.open = new Promise((r) => (ws.onopen = r));
  return c;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const games = await (await fetch(`${BASE}/api/games`)).json();
  ok(games.some((g) => g.id === "_vorlage"), "GET /api/games listet die Vorlage");

  const res = await fetch(`${BASE}/api/rooms`, { method: "POST", body: JSON.stringify({ gameId: "_vorlage" }) });
  const room = await res.json();
  ok(res.status === 201 && /^[A-Z0-9]{4}$/.test(room.code), `Raum erstellt: ${room.path}`);

  const info = await (await fetch(`${BASE}/api/rooms/${room.code}`)).json();
  ok(info.gameId === "_vorlage", "GET /api/rooms/<code> findet den Raum");
  ok((await fetch(`${BASE}/api/rooms/ZZZZ`)).status === 404, "Unbekannter Raum → 404");

  const spa = await fetch(`${BASE}${room.path}`);
  ok(spa.status === 200 && (await spa.text()).includes("/build/main.js"), "Raum-URL liefert die App (SPA-Fallback)");

  const anna = client(room.code, "Anna");
  await anna.until((s) => s.players.length === 1);
  ok(anna.snap.hostId === anna.snap.you, "Anna ist Host");
  anna.send({ type: "start" });
  await sleep(200);
  ok(anna.errors.some((e) => e.includes("Mindestens")), "Start mit 1 Spieler wird abgelehnt");

  const ben = client(room.code, "Ben");
  await anna.until((s) => s.players.length === 2);
  ok(true, "Ben tritt bei, Anna sieht 2 Spieler");

  anna.send("ping");
  ok((await new Promise((r) => anna.waiters.push(r))) === "pong", "Heartbeat ping → pong");

  ben.send({ type: "start" });
  await sleep(200);
  ok(ben.errors.some((e) => e.includes("Host")), "Nur der Host darf starten");

  anna.send({ type: "start" });
  await anna.until((s) => s.phase === "playing");
  await ben.until((s) => s.phase === "playing");
  ok(true, "Spiel gestartet (beide in Phase playing)");

  for (let i = 0; i < 6; i++) anna.send({ type: "move", move: { type: "click" } });
  await anna.until((s) => s.view.myClicks === 6);
  const bv = (await ben.until((s) => s.version >= anna.snap.version)).view;
  ok(bv.myClicks === 0 && bv.opponents[0].quarters === 1 && !("clicks" in bv), "Ben sieht Annas Stand nur grob (Sicht pro Spieler)");

  ben.send({ type: "move", move: { type: "hack" } });
  await sleep(200);
  ok(ben.errors.includes("Unbekannter Zug"), "Ungültiger Zug wird abgelehnt");

  // Reconnect: Ben verliert die Verbindung und kommt mit gleichem Token zurück
  ben.ws.close();
  await anna.until((s) => s.players.find((p) => p.name === "Ben")?.connected === false);
  ok(true, "Anna sieht Ben als offline");
  const ben2 = client(room.code, "Ben", ben.token);
  await ben2.until((s) => s.phase === "playing");
  ok(ben2.snap.you === ben.snap.you && ben2.snap.players.length === 2, "Ben reconnectet auf denselben Platz");
  await anna.until((s) => s.players.every((p) => p.connected));

  const carl = client(room.code, "Carl");
  await sleep(500);
  ok(carl.closed === 4009, "Neuer Spieler kann laufendem Spiel nicht beitreten");

  for (let i = 0; i < 15; i++) ben2.send({ type: "move", move: { type: "click" } });
  const end = await anna.until((s) => s.phase === "finished");
  ok(end.result.winners[0] === ben2.snap.you, `Ben gewinnt: „${end.result.message}“`);

  anna.send({ type: "backToLobby" });
  await ben2.until((s) => s.phase === "lobby");
  ok(true, "Host startet neue Runde → zurück im Wartebereich");

  anna.ws.close();
  ben2.ws.close();
} catch (e) {
  ok(false, String(e));
}
console.log(failed ? "\nFEHLGESCHLAGEN" : "\nAlles OK");
process.exit(failed ? 1 : 0);
