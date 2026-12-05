/**
 * Worker-Einstiegspunkt: API + WebSocket-Weiterleitung.
 * Alle anderen Pfade liefert Workers Static Assets direkt aus /public aus
 * (inkl. SPA-Fallback auf index.html, z. B. für /spiel/<id>/<CODE>).
 */
import { GAMES, getGame } from "../games/registry";
import { CODE_ALPHABET, CODE_LENGTH, isValidCode, normalizeCode } from "../shared/protocol";
import type { Env } from "./env";

export { GameRoom } from "./room";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

function roomStub(env: Env, code: string) {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // GET /api/games → alle registrierten Spiele (für die Startseite)
    if (path === "/api/games" && request.method === "GET") {
      return json(GAMES.map((g) => g.meta));
    }

    // POST /api/rooms {gameId} → neuen Raum anlegen
    if (path === "/api/rooms" && request.method === "POST") {
      let body: { gameId?: unknown };
      try {
        body = await request.json();
      } catch {
        return json({ error: "Ungültiger Body" }, 400);
      }
      const game = typeof body.gameId === "string" ? getGame(body.gameId) : undefined;
      if (!game) return json({ error: "Unbekanntes Spiel" }, 404);
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = randomCode();
        if (await roomStub(env, code).create(code, game.meta.id)) {
          return json({ code, gameId: game.meta.id, path: `/spiel/${game.meta.id}/${code}` }, 201);
        }
      }
      return json({ error: "Kein freier Raumcode gefunden – bitte nochmal versuchen" }, 503);
    }

    // GET /api/rooms/<CODE> → Kurzinfo (z. B. beim Beitreten per Code)
    const infoMatch = path.match(/^\/api\/rooms\/([^/]+)$/);
    if (infoMatch && request.method === "GET") {
      const code = normalizeCode(decodeURIComponent(infoMatch[1]));
      if (!isValidCode(code)) return json({ error: "Ungültiger Raumcode" }, 400);
      const info = await roomStub(env, code).info();
      return info ? json(info) : json({ error: "Raum nicht gefunden" }, 404);
    }

    // GET /ws/<CODE> → WebSocket an das Durable Object des Raums durchreichen
    const wsMatch = path.match(/^\/ws\/([^/]+)$/);
    if (wsMatch) {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Erwarte WebSocket", { status: 426 });
      const code = normalizeCode(decodeURIComponent(wsMatch[1]));
      if (!isValidCode(code)) return new Response("Ungültiger Raumcode", { status: 400 });
      return roomStub(env, code).fetch(request);
    }

    if (path.startsWith("/api/")) return json({ error: "Nicht gefunden" }, 404);

    // Alles andere: statische Dateien
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
