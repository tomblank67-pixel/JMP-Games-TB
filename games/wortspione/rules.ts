/**
 * Wortspione – gemeinsame, REINE Regel-Helfer (Konstanten, Hinweis-Prüfung).
 *
 * Wird vom Server (server.ts) UND von der UI (client.ts) importiert, damit die UI
 * schon beim Tippen sagen kann, ob ein Hinweis erlaubt ist. Kein Zustand, keine
 * Geheimnisse – entscheiden tut immer der Server.
 */

export type Team = "rot" | "blau";
export type Role = "chef" | "agent";
/** Farbe einer Karte: Team-Karte, Passant (neutral) oder Bombe (sofort verloren). */
export type CardColor = Team | "neutral" | "bombe";

export const TEAMS: Team[] = ["rot", "blau"];

/**
 * Spielform – ergibt sich aus der Spielerzahl:
 *   "versus" (ab 4): Team Rot gegen Team Blau
 *   "koop"   (2–3):  alle zusammen als Team Rot gegen einen Computer-Gegner (Blau),
 *                    der nach jedem eurer Züge eine seiner Karten aufdeckt.
 */
export type Mode = "versus" | "koop";
export const KOOP_MAX_PLAYERS = 3;
/** Team der Menschen im Koop-Modus (beginnt immer, hat 9 Karten) */
export const KOOP_TEAM: Team = "rot";
/** Pseudo-Spieler-ID des Computer-Gegners (in Verlauf/Aufdeckungen) */
export const COMPUTER = "computer";
export const TEAM_NAME: Record<Team, string> = { rot: "Team Rot", blau: "Team Blau" };

export const RULES = {
  /** 5 × 5 Karten */
  size: 5,
  /** Karten des Startteams (das andere Team hat eine weniger) */
  startCards: 9,
  neutral: 7,
  bombs: 1,
  /** Höchste Zahl beim Hinweis (dazu „∞“ = unbegrenzt) */
  maxNumber: 9,
  maxClueLength: 24,
  /** So viele zuletzt benutzte Wörter werden bei „Nochmal spielen“ vermieden */
  rememberWords: 400,
} as const;

export function otherTeam(team: Team): Team {
  return team === "rot" ? "blau" : "rot";
}

export function isTeam(v: unknown): v is Team {
  return v === "rot" || v === "blau";
}

/** Vergleichsform: klein, Umlaute ausgeschrieben, ß → ss. */
export function normalizeWord(word: string): string {
  return word
    .trim()
    .toLocaleLowerCase("de")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss");
}

/**
 * Prüft einen Hinweis gegen die noch verdeckten Wörter.
 * Verboten: mehr als ein Wort, ein Wort vom Tisch, oder ein Wort vom Tisch als
 * Wortanfang/-ende (z. B. „Hausboot“, wenn „Haus“ oder „Boot“ noch verdeckt liegt).
 * Rückgabe: Fehlertext oder null.
 */
export function clueError(clue: string, hiddenWords: string[]): string | null {
  const word = clue.trim();
  if (word.length < 2) return "Der Hinweis ist zu kurz";
  if (word.length > RULES.maxClueLength) return "Der Hinweis ist zu lang";
  if (!/^[\p{L}\p{N}]+(-[\p{L}\p{N}]+)*$/u.test(word)) return "Nur EIN Wort (ohne Leerzeichen)";
  const c = normalizeWord(word);
  for (const w of hiddenWords) {
    const n = normalizeWord(w);
    if (c === n) return `„${w}“ liegt auf dem Tisch`;
    const [short, long] = c.length < n.length ? [c, n] : [n, c];
    if (short.length >= 3 && (long.startsWith(short) || long.endsWith(short))) {
      return `Zu nah an „${w}“ – das Wort liegt noch auf dem Tisch`;
    }
  }
  return null;
}
