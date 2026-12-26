/**
 * Worker-Einstiegspunkt: API + WebSocket-Weiterleitung.
 * Alle anderen Pfade liefert Workers Static Assets direkt aus /public aus
 * (inkl. SPA-Fallback auf index.html, z. B. für /spiel/<id>/<CODE>).
 */
import { GAMES } from "../games/registry";
import { imgflipRef, type ImgflipMeme } from "../shared/kiste";
import { isValidCode, normalizeCode } from "../shared/protocol";
import { DIRECTORY_NAME } from "./directory";
import type { Env } from "./env";
import { createRoom, roomStub } from "./rooms";

export { GameRoom } from "./room";
export { Directory } from "./directory";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** Pfade, die das Directory (Accounts, Freunde, Gruppen) selbst beantwortet */
const DIRECTORY_PATHS = /^\/(api\/(auth\/|me(\/(delete|reset-cancel|items(\/delete)?|kisten(\/(open|sell|wheel|album(\/claim)?))?|querbeet|alpin))?$|friends\/|groups(\/|$)|invite$|kiste($|\/(meme|card|delete)($|\/)))|ws\/hub$)/;

/** Imgflip-Vorlagen: einmal pro Worker-Instanz holen und 6 h merken */
const IMGFLIP_TTL_MS = 6 * 60 * 60 * 1000;
let imgflipCache: { at: number; list: ImgflipMeme[] } | null = null;

async function imgflipTemplates(): Promise<ImgflipMeme[]> {
  if (imgflipCache && Date.now() - imgflipCache.at < IMGFLIP_TTL_MS) return imgflipCache.list;
  try {
    const res = await fetch("https://api.imgflip.com/get_memes", {
      headers: { accept: "application/json" },
      cf: { cacheTtl: 6 * 3600, cacheEverything: true },
    });
    if (!res.ok) throw new Error(`Imgflip ${res.status}`);
    const data = (await res.json()) as { data?: { memes?: { url?: unknown; name?: unknown }[] } };
    const list: ImgflipMeme[] = [];
    for (const m of data.data?.memes ?? []) {
      const ref = imgflipRef(m.url);
      if (ref) list.push({ ref, name: typeof m.name === "string" ? m.name.slice(0, 80) : "" });
    }
    imgflipCache = { at: Date.now(), list };
    return list;
  } catch (e) {
    console.error("imgflip", e);
    return imgflipCache?.list ?? []; // lieber alte Liste als gar keine
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // Accounts, Freunde, Gruppen, Einladungen, Hub-WebSocket → Directory
    if (DIRECTORY_PATHS.test(path)) {
      return env.DIRECTORY.get(env.DIRECTORY.idFromName(DIRECTORY_NAME)).fetch(request);
    }

    // GET /api/kiste/imgflip → bekannte Meme-Vorlagen von Imgflip (Bilder lädt der Browser dort)
    if (path === "/api/kiste/imgflip" && request.method === "GET") {
      const list = await imgflipTemplates();
      return new Response(JSON.stringify(list), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": list.length ? "public, max-age=3600" : "no-store",
        },
      });
    }

    // GET /api/games/popular → { <spielId>: Anzahl gestarteter Partien } (Sortierung „Beliebt“)
    if (path === "/api/games/popular" && request.method === "GET") {
      const plays = await env.DIRECTORY.get(env.DIRECTORY.idFromName(DIRECTORY_NAME)).gamePlays();
      return new Response(JSON.stringify(plays), {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=60" },
      });
    }

    // GET /api/games → alle registrierten Spiele (für die Startseite)
    if (path === "/api/games" && request.method === "GET") {
      return json(GAMES.filter((g) => !g.meta.hidden).map((g) => g.meta));
    }

    // POST /api/rooms {gameId} → neuen Raum anlegen (auch ohne Account)
    if (path === "/api/rooms" && request.method === "POST") {
      let body: { gameId?: unknown; token?: unknown };
      try {
        body = await request.json();
      } catch {
        return json({ error: "Ungültiger Body" }, 400);
      }
      const result = await createRoom(env, String(body.gameId ?? ""), null, body.token);
      if (!result.ok) return json({ error: result.error }, result.status);
      return json({ code: result.code, gameId: result.gameId, path: result.path }, 201);
    }

    // GET /api/rooms/<CODE> → Kurzinfo (z. B. beim Beitreten per Code)
    const infoMatch = path.match(/^\/api\/rooms\/([^/]+)$/);
    if (infoMatch && request.method === "GET") {
      const code = normalizeCode(decodeURIComponent(infoMatch[1]));
      if (!isValidCode(code)) return json({ error: "Ungültiger Raumcode" }, 400);
      const info = await roomStub(env, code).info();
      return info ? json(info) : json({ error: "Raum nicht gefunden" }, 404);
    }

    // GET /api/rooms/<CODE>/asset/<key> → Datei eines Spiels (z. B. hochgeladenes Foto)
    const assetMatch = path.match(/^\/api\/rooms\/([^/]+)\/asset\/([A-Za-z0-9_-]{1,64})$/);
    if (assetMatch && request.method === "GET") {
      const code = normalizeCode(decodeURIComponent(assetMatch[1]));
      if (!isValidCode(code)) return json({ error: "Ungültiger Raumcode" }, 400);
      const asset = await roomStub(env, code).asset(assetMatch[2]);
      if (!asset) return json({ error: "Nicht gefunden" }, 404);
      return new Response(asset.body, {
        headers: {
          "content-type": asset.type,
          // Schlüssel enthält einen Hash → Inhalt ändert sich nie
          "cache-control": "private, max-age=86400, immutable",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'",
        },
      });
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

    // Programm-Dateien: Fehlt eine (z. B. alter Dateiname nach einem Update), echtes 404
    // statt index.html (SPA-Fallback) – der Client lädt dann einmal neu (client/game-loader.ts).
    if (path.startsWith("/build/")) {
      const res = await env.ASSETS.fetch(request);
      if (res.ok && (res.headers.get("content-type") ?? "").includes("text/html")) {
        return new Response("Nicht gefunden", { status: 404, headers: { "cache-control": "no-store" } });
      }
      return res;
    }

    // Alles andere: statische Dateien
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
