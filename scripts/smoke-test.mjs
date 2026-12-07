#!/usr/bin/env node
/**
 * Smoke-Test: zwei simulierte Spieler spielen „Wer klickt zuerst“.
 * Teil 1 – Räume: erstellen, beitreten, Wartebereich, Start, Züge, Sicht pro Spieler,
 *          Reconnect und Spielende.
 * Teil 2 – Konten: registrieren, anmelden, Freunde, Online-Status (Hub),
 *          Einladungen, Gruppen und Gruppenspiele.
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
  ok(games.length > 0 && !games.some((g) => g.id === "_vorlage"), "GET /api/games listet Spiele, aber nicht die Vorlage");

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

  await accountTests();
} catch (e) {
  ok(false, String(e));
}
console.log(failed ? "\nFEHLGESCHLAGEN" : "\nAlles OK");
process.exit(failed ? 1 : 0);

// ------------------------------------------------------------------ Teil 2: Konten

/** Mini-HTTP-Client mit eigenem Cookie (wie ein Browser) */
function account() {
  const a = { cookie: "" };
  a.call = async (method, path, body) => {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { "content-type": "application/json", cookie: a.cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) a.cookie = set.split(";")[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  a.hub = () => {
    const ws = new WebSocket(`${WS_BASE}/ws/hub`, { headers: { cookie: a.cookie } });
    const h = { ws, state: null, events: [], waiters: [] };
    ws.onmessage = (ev) => {
      if (ev.data === "pong") return;
      const msg = JSON.parse(ev.data);
      if (msg.type === "state") h.state = msg.state;
      else h.events.push(msg);
      h.waiters.forEach((w) => w());
    };
    h.until = (pred, ms = 3000) =>
      new Promise((resolve, reject) => {
        const check = () => {
          const r = pred(h);
          if (r) {
            clearTimeout(t);
            h.waiters = h.waiters.filter((x) => x !== check);
            resolve(r);
          }
        };
        const t = setTimeout(() => reject(new Error("Timeout im Hub")), ms);
        h.waiters.push(check);
        check();
      });
    return h;
  };
  return a;
}

async function accountTests() {
  const suffix = Math.random().toString(36).slice(2, 7);
  const anna = account();
  const ben = account();
  const u1 = `anna_${suffix}`;
  const u2 = `ben_${suffix}`;

  let r = await anna.call("POST", "/api/auth/register", { username: u1, password: "geheim123", displayName: "Anna" });
  ok(r.status === 201 && r.data.user.username === u1 && anna.cookie.startsWith("sid="), "Anna registriert sich");
  r = await ben.call("POST", "/api/auth/register", { username: u2, password: "geheim456", displayName: "Ben" });
  ok(r.status === 201, "Ben registriert sich");
  r = await ben.call("POST", "/api/auth/register", { username: u2, password: "geheim456" });
  ok(r.status === 409, "Doppelter Benutzername wird abgelehnt");
  r = await account().call("POST", "/api/auth/login", { username: u1, password: "falsch!!!" });
  ok(r.status === 401, "Falsches Passwort wird abgelehnt");
  const anna2 = account();
  r = await anna2.call("POST", "/api/auth/login", { username: u1.toUpperCase(), password: "geheim123" });
  ok(r.status === 200 && r.data.user.displayName === "Anna", "Login klappt (Groß/Klein egal)");
  r = await account().call("GET", "/api/me");
  ok(r.status === 200 && r.data.user === null, "Ohne Cookie: nicht eingeloggt");
  r = await fetch(`${BASE}/api/groups`, {
    method: "POST",
    headers: { cookie: anna.cookie, origin: "https://boese-seite.example" },
    body: "{}",
  });
  ok(r.status === 403, "Anfrage von fremder Seite (CSRF) wird blockiert");

  const hubA = anna.hub();
  const hubB = ben.hub();
  await hubA.until((h) => h.state);
  await hubB.until((h) => h.state);
  ok(hubA.state.me.username === u1, "Hub-WebSocket verbunden (Anna)");

  r = await anna.call("POST", "/api/friends/request", { username: u2 });
  ok(r.data.status === "requested", "Anna schickt Ben eine Freundschaftsanfrage");
  await hubB.until((h) => h.state.incoming.some((u) => u.username === u1));
  ok(true, "Ben sieht die Anfrage live");
  r = await ben.call("POST", "/api/friends/accept", { userId: hubA.state.me.id });
  await hubA.until((h) => h.state.friends.some((f) => f.username === u2 && f.online));
  ok(true, "Anna sieht Ben als Freund und online");

  hubB.ws.close();
  await hubA.until((h) => h.state.friends.some((f) => f.username === u2 && !f.online));
  ok(true, "Ben geht offline → Anna sieht das sofort");
  const hubB2 = ben.hub();
  await hubA.until((h) => h.state.friends.some((f) => f.username === u2 && f.online));
  ok(true, "Ben ist wieder online");

  // Einladung in einen Raum
  const room = (await (await fetch(`${BASE}/api/rooms`, { method: "POST", body: '{"gameId":"_vorlage"}' })).json());
  r = await anna.call("POST", "/api/invite", { userId: hubB2.state.me.id, code: room.code });
  const inv = await hubB2.until((h) => h.events.find((e) => e.type === "invite"));
  ok(r.status === 200 && inv.path === room.path && inv.from.displayName === "Anna", "Ben bekommt Annas Einladung als Popup");
  const fremd = account();
  await fremd.call("POST", "/api/auth/register", { username: `x_${suffix}`, password: "geheim789" });
  r = await fremd.call("POST", "/api/invite", { userId: hubB2.state.me.id, code: room.code });
  ok(r.status === 403, "Fremde (keine Freunde) können nicht einladen");

  // Gruppen
  r = await anna.call("POST", "/api/groups", { name: "Spieleabend" });
  const groupId = r.data.id;
  ok(r.status === 201 && groupId, "Anna erstellt die Gruppe „Spieleabend“");
  r = await anna.call("POST", `/api/groups/${groupId}/add`, { userId: hubB2.state.me.id });
  await hubB2.until((h) => h.state.groups.some((g) => g.id === groupId && g.members.length === 2));
  ok(true, "Ben ist in der Gruppe und sieht sie live");
  r = await fremd.call("POST", `/api/groups/${groupId}/play`, { gameId: "_vorlage" });
  ok(r.status === 404, "Nicht-Mitglieder können kein Gruppenspiel starten");
  const annaToken = crypto.randomUUID().replaceAll("-", "");
  r = await anna.call("POST", `/api/groups/${groupId}/play`, { gameId: "_vorlage", token: annaToken });
  ok(r.status === 201 && r.data.path.startsWith("/spiel/_vorlage/"), "Anna startet ein Gruppenspiel");
  const gg = await hubB2.until((h) => h.events.find((e) => e.type === "groupGame"));
  ok(gg.path === r.data.path && gg.groupId === groupId, "Ben wird ins Gruppenspiel geholt");
  const code = r.data.code;
  const rb = client(code, "Ben"); // Ben ist schneller im Raum als Anna …
  await rb.until((s) => s.players.length === 1);
  const ra = client(code, "Anna", annaToken);
  const snap = await ra.until((s) => s.players.length === 2);
  ok(snap.hostId === snap.you, "… trotzdem ist Anna (Starterin) Host");
  ok(snap.groupId === groupId, "Raum kennt seine Gruppe (für „Zurück zur Gruppe“)");
  ra.ws.close();
  rb.ws.close();
  await hubA.until((h) => h.state.groups.find((g) => g.id === groupId)?.currentGame?.code === code);
  ok(true, "Gruppe zeigt das laufende Spiel zum Nachjoinen");

  r = await ben.call("POST", `/api/groups/${groupId}/remove`, {});
  await hubA.until((h) => h.state.groups.find((g) => g.id === groupId)?.members.length === 1);
  ok(true, "Ben verlässt die Gruppe");

  r = await anna2.call("POST", "/api/auth/logout");
  r = await anna2.call("GET", "/api/me");
  ok(r.data.user === null, "Abmelden beendet die Session");

  hubA.ws.close();
  hubB2.ws.close();
}
