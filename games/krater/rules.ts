/**
 * Kraterkrawall – kleine, reine Regel-Tabellen für Server UND Client
 * (Aussehen, Computer-Gegner, Zugzeiten). Kein DOM, kein Zufall, keine Zeit.
 */

/** Hüte (werden im Canvas gezeichnet) */
export const HATS = [
  { id: "keiner", name: "Ohne", icon: "🚫" },
  { id: "zylinder", name: "Zylinder", icon: "🎩" },
  { id: "krone", name: "Krone", icon: "👑" },
  { id: "party", name: "Partyhut", icon: "🥳" },
  { id: "cap", name: "Kappe", icon: "🧢" },
  { id: "wikinger", name: "Wikinger", icon: "🪖" },
  { id: "blume", name: "Blume", icon: "🌼" },
] as const;
export type HatId = (typeof HATS)[number]["id"];

/** Fähnchen hinten am Panzer */
export const FLAGS = [
  { id: "keine", name: "Ohne", icon: "🚫" },
  { id: "wimpel", name: "Wimpel", icon: "🚩" },
  { id: "pirat", name: "Pirat", icon: "🏴‍☠️" },
  { id: "herz", name: "Herz", icon: "❤️" },
  { id: "stern", name: "Stern", icon: "⭐" },
  { id: "karo", name: "Zielflagge", icon: "🏁" },
] as const;
export type FlagId = (typeof FLAGS)[number]["id"];

/** Anzahl wählbarer Farben (= --fun-1 … --fun-6) */
export const COLOR_COUNT = 6;
/** Reihenfolge der Farb-Variablen (rot, blau, gelb, grün, lila, orange) */
export const COLOR_VARS = ["--fun-1", "--fun-5", "--fun-3", "--fun-4", "--fun-6", "--fun-2"];
/** Team-Farben (Index in COLOR_VARS) und Namen */
export const TEAM_COLOR = [0, 1] as const;
export const TEAM_NAMES = ["Team Rot", "Team Blau"] as const;

export interface Style {
  color: number;
  hat: HatId;
  flag: FlagId;
}

export const HAT_IDS = HATS.map((h) => h.id) as HatId[];
export const FLAG_IDS = FLAGS.map((f) => f.id) as FlagId[];

/** Computer-Gegner: Stufen */
export const BOT_LEVELS = [
  { id: "ziel", name: "Zielscheibe", icon: "🎯", desc: "Schießt nie zurück – zum Üben." },
  { id: "leicht", name: "Leicht", icon: "🙂", desc: "Zielt ziemlich daneben." },
  { id: "mittel", name: "Mittel", icon: "😐", desc: "Trifft ab und zu." },
  { id: "schwer", name: "Schwer", icon: "😈", desc: "Trifft fast immer. Viel Glück!" },
] as const;
export type BotLevel = (typeof BOT_LEVELS)[number]["id"];
export const BOT_LEVEL_IDS = BOT_LEVELS.map((b) => b.id) as BotLevel[];

export const BOT_NAMES = ["Robo-Rudi", "Blech-Berta", "Kurbel-Kalle", "Schrauben-Susi", "Bolzen-Bodo", "Chip-Charlotte"];

/** Wählbare Zugzeiten in Sekunden */
export const TURN_SECS = [30, 45, 60, 90] as const;

/** Höchstzahl Panzer (Spieler + Computer) */
export const MAX_TANKS = 6;
