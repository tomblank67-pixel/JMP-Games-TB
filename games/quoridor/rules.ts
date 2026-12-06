/**
 * Quoridor – reine Regeln (kein DOM, keine Cloudflare-APIs, kein Zufall, keine Zeit).
 * Wird vom Server (autoritativ) UND vom Client (Vorschau, sofortiges Feedback) genutzt.
 *
 * Koordinaten:
 *   Felder   x, y ∈ 0..8   (x nach rechts, y nach unten; Sicht von Süden)
 *   Wände    x, y ∈ 0..7   = linke obere Ecke des 2×2-Blocks, den die Wand teilt
 *     "h" (waagerecht): liegt zwischen Zeile y und y+1, über den Spalten x und x+1
 *     "v" (senkrecht):  liegt zwischen Spalte x und x+1, über den Zeilen y und y+1
 */

export const N = 9;
/** Anzahl Wand-Positionen pro Achse */
export const SLOTS = N - 1;

export type Orientation = "h" | "v";

export interface Pos {
  x: number;
  y: number;
}

export interface Wall extends Pos {
  o: Orientation;
}

/** Startseite einer Figur: Süden startet unten und will nach oben usw. */
export type SideId = "S" | "N" | "W" | "E";

/** Sitzordnung im Uhrzeigersinn (Süden → Westen → Norden → Osten). */
export const SIDES_BY_COUNT: Record<number, SideId[]> = {
  2: ["S", "N"],
  3: ["S", "W", "N"],
  4: ["S", "W", "N", "E"],
};

/** Insgesamt 20 Wände, gleichmäßig verteilt. */
export function wallsPerPlayer(count: number): number {
  return count <= 2 ? 10 : count === 3 ? 6 : 5;
}

export function startOf(side: SideId): Pos {
  switch (side) {
    case "S":
      return { x: 4, y: 8 };
    case "N":
      return { x: 4, y: 0 };
    case "W":
      return { x: 0, y: 4 };
    case "E":
      return { x: 8, y: 4 };
  }
}

export function isGoal(side: SideId, p: Pos): boolean {
  switch (side) {
    case "S":
      return p.y === 0;
    case "N":
      return p.y === N - 1;
    case "W":
      return p.x === N - 1;
    case "E":
      return p.x === 0;
  }
}

export function isIntIn(v: unknown, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < max;
}

export const inBoard = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N;

export const wallKey = (w: Wall) => `${w.o}${w.x},${w.y}`;

/** Schnelle Nachschlage-Struktur für Wände (lokal, wird nie gespeichert). */
export type WallSet = Set<string>;

export function wallSet(walls: readonly Wall[]): WallSet {
  return new Set(walls.map(wallKey));
}

const has = (ws: WallSet, o: Orientation, x: number, y: number) => ws.has(`${o}${x},${y}`);

/** Ist der Schritt von (x,y) um (dx,dy) (orthogonal, 1 Feld) durch Rand oder Wand versperrt? */
export function blocked(ws: WallSet, x: number, y: number, dx: number, dy: number): boolean {
  const nx = x + dx;
  const ny = y + dy;
  if (!inBoard(nx, ny)) return true;
  if (dy === 1) return has(ws, "h", x, y) || has(ws, "h", x - 1, y);
  if (dy === -1) return has(ws, "h", x, y - 1) || has(ws, "h", x - 1, y - 1);
  if (dx === 1) return has(ws, "v", x, y) || has(ws, "v", x, y - 1);
  if (dx === -1) return has(ws, "v", x - 1, y) || has(ws, "v", x - 1, y - 1);
  return true;
}

const DIRS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * Kürzester Weg (Anzahl Schritte) von `from` zur Zielreihe von `side` – Figuren werden
 * dabei ignoriert (wie in den offiziellen Regeln). -1 = kein Weg.
 */
export function pathLength(ws: WallSet, from: Pos, side: SideId): number {
  if (isGoal(side, from)) return 0;
  const dist = new Int16Array(N * N).fill(-1);
  const queue = [from.y * N + from.x];
  dist[queue[0]] = 0;
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head];
    const x = c % N;
    const y = (c - x) / N;
    for (const [dx, dy] of DIRS) {
      if (blocked(ws, x, y, dx, dy)) continue;
      const n = (y + dy) * N + (x + dx);
      if (dist[n] !== -1) continue;
      dist[n] = dist[c] + 1;
      if (isGoal(side, { x: x + dx, y: y + dy })) return dist[n];
      queue.push(n);
    }
  }
  return -1;
}

/** Reine Geometrie einer Wand: im Feld, nicht überlappend, nicht kreuzend. */
export function wallGeometryError(walls: readonly Wall[] | WallSet, w: Wall): string | null {
  if (!isIntIn(w.x, SLOTS) || !isIntIn(w.y, SLOTS)) return "Wand liegt außerhalb";
  if (w.o !== "h" && w.o !== "v") return "Ungültige Ausrichtung";
  const ws = walls instanceof Set ? walls : wallSet(walls);
  if (has(ws, "h", w.x, w.y) || has(ws, "v", w.x, w.y)) {
    return has(ws, w.o, w.x, w.y) ? "Da liegt schon eine Wand" : "Wände dürfen sich nicht kreuzen";
  }
  if (w.o === "h" && (has(ws, "h", w.x - 1, w.y) || has(ws, "h", w.x + 1, w.y))) return "Überlappt eine andere Wand";
  if (w.o === "v" && (has(ws, "v", w.x, w.y - 1) || has(ws, "v", w.x, w.y + 1))) return "Überlappt eine andere Wand";
  return null;
}

export interface Runner {
  pos: Pos;
  side: SideId;
}

/**
 * Vollständige Prüfung einer Wandplatzierung inkl. Pfad-Regel (BFS):
 * Jede noch aktive Figur muss danach weiterhin ihre Zielreihe erreichen können.
 */
export function wallError(walls: readonly Wall[], runners: readonly Runner[], w: Wall): string | null {
  const ws = wallSet(walls);
  const geo = wallGeometryError(ws, w);
  if (geo) return geo;
  ws.add(wallKey(w));
  for (const r of runners) {
    if (pathLength(ws, r.pos, r.side) < 0) return "Die Wand würde einen Weg komplett versperren";
  }
  return null;
}

export interface Target extends Pos {
  /** "step" = normaler Schritt, "jump" = gerader Sprung, "diag" = seitlich am Gegner vorbei */
  kind: "step" | "jump" | "diag";
}

/**
 * Alle erlaubten Zielfelder der Figur auf `me` (inkl. Sprungregeln).
 * `others` = Positionen aller anderen Figuren auf dem Brett.
 */
export function pawnTargets(ws: WallSet, me: Pos, others: readonly Pos[]): Target[] {
  const occupied = (x: number, y: number) => others.some((o) => o.x === x && o.y === y);
  const out: Target[] = [];
  const add = (t: Target) => {
    if (t.x === me.x && t.y === me.y) return;
    if (!out.some((o) => o.x === t.x && o.y === t.y)) out.push(t);
  };
  for (const [dx, dy] of DIRS) {
    if (blocked(ws, me.x, me.y, dx, dy)) continue;
    const nx = me.x + dx;
    const ny = me.y + dy;
    if (!occupied(nx, ny)) {
      add({ x: nx, y: ny, kind: "step" });
      continue;
    }
    // Gegner steht direkt davor → gerade darüber springen, wenn frei
    if (!blocked(ws, nx, ny, dx, dy) && !occupied(nx + dx, ny + dy)) {
      add({ x: nx + dx, y: ny + dy, kind: "jump" });
      continue;
    }
    // Hinter dem Gegner Wand/Rand/Figur → schräg links oder rechts neben ihn
    for (const [px, py] of [
      [dy, dx],
      [-dy, -dx],
    ] as const) {
      if (blocked(ws, nx, ny, px, py)) continue;
      if (occupied(nx + px, ny + py)) continue;
      add({ x: nx + px, y: ny + py, kind: "diag" });
    }
  }
  return out;
}
