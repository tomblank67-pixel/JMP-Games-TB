/**
 * „Vier-Eck-Pong“ – reine Regel-Helfer und Typen, genutzt von Server UND Client.
 * Kein DOM, keine Cloudflare-APIs, kein Zufall, keine Zeit.
 */

/** Die vier Seiten des Spielfelds (Reihenfolge = Reihenfolge der Sitzplätze). */
export const SIDES = ["bottom", "top", "left", "right"] as const;
export type Side = (typeof SIDES)[number];

export const SIDE_LABEL: Record<Side, string> = { bottom: "Unten", top: "Oben", left: "Links", right: "Rechts" };

/** Wer eine Seite besetzt. */
export type Seat =
  | { kind: "player"; id: string } // Mitspieler im Raum (eigenes Gerät)
  | { kind: "guest" } // zusätzliche Person am Gerät des Hosts (Tastatur/Touch)
  | { kind: "bot" }
  | { kind: "wall" }; // geschlossene Bande

export type Mode = "lives" | "points";
export type BotLevel = "easy" | "normal" | "hard";
export type Speed = "slow" | "normal" | "fast";

export interface Config {
  /** lives = Knockout (wer keine Leben mehr hat, fliegt raus), points = wer zuerst X Punkte hat */
  mode: Mode;
  /** Leben (lives) bzw. Siegpunkte (points) */
  target: number;
  bot: BotLevel;
  speed: Speed;
}

export const TARGETS: Record<Mode, number[]> = { lives: [3, 5, 7], points: [5, 7, 11] };
export const DEFAULT_CONFIG: Config = { mode: "lives", target: 5, bot: "normal", speed: "normal" };

export const MODE_LABEL: Record<Mode, string> = { lives: "❤️ Leben", points: "⭐ Punkte" };
export const BOT_LABEL: Record<BotLevel, string> = { easy: "Leicht", normal: "Mittel", hard: "Schwer" };
export const SPEED_LABEL: Record<Speed, string> = { slow: "Gemütlich", normal: "Normal", fast: "Turbo" };

export function isSide(v: unknown): v is Side {
  return typeof v === "string" && (SIDES as readonly string[]).includes(v);
}

/** Prüft eine (Teil-)Konfiguration aus dem Netz. Liefert Fehlertext oder null. */
export function configError(c: unknown, base: Config): string | null {
  if (!c || typeof c !== "object") return "Ungültige Einstellung";
  const o = c as Record<string, unknown>;
  const mode = o.mode ?? base.mode;
  if (mode !== "lives" && mode !== "points") return "Ungültiger Modus";
  if (o.target !== undefined && !TARGETS[mode].includes(o.target as number)) return "Ungültiges Ziel";
  if (o.bot !== undefined && !["easy", "normal", "hard"].includes(o.bot as string)) return "Ungültige Bot-Stärke";
  if (o.speed !== undefined && !["slow", "normal", "fast"].includes(o.speed as string)) return "Ungültiges Tempo";
  return null;
}

/** Konfiguration zusammenführen (nach `configError`). Passt das Ziel an, wenn der Modus wechselt. */
export function mergeConfig(base: Config, c: Partial<Config>): Config {
  const next: Config = { ...base, ...c };
  // Neuer Modus ohne eigenes Ziel → Standard-Ziel dieses Modus
  if ((c.mode && c.mode !== base.mode && c.target === undefined) || !TARGETS[next.mode].includes(next.target)) {
    next.target = TARGETS[next.mode][1];
  }
  return next;
}

/** Spielt diese Seite mit (also keine Wand)? */
export function isPlaying(seat: Seat): boolean {
  return seat.kind !== "wall";
}

/** Standard-Belegung: Spieler der Reihe nach auf Unten, Oben, Links, Rechts; allein → gegen einen Bot. */
export function defaultSeats(playerIds: string[]): Record<Side, Seat> {
  const seats = { bottom: { kind: "wall" }, top: { kind: "wall" }, left: { kind: "wall" }, right: { kind: "wall" } } as Record<
    Side,
    Seat
  >;
  playerIds.slice(0, 4).forEach((id, i) => (seats[SIDES[i]] = { kind: "player", id }));
  if (playerIds.length === 1) seats.top = { kind: "bot" };
  return seats;
}
