import type { Directory } from "./directory";
import type { GameRoom } from "./room";

/** Bindings aus wrangler.jsonc */
export interface Env {
  /** Statische Dateien aus /public (Workers Static Assets) */
  ASSETS: Fetcher;
  /** Durable Object: ein Objekt pro Raum */
  ROOMS: DurableObjectNamespace<GameRoom>;
  /** Durable Object: EIN zentrales Verzeichnis für Accounts, Freunde, Gruppen */
  DIRECTORY: DurableObjectNamespace<Directory>;
}
