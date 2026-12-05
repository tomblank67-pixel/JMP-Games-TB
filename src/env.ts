import type { GameRoom } from "./room";

/** Bindings aus wrangler.jsonc */
export interface Env {
  /** Statische Dateien aus /public (Workers Static Assets) */
  ASSETS: Fetcher;
  /** Durable Object: ein Objekt pro Raum */
  ROOMS: DurableObjectNamespace<GameRoom>;
}
