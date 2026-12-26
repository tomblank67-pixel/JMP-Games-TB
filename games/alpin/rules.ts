/**
 * „Alpine Rush“ – gemeinsame, reine Regeln (Server, Directory UND Browser).
 * Kein DOM, keine Zeit, kein Zufall. Bewusst klein: der Worker lädt nur diese Datei,
 * die eigentliche Strecke (track.ts) baut nur der Browser.
 */

export const PISTE_IDS = ["familie", "slalom", "nacht", "gletscher"] as const;
/** IDs stehen in Bestzeiten (Konto + Gerät) → nie umbenennen */
export type PisteId = (typeof PISTE_IDS)[number];

export function isPisteId(v: unknown): v is PisteId {
  return typeof v === "string" && (PISTE_IDS as readonly string[]).includes(v);
}

export interface PisteInfo {
  id: PisteId;
  name: string;
  icon: string;
  text: string;
  /** 1 = leicht … 4 = extrem */
  level: 1 | 2 | 3 | 4;
  levelName: string;
  /** Strecke bis zum Ziel in m (tests/alpin.test.ts prüft, dass track.ts dazu passt) */
  length: number;
  /** Anzahl Tore (ebenso geprüft) */
  gates: number;
  /** Schneller geht es nicht – kürzere gemeldete Zeiten hebt der Server an */
  minMs: number;
}

export const PISTEN: Record<PisteId, PisteInfo> = {
  familie: {
    id: "familie",
    name: "Sonnige Familienabfahrt",
    icon: "☀️",
    text: "Breit und sanft, viele Hügel zum Abheben.",
    level: 1,
    levelName: "Leicht",
    length: 1500,
    gates: 19,
    minMs: 36_000,
  },
  slalom: {
    id: "slalom",
    name: "Alpen-Slalom",
    icon: "🌲",
    text: "Enge Tore im Wald, Eisplatten, Nachmittagssonne.",
    level: 2,
    levelName: "Mittel",
    length: 1500,
    gates: 31,
    minMs: 36_000,
  },
  nacht: {
    id: "nacht",
    name: "Polarlicht-Express",
    icon: "🌌",
    text: "Flutlicht, leuchtende Tore, steil und voller Hindernisse.",
    level: 3,
    levelName: "Schwer",
    length: 1900,
    gates: 33,
    minMs: 40_000,
  },
  gletscher: {
    id: "gletscher",
    name: "Gletscher-Sprint",
    icon: "🧊",
    text: "Blankes Eis, große Schanzen, Boost-Streifen.",
    level: 4,
    levelName: "Extrem",
    length: 2300,
    gates: 26,
    minMs: 43_000,
  },
};

/** Zeitstrafe pro verpasstem Tor */
export const MISS_PENALTY_MS = 1000;
/** Mehr Stilpunkte sind auf keiner Piste möglich */
export const MAX_STYLE = 60_000;

/** Fahrerfarben (Bildinhalt → feste Hex-Werte): Jacke */
export const JACKETS: readonly string[] = [
  "#e63946",
  "#1d7fe0",
  "#ffb703",
  "#2a9d5c",
  "#8e44ec",
  "#ff5fa2",
  "#12c2c9",
  "#ff7a1a",
  "#f2f4f8",
  "#2b2f3a",
];

export const isJacket = (v: unknown): v is string => typeof v === "string" && JACKETS.includes(v);

/** 73.456 ms → „1:13,46“ */
export function fmtTime(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10));
  const m = Math.floor(cs / 6000);
  const s = Math.floor(cs / 100) % 60;
  return `${m}:${String(s).padStart(2, "0")},${String(cs % 100).padStart(2, "0")}`;
}

export const fmt = (n: number): string => Math.round(n).toLocaleString("de-DE");

/**
 * Gemeldete Fahrt aufs Mögliche begrenzen: Die Uhr läuft auf dem Server mit, eine Zeit weit
 * unter der verstrichenen Zeit ist nicht möglich (etwas Luft für Netz und Uhrenabgleich).
 */
export const NET_SLACK_MS = 4000;
export function clampFinish(
  piste: PisteId,
  elapsedMs: number,
  ms: number,
  missed: number,
  style: number,
): { ms: number; missed: number; style: number } {
  const p = PISTEN[piste];
  const lo = Math.max(p.minMs, elapsedMs - NET_SLACK_MS);
  const hi = Math.max(lo, elapsedMs + 1000);
  return {
    ms: Math.round(Math.min(hi, Math.max(lo, ms))),
    missed: Math.max(0, Math.min(p.gates, Math.floor(missed))),
    style: Math.max(0, Math.min(MAX_STYLE, Math.floor(style))),
  };
}
