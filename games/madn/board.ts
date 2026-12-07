/**
 * „Mensch ärgere dich nicht“ – Brett-Geometrie für 4 oder 6 Arme (rein, ohne DOM).
 *
 * Koordinaten in „Feldern“ (Abstand benachbarter Felder ≈ 1), Mitte = (0, 0), y nach unten.
 *
 * Arm k zeigt in Richtung θₖ = 90° + k · 360°/N (Arm 0 nach unten, weiter im Uhrzeigersinn).
 * Jeder Arm ist drei Felder breit: linke Spur (Versatz −1), Mitte (Ziel), rechte Spur (+1),
 * wobei „+1“ zum nächsten Arm (k+1) zeigt.
 *
 * Laufweg-Abschnitt k (10 Felder, beginnt am Startfeld von Spieler k):
 *   i = 0…3   Arm k, Spur +1, von außen nach innen   (i = 0 → Startfeld)
 *   i = 4     Eckfeld auf der Winkelhalbierenden zwischen Arm k und k+1
 *   i = 5…8   Arm k+1, Spur −1, von innen nach außen
 *   i = 9     Spitze von Arm k+1 (Mitte) = Zieleingang von Spieler k+1
 *
 * Das Eckfeld liegt im Schnittpunkt der beiden Spuren: Abstand rc = 1 / sin(π/N).
 * Die Spuren beginnen dann bei r0 = cot(π/N) + 1. Für N = 4 ergibt das exakt das
 * klassische Kreuzbrett (r0 = 2, Spitzen bei 5), für N = 6 einen Stern (r0 ≈ 2,73).
 * Ziel von Spieler k: Arm k, Mitte, Abstand r0+2 … r0−1 (Platz 0 = vorne).
 * Haus: Raute aus 4 Plätzen auf der Winkelhalbierenden zwischen Arm k und k+1 (neben dem Startfeld).
 */
import { PIECES, SEG, type Arms, type Spot } from "./rules";

export interface Pt {
  x: number;
  y: number;
}

export interface Layout {
  arms: Arms;
  /** Laufweg, Index = globale Feldnummer */
  track: Pt[];
  /** goal[arm][platz] */
  goal: Pt[][];
  /** house[arm][platz] */
  house: Pt[][];
  /** Mitte jedes Burghofs */
  houseCenter: Pt[];
  /** Richtungen der Arme (Einheitsvektoren) */
  armDir: Pt[];
  /** Größter Abstand eines Feldes von der Mitte */
  radius: number;
}

/** Abstand der Haus-Plätze von der Haus-Mitte */
export const HOUSE_SPREAD = 0.64;

const cache = new Map<Arms, Layout>();

export function layout(arms: Arms): Layout {
  const hit = cache.get(arms);
  if (hit) return hit;
  const n = arms;
  const step = (2 * Math.PI) / n;
  const ang = (k: number) => Math.PI / 2 + k * step;
  const dir = (a: number): Pt => ({ x: Math.cos(a), y: Math.sin(a) });
  const r0 = 1 / Math.tan(Math.PI / n) + 1;
  const rc = 1 / Math.sin(Math.PI / n);
  /** Punkt auf Arm k: Abstand d entlang der Achse, Versatz off quer dazu */
  const P = (k: number, d: number, off: number): Pt => {
    const u = dir(ang(k));
    const v = dir(ang(k) + Math.PI / 2);
    return { x: u.x * d + v.x * off, y: u.y * d + v.y * off };
  };

  const track: Pt[] = [];
  const goal: Pt[][] = [];
  const house: Pt[][] = [];
  const houseCenter: Pt[] = [];
  const armDir: Pt[] = [];
  const houseR = n === 4 ? 5.4 : 5.5;

  for (let k = 0; k < n; k++) {
    const next = (k + 1) % n;
    for (let i = 0; i < 4; i++) track.push(P(k, r0 + 3 - i, 1));
    const c = dir(ang(k) + step / 2);
    track.push({ x: c.x * rc, y: c.y * rc });
    for (let i = 0; i < 4; i++) track.push(P(next, r0 + i, -1));
    track.push(P(next, r0 + 3, 0));

    goal.push(Array.from({ length: PIECES }, (_, s) => P(k, r0 + 2 - s, 0)));
    armDir.push(dir(ang(k)));

    const a = ang(k) + step / 2;
    const e1 = dir(a);
    const e2 = dir(a + Math.PI / 2);
    const center = { x: e1.x * houseR, y: e1.y * houseR };
    houseCenter.push(center);
    const offs: [number, number][] = [
      [-1, 0],
      [0, -1],
      [0, 1],
      [1, 0],
    ];
    house.push(
      offs.map(([a1, a2]) => ({
        x: center.x + (e1.x * a1 + e2.x * a2) * HOUSE_SPREAD,
        y: center.y + (e1.y * a1 + e2.y * a2) * HOUSE_SPREAD,
      })),
    );
  }

  let radius = 0;
  for (const p of [...track, ...goal.flat(), ...house.flat()]) radius = Math.max(radius, Math.hypot(p.x, p.y));
  const out: Layout = { arms, track, goal, house, houseCenter, armDir, radius };
  if (track.length !== n * SEG) throw new Error("Laufweg hat falsche Länge");
  cache.set(arms, out);
  return out;
}

/** Ort (Spot-Schlüssel) → Koordinate */
export function spotPoint(lay: Layout, spot: Spot): Pt {
  const kind = spot[0];
  if (kind === "t") return lay.track[Number(spot.slice(1))] ?? { x: 0, y: 0 };
  const [a, b] = spot.slice(1).split(".").map(Number);
  const list = kind === "g" ? lay.goal : lay.house;
  return list[a]?.[b] ?? { x: 0, y: 0 };
}

/**
 * Welche Arme bekommen n Spieler? Gleichmäßig verteilt, damit sich niemand auf die Füße tritt.
 */
export function armsFor(board: Arms, n: number): number[] {
  if (board === 4) return [[0], [0, 2], [0, 1, 2], [0, 1, 2, 3]][n - 1] ?? [0, 1, 2, 3];
  return [[0], [0, 3], [0, 2, 4], [0, 1, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5]][n - 1] ?? [0, 1, 2, 3, 4, 5];
}

/** Farbe (Index für --fun-1 … --fun-6) eines Arms: klassisch rot, blau, grün, gelb beim 4er-Brett */
export function armColor(board: Arms, arm: number): number {
  return board === 4 ? [1, 5, 4, 3][arm] : arm + 1;
}
