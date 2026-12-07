/** HTTP-Aufrufe an den Worker. Cookies (Login) gehen automatisch mit (same-origin). */
import type { GameMeta } from "../games/types";
import { getToken } from "./storage";

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Fehler ${res.status}`);
  return data;
}

export function post<T = { ok: true }>(path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { method: "POST", body: JSON.stringify(body) });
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
  return post("/api/rooms", { gameId, token: getToken() }); // Token → ich werde Host
}

export function roomInfo(code: string): Promise<{ code: string; gameId: string; phase: string; players: number }> {
  return request(`/api/rooms/${encodeURIComponent(code)}`);
}

let popularCache: { at: number; data: Promise<Record<string, number>> } | null = null;

/** Wie oft wurde jedes Spiel gestartet? (für Sortierung „Beliebt“, 1 Minute zwischengespeichert) */
export function fetchPopularity(): Promise<Record<string, number>> {
  if (!popularCache || Date.now() - popularCache.at > 60_000) {
    popularCache = {
      at: Date.now(),
      data: request<Record<string, number>>("/api/games/popular").catch(() => {
        popularCache = null;
        return {};
      }),
    };
  }
  return popularCache.data;
}
