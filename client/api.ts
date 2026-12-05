/** HTTP-Aufrufe an den Worker. */
import type { GameMeta } from "../games/types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Fehler ${res.status}`);
  return data;
}

let gamesCache: Promise<GameMeta[]> | null = null;

export function fetchGames(): Promise<GameMeta[]> {
  gamesCache ??= request<GameMeta[]>("/api/games").catch((e) => {
    gamesCache = null;
    throw e;
  });
  return gamesCache;
}

export function createRoom(gameId: string): Promise<{ code: string; gameId: string; path: string }> {
  return request("/api/rooms", { method: "POST", body: JSON.stringify({ gameId }) });
}

export function roomInfo(code: string): Promise<{ code: string; gameId: string; phase: string; players: number }> {
  return request(`/api/rooms/${encodeURIComponent(code)}`);
}
