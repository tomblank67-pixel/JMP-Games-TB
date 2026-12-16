/**
 * „Querbeet“ – gemeinsame, reine Regeln (Server, Directory UND Browser).
 * Kein DOM, keine Zeit, kein Zufall: Zeit/Tag kommen als Parameter.
 */

// ------------------------------------------------------------------ Fahrzeuge

export const CAR_IDS = ["kombi", "kart", "muscle", "bus"] as const;
export type CarId = (typeof CAR_IDS)[number];

export function isCarId(v: unknown): v is CarId {
  return typeof v === "string" && (CAR_IDS as readonly string[]).includes(v);
}

/** Lackierungen: Farbe = Bildinhalt des Autos (feste Hex-Werte wie bei Malfarben/Skins). Alle frei wählbar. */
export const PAINTS: readonly string[] = [
  "#2f7de1",
  "#e8443a",
  "#36b37e",
  "#ff9f1c",
  "#f4f1e8",
  "#8e44ad",
  "#22262e",
  "#00c2c7",
  "#ff5fa2",
  "#d4a514",
];

/** Grundfarbe – beim Bulli ist die Lackierung die untere Farbe */
export const BASE_PAINT: Record<CarId, string> = {
  kombi: "#2f7de1",
  kart: "#e8443a",
  muscle: "#ff9f1c",
  bus: "#36b37e",
};

/** Auswahl für ein Fahrzeug: Grundfarbe zuerst, dann alle anderen Lackierungen */
export function paintChoices(car: CarId): string[] {
  return [BASE_PAINT[car], ...PAINTS.filter((c) => c !== BASE_PAINT[car])];
}

// ------------------------------------------------------------------ Fahrt & Punkte

/** Höchsttempo inkl. Boost (m/s) – Obergrenze für die Plausibilitätsprüfung der Strecke */
export const MAX_SPEED = 62;
/** Mehr Bonuspunkte pro Sekunde schafft auch ein perfekter Dauer-Drift nicht */
export const MAX_BONUS_PER_S = 4000;
/** Gemeldete Fahrt auf das physikalisch Mögliche begrenzen (Schummeln bringt nichts) */
export function clampRun(elapsedMs: number, dist: number, score: number): { dist: number; score: number } {
  const s = Math.max(0, elapsedMs) / 1000;
  const d = Math.max(0, Math.min(Math.floor(dist), Math.floor(s * MAX_SPEED + 40)));
  const bonus = Math.max(0, Math.min(Math.floor(score) - d, Math.floor(s * MAX_BONUS_PER_S + 1000)));
  return { dist: d, score: d + bonus };
}

/** Startwert der Tagesstrecke: an einem Tag für alle gleich */
export function daySeed(day: string): number {
  let h = 2166136261;
  for (const ch of "querbeet:" + day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) & 0x3fffffff;
}

export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const fmt = (n: number): string => Math.round(n).toLocaleString("de-DE");
