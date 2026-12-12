/**
 * „Querbeet“ – gemeinsame, reine Regeln (Server, Directory UND Browser).
 * Kein DOM, keine Zeit, kein Zufall: Zeit/Tag kommen als Parameter.
 */

// ------------------------------------------------------------------ Fahrzeuge & Garage

export const CAR_IDS = ["kombi", "kart", "muscle", "bus"] as const;
export type CarId = (typeof CAR_IDS)[number];

export function isCarId(v: unknown): v is CarId {
  return typeof v === "string" && (CAR_IDS as readonly string[]).includes(v);
}

/**
 * Lackierungen: Farbe = Bildinhalt des Autos (feste Hex-Werte wie bei Malfarben/Skins).
 * Preis in Münzen. Die Grundfarbe jedes Fahrzeugs ist gratis.
 */
export const PAINTS: readonly (readonly [string, number])[] = [
  ["#2f7de1", 60],
  ["#e8443a", 60],
  ["#36b37e", 60],
  ["#ff9f1c", 100],
  ["#f4f1e8", 100],
  ["#8e44ad", 150],
  ["#22262e", 150],
  ["#00c2c7", 220],
  ["#ff5fa2", 300],
  ["#d4a514", 500],
];

/** Grundfarbe (gratis) – beim Bulli ist die Lackierung die untere Farbe */
export const BASE_PAINT: Record<CarId, string> = {
  kombi: "#2f7de1",
  kart: "#e8443a",
  muscle: "#ff9f1c",
  bus: "#36b37e",
};

export const NEON_PRICE = 400;

/** Garage eines Kontos (liegt im Directory, Tabelle `garages`) */
export interface Garage {
  coins: number;
  /** gekaufte Lackierungen pro Fahrzeug */
  own: Partial<Record<CarId, string[]>>;
  /** Fahrzeuge mit Neon-Licht */
  neon: CarId[];
}

export function emptyGarage(): Garage {
  return { coins: 0, own: {}, neon: [] };
}

/** Gespeicherte Garage (JSON aus der DB) robust einlesen */
export function readGarage(coins: number, raw: unknown): Garage {
  const g = emptyGarage();
  g.coins = Number.isFinite(coins) && coins > 0 ? Math.floor(coins) : 0;
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const own = o.own && typeof o.own === "object" ? (o.own as Record<string, unknown>) : {};
  for (const id of CAR_IDS) {
    const list = own[id];
    if (Array.isArray(list)) g.own[id] = list.filter((c): c is string => typeof c === "string" && paintPrice(id, c) !== null);
  }
  if (Array.isArray(o.neon)) g.neon = CAR_IDS.filter((id) => (o.neon as unknown[]).includes(id));
  return g;
}

/** Preis einer Lackierung für ein Fahrzeug (0 = Grundfarbe), null = gibt es nicht */
export function paintPrice(car: CarId, color: string): number | null {
  if (color === BASE_PAINT[car]) return 0;
  const p = PAINTS.find(([c]) => c === color);
  return p ? p[1] : null;
}

export function ownsPaint(g: Garage | null, car: CarId, color: string): boolean {
  return color === BASE_PAINT[car] || !!g?.own[car]?.includes(color);
}

/** Auswahl für ein Fahrzeug: Grundfarbe zuerst, dann alle anderen Lackierungen */
export function paintChoices(car: CarId): [string, number][] {
  return [[BASE_PAINT[car], 0], ...PAINTS.filter(([c]) => c !== BASE_PAINT[car]).map(([c, p]): [string, number] => [c, p])];
}

/** Kauf prüfen: Fehlertext oder null. `item` = Farbe (#rrggbb) oder "neon". */
export function buyError(g: Garage, car: unknown, item: unknown): string | null {
  if (!isCarId(car)) return "Unbekanntes Fahrzeug";
  if (item === "neon") {
    if (g.neon.includes(car)) return "Hast du schon";
    return g.coins < NEON_PRICE ? `Dir fehlen noch ${NEON_PRICE - g.coins} Münzen` : null;
  }
  if (typeof item !== "string") return "Unbekannte Lackierung";
  const price = paintPrice(car, item);
  if (price === null) return "Unbekannte Lackierung";
  if (ownsPaint(g, car, item)) return "Hast du schon";
  return g.coins < price ? `Dir fehlen noch ${price - g.coins} Münzen` : null;
}

/** Kauf ausführen (nur nach buyError === null) */
export function applyBuy(g: Garage, car: CarId, item: string): Garage {
  if (item === "neon") return { ...g, coins: g.coins - NEON_PRICE, neon: [...g.neon, car] };
  const price = paintPrice(car, item) ?? 0;
  return { ...g, coins: g.coins - price, own: { ...g.own, [car]: [...(g.own[car] ?? []), item] } };
}

// ------------------------------------------------------------------ Fahrt & Punkte

/** Höchsttempo inkl. Boost (m/s) – Obergrenze für die Plausibilitätsprüfung der Strecke */
export const MAX_SPEED = 62;
/** Mehr Bonuspunkte pro Sekunde schafft auch ein perfekter Dauer-Drift nicht */
export const MAX_BONUS_PER_S = 4000;
/** Münzen aus Sternen, Überholen, Sprüngen, On Fire: höchstens so viele pro Sekunde (+ Sockel) */
export const MAX_COINS_PER_S = 1;

/** Gemeldete Fahrt auf das physikalisch Mögliche begrenzen (Schummeln bringt nichts) */
export function clampRun(elapsedMs: number, dist: number, score: number, coins: number): { dist: number; score: number; coins: number } {
  const s = Math.max(0, elapsedMs) / 1000;
  const d = Math.max(0, Math.min(Math.floor(dist), Math.floor(s * MAX_SPEED + 40)));
  const bonus = Math.max(0, Math.min(Math.floor(score) - d, Math.floor(s * MAX_BONUS_PER_S + 1000)));
  const c = Math.max(0, Math.min(Math.floor(coins), Math.floor(s * MAX_COINS_PER_S + 10)));
  return { dist: d, score: d + bonus, coins: c };
}

/** Münzen für eine Fahrt: eingesammelte + 1 pro 100 m */
export function coinsFor(dist: number, bonusCoins: number): number {
  return Math.max(0, Math.floor(bonusCoins)) + Math.floor(Math.max(0, dist) / 100);
}

/** Startwert der Tagesstrecke: an einem Tag für alle gleich */
export function daySeed(day: string): number {
  let h = 2166136261;
  for (const ch of "querbeet:" + day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) & 0x3fffffff;
}

export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const fmt = (n: number): string => Math.round(n).toLocaleString("de-DE");
