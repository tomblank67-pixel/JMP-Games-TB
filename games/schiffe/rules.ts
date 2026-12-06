/**
 * Schiffe versenken – gemeinsame, REINE Regel-Helfer (Geometrie, Flotte, Konstanten).
 *
 * Wird vom Server (server.ts) UND von der UI (client.ts) importiert, damit die
 * Vorschau beim Platzieren exakt dieselben Regeln zeigt, die der Server prüft.
 * Enthält bewusst KEINEN Zustand und keine Geheimnisse – nur Funktionen und Konstanten.
 * (Die Entscheidung trifft immer der Server; der Client nutzt das nur für die Anzeige.)
 */

/** Kantenlänge des Spielfelds (10 × 10, Spalten A–J, Zeilen 1–10). */
export const SIZE = 10;

export interface ShipSpec {
  id: string;
  name: string;
  size: number;
}

/** Standardflotte. Für Varianten einfach diese Liste ändern. */
export const FLEET: ShipSpec[] = [
  { id: "traeger", name: "Flugzeugträger", size: 5 },
  { id: "schlachtschiff", name: "Schlachtschiff", size: 4 },
  { id: "kreuzer", name: "Kreuzer", size: 3 },
  { id: "uboot", name: "U-Boot", size: 3 },
  { id: "zerstoerer", name: "Zerstörer", size: 2 },
];

export const RULES = {
  /** Dürfen sich Schiffe berühren (auch diagonal)? Klassisch deutsch: nein. */
  allowTouching: false,
  /** Wer trifft, darf nochmal schießen? (Variante; Standard: strikt abwechselnd) */
  extraShotOnHit: false,
  /** Zug-Timer: Danach darf der Gegner den Zug übernehmen. */
  turnLimitMs: 90_000,
};

export type Orientation = "h" | "v";

/** Ein platziertes Schiff: (x, y) = Bug (oben bzw. links), o = Ausrichtung. */
export interface PlacedShip {
  id: string;
  x: number;
  y: number;
  o: Orientation;
}

export const COLS = "ABCDEFGHIJ";

/** Feldindex 0…99 → „B7“ */
export function coord(cell: number): string {
  return `${COLS[cell % SIZE]}${Math.floor(cell / SIZE) + 1}`;
}

export function shipSpec(id: string): ShipSpec | undefined {
  return FLEET.find((s) => s.id === id);
}

/** Alle Felder eines Schiffs; `null`, wenn es über den Rand ragt oder unbekannt ist. */
export function cellsOf(ship: PlacedShip): number[] | null {
  const spec = shipSpec(ship.id);
  if (!spec) return null;
  const cells: number[] = [];
  for (let k = 0; k < spec.size; k++) {
    const x = ship.x + (ship.o === "h" ? k : 0);
    const y = ship.y + (ship.o === "v" ? k : 0);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return null;
    cells.push(y * SIZE + x);
  }
  return cells;
}

/** Felder, die ein Schiff „blockiert“ (inkl. Nachbarn, wenn Berühren verboten ist). */
function blockedBy(ship: PlacedShip): Set<number> {
  const out = new Set<number>();
  for (const c of cellsOf(ship) ?? []) {
    if (RULES.allowTouching) {
      out.add(c);
      continue;
    }
    const cx = c % SIZE;
    const cy = Math.floor(c / SIZE);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) out.add(y * SIZE + x);
      }
  }
  return out;
}

/**
 * Darf `ship` zu den übrigen Schiffen `others` gestellt werden?
 * Ein Schiff mit gleicher ID in `others` wird ignoriert (= Verschieben).
 * Rückgabe: Fehlertext oder null.
 */
export function placementError(others: PlacedShip[], ship: PlacedShip): string | null {
  const cells = cellsOf(ship);
  if (!cells) return "Das Schiff ragt über den Rand";
  for (const other of others) {
    if (other.id === ship.id) continue;
    const blocked = blockedBy(other);
    if (cells.some((c) => blocked.has(c))) {
      return RULES.allowTouching ? "Dort liegt schon ein Schiff" : "Schiffe dürfen sich nicht berühren";
    }
  }
  return null;
}

/** Ist die Flotte vollständig und regelkonform aufgestellt? */
export function fleetComplete(ships: PlacedShip[]): boolean {
  if (ships.length !== FLEET.length) return false;
  if (!FLEET.every((spec) => ships.some((s) => s.id === spec.id))) return false;
  return ships.every((s, i) => placementError(ships.slice(0, i), s) === null);
}

/** Welche Schiffe sind durch die gegebenen Treffer-Felder komplett versenkt? */
export function sunkIds(ships: PlacedShip[], hitCells: Set<number>): Set<string> {
  const out = new Set<string>();
  for (const s of ships) {
    const cells = cellsOf(s);
    if (cells && cells.every((c) => hitCells.has(c))) out.add(s.id);
  }
  return out;
}

/** Ganzzahl in [0, max) */
export function isIntIn(v: unknown, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < max;
}
