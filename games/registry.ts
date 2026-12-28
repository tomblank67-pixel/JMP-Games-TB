/**
 * ZENTRALE SPIELE-REGISTRY – die EINZIGE Stelle, an der Spiele registriert werden.
 *
 * Neues Spiel hinzufügen:
 *   1. Ordner /games/<id>/ mit server.ts + client.ts anlegen (siehe /games/_vorlage/)
 *   2. Hier importieren und in GAMES eintragen.
 *
 * Die Client-UI (games/<id>/client.ts) wird vom Frontend automatisch
 * anhand der ID gefunden – dafür muss meta.id dem Ordnernamen entsprechen.
 */
import type { AnyGame } from "./types";
import vorlage from "./_vorlage/server";
import krater from "./krater/server";
import schiffe from "./schiffe/server";
import tom from "./tom/server";
import pong from "./pong/server";
import quoridor from "./quoridor/server";
import madn from "./madn/server";
import stadtbaron from "./stadtbaron/server";
import wortspione from "./wortspione/server";
import imposter from "./imposter/server";
import schach from "./schach/server";
import letzteKarte from "./letzte-karte/server";
import kuizzler from "./kuizzler/server";
import strich from "./strich/server";
import tomtelefono from "./tomtelefono/server";
import waswolf from "./waswolf/server";
import stadtland from "./stadtland/server";
import kisten from "./kisten/server";
import sau from "./sau/server";
import querbeet from "./querbeet/server";
import fuchs from "./fuchs/server";
import alpin from "./alpin/server";
import wurmfutter from "./wurmfutter/server";

export const GAMES: AnyGame[] = [
  vorlage,
  krater,
  schiffe,
  tom,
  pong,
  quoridor,
  madn,
  stadtbaron,
  wortspione,
  imposter,
  schach,
  letzteKarte,
  kuizzler,
  strich,
  tomtelefono,
  waswolf,
  stadtland,
  kisten,
  sau,
  querbeet,
  fuchs,
  alpin,
  wurmfutter,
  // weitere Spiele hier eintragen
];

const byId = new Map(GAMES.map((g) => [g.meta.id, g]));

export function getGame(id: string): AnyGame | undefined {
  return byId.get(id);
}
