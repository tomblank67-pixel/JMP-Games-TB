/**
 * Nachrichten zwischen Browser und Server (über WebSocket, JSON).
 * Wird von Worker UND Frontend importiert – nur Typen und reine Konstanten.
 */
import type { GameMeta, GameResult } from "../games/types";

export type RoomPhase = "lobby" | "playing" | "finished";

/** Öffentliche Infos über einen Spieler (für alle sichtbar). */
export interface PublicPlayer {
  id: string;
  name: string;
  seat: number;
  connected: boolean;
  /**
   * Profilbild (Tier-ID aus shared/account.ts) bei angemeldeten Spielern, null = Gast.
   * Nur für den Wartebereich – Spiele bekommen es nicht.
   */
  avatar: string | null;
}

/**
 * Momentaufnahme des Raums aus Sicht EINES Spielers.
 * Wird nach jeder Änderung komplett neu gesendet (einfach + robust bei Reconnect).
 */
export interface RoomSnapshot {
  code: string;
  game: GameMeta;
  /** Gehört der Raum zu einer Gruppe? Dann gibt es „Zurück zur Gruppe“. */
  groupId: string | null;
  phase: RoomPhase;
  /** Deine eigene öffentliche Spieler-ID */
  you: string;
  hostId: string | null;
  players: PublicPlayer[];
  /** Ergebnis von `getView` für dich – nur während/nach dem Spiel */
  view: unknown;
  result: GameResult | null;
  /** Zähler, der bei jeder Änderung steigt */
  version: number;
  /** Beitrittsanfragen von Freunden der Mitspieler – nur der Host bekommt sie (sonst leer) */
  joinRequests: JoinRequest[];
  /** Spiel kann mitten in der Partie ohne einen entfernten Spieler weiterlaufen (GameDefinition.kickMove) */
  kickContinues: boolean;
}

/** Jemand möchte über „Spielt gerade … → Mitspielen?“ dazukommen */
export interface JoinRequest {
  id: string;
  name: string;
  avatar: string | null;
}

/** Browser → Server */
export type ClientMessage =
  | { type: "start" }
  | { type: "move"; move: unknown }
  | { type: "rename"; name: string }
  /** Profilbild im Wartebereich ändern (Tier-ID oder null = Gast) – z. B. nach Wechsel unter „Konto“ */
  | { type: "avatar"; avatar: string | null }
  /** Host entfernt einen Spieler; mitten in der Partie optional mit `endRound` (zurück in den Wartebereich) */
  | { type: "kick"; playerId: string; endRound?: boolean }
  | { type: "leave" }
  | { type: "backToLobby" }
  /** Host: laufende Runde abbrechen → zurück in den Wartebereich */
  | { type: "endRound" }
  /** Host: Beitrittsanfrage annehmen oder ablehnen */
  | { type: "joinAnswer"; id: string; accept: boolean }
  /**
   * Echtzeit-Daten an Mitspieler weiterreichen (ohne Speichern, ohne Snapshot) –
   * z. B. Ballposition bei Pong. Nur während einer Partie, max. RELAY_MAX_BYTES.
   * `to` = Spieler-ID des Empfängers, sonst an alle anderen.
   */
  | { type: "relay"; data: unknown; to?: string };

/** Server → Browser */
export type ServerMessage =
  | { type: "snapshot"; room: RoomSnapshot }
  | { type: "error"; message: string }
  | { type: "relay"; from: string; data: unknown };

/** Größte erlaubte Relay-Nachricht (JSON-Zeichen). */
export const RELAY_MAX_BYTES = 4096;

/** Heartbeat: Der Client sendet PING, der Server antwortet PONG, ohne aufzuwachen. */
export const PING = "ping";
export const PONG = "pong";

/** Eigene WebSocket-Close-Codes (4000–4999). Bei diesen KEIN automatischer Reconnect. */
export const CloseCode = {
  ROOM_NOT_FOUND: 4004,
  ROOM_FULL: 4003,
  ALREADY_STARTED: 4009,
  REPLACED: 4001, // gleicher Spieler hat sich in einem anderen Tab verbunden
  KICKED: 4002,
  LEFT: 4005,
  BAD_REQUEST: 4000,
} as const;

/** Zeichen für Raumcodes – ohne leicht verwechselbare Zeichen (0/O, 1/I/L). */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 4;

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidCode(code: string): boolean {
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}

export const MAX_NAME_LENGTH = 20;

export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f]/g, "").trim().slice(0, MAX_NAME_LENGTH);
}
