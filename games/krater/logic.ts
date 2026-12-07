/**
 * KRATERKRAWALL – reine Spielphysik (Gelände, Karten, Waffen, Flugbahnen, Fahren, Bot-Zielen).
 *
 * Wird vom Server (Berechnung) UND vom Client (Animation, Krater live zeigen, Fahr-Vorschau)
 * genutzt. Deshalb: kein DOM, keine Cloudflare-APIs, kein Zufall (nur übergebene
 * Zufallsfunktion), keine Zeit.
 *
 * Koordinaten: x nach rechts (0…WORLD_W), y nach OBEN (0 = Boden der Welt).
 * Gelände = Höhenkarte: `terrain[i]` ist die Geländehöhe der Spalte i
 * (Spaltenbreite COL_W). Keine Höhlen/Überhänge – Erde „rutscht“ immer nach.
 */

// ------------------------------------------------------------------ Welt

export const WORLD_W = 1000;
export const WORLD_H = 600;
export const COL_W = 2;
export const COLS = WORLD_W / COL_W;
/** Höchste erlaubte Geländehöhe (Platz für Flugbahnen darüber) */
export const MAX_GROUND = WORLD_H - 60;

export const TANK_W = 26;
export const TANK_H = 12;
/** Trefferradius eines Panzers (um seinen Mittelpunkt) */
export const TANK_R = 13;
export const MAX_HP = 100;

/** Schwerkraft in Einheiten/s² */
export const GRAVITY = 300;
/** Schusskraft 100 ⇒ Startgeschwindigkeit */
export const POWER_SCALE = 6.6;
/** Wind ±10 ⇒ seitliche Beschleunigung */
export const WIND_SCALE = 5;
export const MAX_WIND = 10;

/**
 * Fahren: Der Panzer „klebt“ am Boden und fährt jede Wand hoch und runter.
 * Treibstoff = Weglänge entlang der Oberfläche (steil = teuer).
 */
export const FUEL_PER_TURN = 150;
/** Fahrgeschwindigkeit entlang der Oberfläche (Einheiten/s) – nur für die Anzeige */
export const DRIVE_SPEED = 85;
/** Jetpack: maximale Flugweite (waagerecht) */
export const JETPACK_RANGE = 260;
/** So nah muss ein Panzer an eine Kiste, um sie aufzusammeln */
export const CRATE_REACH = 18;

/** Simulations-Schritt und Abstand der aufgezeichneten Bahnpunkte */
const SIM_DT = 1 / 120;
export const PATH_DT = 1 / 30;
const PATH_EVERY = Math.round(PATH_DT / SIM_DT);
const MAX_FLIGHT_S = 12;

// ------------------------------------------------------------------ Waffen & Items

export type WeaponId =
  | "erbse"
  | "dreier"
  | "erdklumpen"
  | "brummer"
  | "konfetti"
  | "laser"
  | "rakete"
  | "bagger"
  | "napalm"
  | "huepfball"
  | "atombombe";
export type ItemId = "schild" | "heilung" | "teleport" | "jetpack" | "doppelschuss";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  icon: string;
  /** Kurzbeschreibung für die Auswahl */
  desc: string;
  /** Explosionsradius */
  radius: number;
  /** Schaden im Zentrum */
  damage: number;
  /** Schwerkraft-Faktor (Rakete fliegt flacher) */
  grav: number;
  /** Wind-Faktor */
  windK: number;
}

export const WEAPONS: WeaponDef[] = [
  { id: "erbse", name: "Knallerbse", icon: "🟢", desc: "Der Klassiker. Unbegrenzt.", radius: 30, damage: 35, grav: 1, windK: 1 },
  { id: "dreier", name: "Dreierpack", icon: "🔱", desc: "Drei Geschosse im Fächer.", radius: 24, damage: 22, grav: 1, windK: 1 },
  { id: "erdklumpen", name: "Erdklumpen", icon: "🟫", desc: "Baut einen Hügel statt eines Kraters.", radius: 50, damage: 0, grav: 1, windK: 1 },
  { id: "brummer", name: "Dicker Brummer", icon: "💣", desc: "Großer Rums, großer Krater.", radius: 55, damage: 50, grav: 1, windK: 1 },
  { id: "konfetti", name: "Konfettibombe", icon: "🎉", desc: "Platzt am höchsten Punkt in 5 Teile.", radius: 22, damage: 20, grav: 1, windK: 1 },
  { id: "laser", name: "Laser", icon: "🔦", desc: "Schnurgerade, durch alles durch.", radius: 0, damage: 30, grav: 0, windK: 0 },
  { id: "rakete", name: "Rakete", icon: "🚀", desc: "Fliegt flach und schnell, kaum Wind.", radius: 34, damage: 45, grav: 0.35, windK: 0.4 },
  { id: "bagger", name: "Bagger", icon: "⛏️", desc: "Bohrt ein tiefes Loch – Gegner plumpsen rein.", radius: 18, damage: 15, grav: 1, windK: 1 },
  { id: "napalm", name: "Napalm", icon: "🔥", desc: "Feuer läuft den Boden entlang.", radius: 16, damage: 12, grav: 1, windK: 1 },
  { id: "huepfball", name: "Hüpfball", icon: "🏀", desc: "Springt dreimal, dann knallt’s.", radius: 32, damage: 38, grav: 1, windK: 1 },
  { id: "atombombe", name: "Atombombe", icon: "☢️", desc: "Riesig. Selten. Lauf!", radius: 110, damage: 85, grav: 1, windK: 1 },
];

export interface ItemDef {
  id: ItemId;
  name: string;
  icon: string;
  desc: string;
}

export const ITEMS: ItemDef[] = [
  { id: "schild", name: "Schild", icon: "🛡️", desc: "Schluckt die nächsten 50 Schaden." },
  { id: "heilung", name: "Heilung", icon: "🩹", desc: "+35 Lebenspunkte." },
  { id: "teleport", name: "Teleport", icon: "✨", desc: "Tippe auf die Karte – zack, da bist du." },
  { id: "jetpack", name: "Jetpack", icon: "🎒", desc: "Flieg ein Stück weit – tippe aufs Ziel." },
  { id: "doppelschuss", name: "Doppelschuss", icon: "✌️", desc: "Diesen Zug zweimal schießen." },
];

export const SHIELD_HP = 50;
export const HEAL_HP = 35;

export const WEAPON_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w])) as Record<WeaponId, WeaponDef>;
export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<ItemId, ItemDef>;

/** Startausrüstung – bewusst klein, der Rest liegt in Kisten. -1 = unbegrenzt */
export const START_AMMO: Partial<Record<WeaponId, number>> = { erbse: -1, dreier: 2, erdklumpen: 1 };
export const START_ITEMS: Partial<Record<ItemId, number>> = { heilung: 1 };

/** Was in Kisten stecken kann (Gewicht = Häufigkeit, n = Anzahl) */
export const LOOT: { kind: "weapon" | "item"; id: WeaponId | ItemId; weight: number; n: number }[] = [
  { kind: "weapon", id: "rakete", weight: 14, n: 2 },
  { kind: "weapon", id: "brummer", weight: 12, n: 2 },
  { kind: "weapon", id: "huepfball", weight: 11, n: 2 },
  { kind: "weapon", id: "napalm", weight: 10, n: 2 },
  { kind: "weapon", id: "konfetti", weight: 9, n: 2 },
  { kind: "weapon", id: "bagger", weight: 8, n: 2 },
  { kind: "weapon", id: "laser", weight: 7, n: 1 },
  { kind: "weapon", id: "dreier", weight: 7, n: 2 },
  { kind: "weapon", id: "erdklumpen", weight: 5, n: 2 },
  { kind: "weapon", id: "atombombe", weight: 3, n: 1 },
  { kind: "item", id: "schild", weight: 8, n: 1 },
  { kind: "item", id: "heilung", weight: 8, n: 1 },
  { kind: "item", id: "teleport", weight: 6, n: 1 },
  { kind: "item", id: "jetpack", weight: 7, n: 1 },
  { kind: "item", id: "doppelschuss", weight: 6, n: 1 },
];

export function rollLoot(rand: () => number): (typeof LOOT)[number] {
  const total = LOOT.reduce((s, l) => s + l.weight, 0);
  let r = rand() * total;
  for (const l of LOOT) {
    r -= l.weight;
    if (r < 0) return l;
  }
  return LOOT[0];
}

// ------------------------------------------------------------------ Gelände

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Geländehöhe an Position x (linear zwischen den Spalten). */
export function groundAt(terrain: number[], x: number): number {
  const f = clamp(x / COL_W - 0.5, 0, COLS - 1);
  const i = Math.floor(f);
  const j = Math.min(i + 1, COLS - 1);
  const t = f - i;
  return terrain[i] * (1 - t) + terrain[j] * t;
}

/** Neigung des Bodens unter einem Panzer (Bogenmaß, + = bergauf nach rechts). */
export function slopeAt(terrain: number[], x: number): number {
  return Math.atan2(groundAt(terrain, x + 9) - groundAt(terrain, x - 9), 18);
}

/** Höhe auf eine Nachkommastelle runden (kleinere Snapshots). */
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Krater: Kreis ausstanzen – Erde darüber rutscht nach. Ändert `terrain` direkt. */
export function digCrater(terrain: number[], cx: number, cy: number, r: number): void {
  const i0 = Math.max(0, Math.floor((cx - r) / COL_W));
  const i1 = Math.min(COLS - 1, Math.ceil((cx + r) / COL_W));
  for (let i = i0; i <= i1; i++) {
    const dx = (i + 0.5) * COL_W - cx;
    if (Math.abs(dx) >= r) continue;
    const half = Math.sqrt(r * r - dx * dx);
    const top = cy + half;
    const bottom = Math.max(0, cy - half);
    const h = terrain[i];
    const removed = Math.max(0, Math.min(h, top) - bottom);
    terrain[i] = r1(Math.max(0, h - removed));
  }
}

/** Erdhügel: Kreis voll Erde – fällt auf den Boden. Ändert `terrain` direkt. */
export function addDirt(terrain: number[], cx: number, cy: number, r: number): void {
  const i0 = Math.max(0, Math.floor((cx - r) / COL_W));
  const i1 = Math.min(COLS - 1, Math.ceil((cx + r) / COL_W));
  for (let i = i0; i <= i1; i++) {
    const dx = (i + 0.5) * COL_W - cx;
    if (Math.abs(dx) >= r) continue;
    const half = Math.sqrt(r * r - dx * dx);
    const top = cy + half;
    const bottom = cy - half;
    const h = terrain[i];
    const added = Math.max(0, top - Math.max(bottom, h));
    terrain[i] = r1(Math.min(MAX_GROUND, h + added));
  }
}

// ------------------------------------------------------------------ Karten

export type MapId = "huegel" | "gebirge" | "flach" | "kessel" | "inseln" | "graben" | "burgen" | "berg";

export interface MapDef {
  id: MapId;
  name: string;
  icon: string;
  desc: string;
  /** Für Team-Spiele gebaut (zwei Seiten) */
  team: boolean;
}

export const MAPS: MapDef[] = [
  { id: "huegel", name: "Hügelland", icon: "🌄", desc: "Sanfte Hügel – der Klassiker.", team: false },
  { id: "flach", name: "Flachland", icon: "🌾", desc: "Kaum Deckung. Gut zum Üben.", team: false },
  { id: "gebirge", name: "Gebirge", icon: "🏔️", desc: "Steile Gipfel, tiefe Täler.", team: false },
  { id: "kessel", name: "Kessel", icon: "🥣", desc: "Alle unten im Tal – hohe Ränder.", team: false },
  { id: "inseln", name: "Inselreich", icon: "🏝️", desc: "Plateaus mit tiefen Schluchten.", team: false },
  { id: "graben", name: "Großer Graben", icon: "🏞️", desc: "Zwei Hochebenen, ein Abgrund. Für Teams.", team: true },
  { id: "burgen", name: "Burgen", icon: "🏰", desc: "Jede Seite hat eine Burg mit Mauer. Für Teams.", team: true },
  { id: "berg", name: "Der Berg", icon: "⛰️", desc: "Ein Riesenberg in der Mitte. Für Teams.", team: true },
];
export const MAP_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m])) as Record<MapId, MapDef>;

export interface GeneratedMap {
  terrain: number[];
  /** Erlaubte Startbereiche [von, bis] je Seite (Team 0 links, Team 1 rechts) */
  sides: [[number, number], [number, number]];
}

/** Sinuswellen-Summe für Details */
function waves(rand: () => number, spec: [number, number, number, number][]): (u: number) => number {
  const ws = spec.map(([a0, a1, f0, f1]) => ({
    amp: a0 + rand() * (a1 - a0),
    freq: f0 + rand() * (f1 - f0),
    phase: rand() * Math.PI * 2,
  }));
  return (u) => ws.reduce((s, w) => s + w.amp * Math.sin(u * w.freq * Math.PI * 2 + w.phase), 0);
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Gelände für eine Karte erzeugen (`rand` liefert Zahlen in [0,1)). */
export function generateMap(id: MapId, rand: () => number): GeneratedMap {
  const terrain: number[] = new Array(COLS);
  const sides: GeneratedMap["sides"] = [
    [40, WORLD_W * 0.42],
    [WORLD_W * 0.58, WORLD_W - 40],
  ];
  let f: (u: number) => number;
  switch (id) {
    case "flach": {
      const base = 110 + rand() * 50;
      const w = waves(rand, [
        [8, 18, 1, 2],
        [3, 7, 5, 9],
      ]);
      f = (u) => base + w(u);
      break;
    }
    case "gebirge": {
      const base = 150 + rand() * 40;
      const w = waves(rand, [
        [20, 40, 1, 2],
        [6, 12, 8, 12],
      ]);
      const peaks = 3 + Math.floor(rand() * 2);
      const phase = rand();
      f = (u) => {
        // „Grate“: spitze Gipfel und steile Flanken
        const ridge = 1 - Math.abs(Math.cos((u + phase) * peaks * Math.PI));
        return base + ridge * ridge * 270 + w(u);
      };
      break;
    }
    case "kessel": {
      const w = waves(rand, [
        [10, 25, 2, 4],
        [3, 8, 9, 14],
      ]);
      f = (u) => 70 + 360 * Math.pow(Math.abs(2 * u - 1), 3.2) + w(u);
      break;
    }
    case "inseln": {
      const n = 4 + Math.floor(rand() * 2);
      const isl = Array.from({ length: n }, (_, i) => ({
        c: (i + 0.5) / n + (rand() - 0.5) * 0.04,
        w: (0.55 + rand() * 0.2) / n / 2,
        h: 200 + rand() * 120,
      }));
      const w = waves(rand, [
        [5, 12, 6, 10],
        [2, 5, 15, 25],
      ]);
      f = (u) => {
        let v = 25;
        for (const s of isl) {
          const d = Math.abs(u - s.c);
          v = Math.max(v, s.h * (1 - smooth(s.w * 0.75, s.w, d)));
        }
        return v + (v > 40 ? w(u) : 0);
      };
      break;
    }
    case "graben": {
      const h = 290 + rand() * 50;
      const half = 0.09 + rand() * 0.03;
      const w = waves(rand, [
        [8, 18, 2, 4],
        [3, 6, 10, 16],
      ]);
      f = (u) => {
        const d = Math.abs(u - 0.5);
        return 35 + (h - 35) * smooth(half, half + 0.035, d) + w(u);
      };
      sides[0] = [40, WORLD_W * (0.5 - half - 0.08)];
      sides[1] = [WORLD_W * (0.5 + half + 0.08), WORLD_W - 40];
      break;
    }
    case "burgen": {
      const ground = 110 + rand() * 30;
      const w = waves(rand, [
        [6, 14, 2, 4],
        [2, 5, 9, 14],
      ]);
      f = (u) => {
        const x = u * WORLD_W;
        const d = Math.min(x, WORLD_W - x); // Abstand zum eigenen Rand
        let v = ground + w(u);
        // Burghof (erhöht) …
        if (d < 230) v = Math.max(v, ground + 90);
        // … mit hoher Mauer zur Mitte hin und Zinnen
        if (d >= 236 && d < 262) {
          const zinne = Math.floor((d - 236) / 6.5) % 2 === 0 ? 22 : 0;
          v = ground + 230 + zinne;
        } else if (d >= 230 && d < 236) v = ground + 90 + ((d - 230) / 6) * 140;
        return v;
      };
      sides[0] = [40, 200];
      sides[1] = [WORLD_W - 200, WORLD_W - 40];
      break;
    }
    case "berg": {
      const w = waves(rand, [
        [10, 20, 2, 3],
        [4, 9, 8, 13],
      ]);
      const peak = 430 + rand() * 40;
      f = (u) => {
        const d = Math.abs(u - 0.5);
        return 90 + (peak - 90) * Math.pow(1 - smooth(0, 0.3, d), 1.6) + w(u);
      };
      sides[0] = [40, WORLD_W * 0.27];
      sides[1] = [WORLD_W * 0.73, WORLD_W - 40];
      break;
    }
    case "huegel":
    default: {
      const base = 160 + rand() * 120;
      const w = waves(rand, [
        [60, 120, 1, 2.5],
        [25, 60, 3, 6],
        [6, 16, 9, 17],
      ]);
      f = (u) => base + w(u);
      break;
    }
  }
  for (let i = 0; i < COLS; i++) terrain[i] = r1(clamp(f((i + 0.5) / COLS), 20, MAX_GROUND - 70));
  return { terrain, sides };
}

/** Boden unter einem Startplatz sanft einebnen (innen flach, außen weich auslaufend). */
export function flattenAt(terrain: number[], x: number): number {
  const flat = r1(groundAt(terrain, x));
  for (let c = 0; c < terrain.length; c++) {
    const d = Math.abs((c + 0.5) * COL_W - x);
    if (d >= TANK_W * 1.8) continue;
    const k = d <= TANK_W * 0.7 ? 1 : 1 - (d - TANK_W * 0.7) / (TANK_W * 1.1);
    terrain[c] = r1(flat * k + terrain[c] * (1 - k));
  }
  return flat;
}

// ------------------------------------------------------------------ Fahren

/**
 * Weglänge entlang der Oberfläche von x0 nach x1 (in 0,5er-Schritten).
 * So kosten steile Wände viel Treibstoff, flaches Land wenig.
 */
export function pathLen(terrain: number[], x0: number, x1: number): number {
  const dir = x1 >= x0 ? 1 : -1;
  const dist = Math.abs(x1 - x0);
  let len = 0;
  let x = x0;
  let h = groundAt(terrain, x);
  for (let d = 0; d < dist; d += 0.5) {
    const step = Math.min(0.5, dist - d);
    const nx = x + dir * step;
    const nh = groundAt(terrain, nx);
    len += Math.hypot(step, nh - h);
    x = nx;
    h = nh;
  }
  return len;
}

export const MIN_X = TANK_W / 2;
export const MAX_X = WORLD_W - TANK_W / 2;

/**
 * Fahren: Strecke `budget` entlang der Oberfläche in Richtung `dir` – klebt am Boden,
 * auch an senkrechten Wänden. Stoppt am Weltrand. Liefert neue x-Position und den Verbrauch.
 */
export function driveAlong(terrain: number[], x: number, dir: -1 | 1, budget: number): { x: number; used: number } {
  let used = 0;
  let cur = x;
  let h = groundAt(terrain, cur);
  while (used < budget) {
    const nx = clamp(cur + dir * 0.5, MIN_X, MAX_X);
    if (nx === cur) break;
    const nh = groundAt(terrain, nx);
    const cost = Math.hypot(nx - cur, nh - h);
    if (used + cost > budget) {
      // Rest anteilig fahren
      const k = (budget - used) / cost;
      cur += (nx - cur) * k;
      used = budget;
      break;
    }
    used += cost;
    cur = nx;
    h = nh;
  }
  return { x: Math.round(cur * 10) / 10, used };
}

// ------------------------------------------------------------------ Schuss-Simulation

/** Panzer, wie die Simulation ihn braucht. */
export interface SimTank {
  id: string;
  x: number;
  /** Bodenhöhe unter dem Panzer (Unterkante) */
  y: number;
  alive: boolean;
}

/** Mittelpunkt eines Panzers (für Treffer und Schaden). */
export function tankCenterY(t: { y: number }): number {
  return t.y + TANK_H / 2;
}

/** Eine Flugbahn: Punkte (x,y abwechselnd) im Abstand PATH_DT ab Zeit t0. */
export interface Track {
  t0: number;
  pts: number[];
}

export interface Hit {
  id: string;
  dmg: number;
}

/** Ein Ereignis während des Schusses (zeitlich sortiert). */
export type ShotEvent =
  | { t: number; type: "boom"; x: number; y: number; r: number; dirt: boolean; hits: Hit[] }
  | { t: number; type: "laser"; x1: number; y1: number; x2: number; y2: number; hits: Hit[] }
  | { t: number; type: "fire"; x: number; y: number; hits: Hit[] }
  | { t: number; type: "bounce"; x: number; y: number; hits: Hit[] };

export interface ShotResult {
  tracks: Track[];
  events: ShotEvent[];
  /** Gesamtdauer der Animation in Sekunden */
  duration: number;
}

export interface ShotInput {
  shooter: string;
  weapon: WeaponId;
  /** Grad, 0 = rechts, 90 = hoch, 180 = links */
  angle: number;
  /** 0…100 */
  power: number;
  wind: number;
}

/** Mündung des Rohrs (Startpunkt der Geschosse). */
export function muzzle(t: { x: number; y: number }, angle: number): { x: number; y: number } {
  const a = (angle * Math.PI) / 180;
  return { x: t.x + Math.cos(a) * 16, y: tankCenterY(t) + 2 + Math.sin(a) * 16 };
}

/** Schaden einer Explosion an allen Panzern in Reichweite. */
function blastHits(tanks: SimTank[], x: number, y: number, r: number, damage: number): Hit[] {
  const hits: Hit[] = [];
  if (damage <= 0) return hits;
  for (const tank of tanks) {
    if (!tank.alive) continue;
    const d = Math.hypot(tank.x - x, tankCenterY(tank) - y);
    const reach = r + TANK_R;
    if (d >= reach) continue;
    const dmg = Math.round(damage * (1 - (d / reach) * 0.7));
    if (dmg > 0) hits.push({ id: tank.id, dmg });
  }
  return hits;
}

/**
 * Schuss komplett berechnen. Verändert `terrain` (Krater/Hügel) direkt.
 * Liefert Bahnen und Ereignisse inkl. Schaden (vor Schild) pro Treffer.
 * Panzerpositionen werden NICHT verändert – das macht der Aufrufer (settle).
 */
export function simulateShot(terrain: number[], tanks: SimTank[], input: ShotInput): ShotResult {
  const shooter = tanks.find((t) => t.id === input.shooter)!;
  const weapon = WEAPON_BY_ID[input.weapon];
  const tracks: Track[] = [];
  const events: ShotEvent[] = [];
  const start = muzzle(shooter, input.angle);
  const speed = input.power * POWER_SCALE;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const R = (v: number) => Math.round(v);

  /** Explosion an (x,y): Gelände ändern, Schaden berechnen. */
  const boom = (t: number, x: number, y: number, r: number, damage: number, dirt = false) => {
    const hits = blastHits(tanks, x, y, r, damage);
    if (dirt) addDirt(terrain, x, y, r);
    else digCrater(terrain, x, y, r);
    events.push({ t, type: "boom", x: R(x), y: R(y), r, dirt, hits });
  };

  /** Was beim Aufschlag passiert (je nach Waffe). */
  const impact = (t: number, x: number, y: number) => {
    switch (weapon.id) {
      case "erdklumpen":
        return boom(t, x, y, weapon.radius, 0, true);
      case "bagger": {
        // Erst ein kleiner Rums, dann bohrt er sich nach unten
        boom(t, x, y, weapon.radius, weapon.damage);
        for (let k = 1; k <= 6; k++) {
          const yy = y - k * 17;
          if (yy < 4) break;
          boom(t + k * 0.13, x, yy, k === 6 ? 24 : 15, k === 6 ? 28 : 0);
        }
        return;
      }
      case "napalm": {
        boom(t, x, y, weapon.radius, weapon.damage);
        // Flammen laufen nach beiden Seiten den Boden entlang
        for (let k = 1; k <= 5; k++) {
          for (const dir of [-1, 1]) {
            const fx = x + dir * k * 13;
            if (fx < 0 || fx > WORLD_W) continue;
            const fy = groundAt(terrain, fx);
            const hits: Hit[] = [];
            for (const tank of tanks) {
              if (!tank.alive) continue;
              if (Math.abs(tank.x - fx) < 15 && Math.abs(tank.y - fy) < 22) hits.push({ id: tank.id, dmg: 7 });
            }
            digCrater(terrain, fx, fy, 5);
            events.push({ t: t + 0.08 + k * 0.11, type: "fire", x: R(fx), y: R(fy), hits });
          }
        }
        return;
      }
      default:
        return boom(t, x, y, weapon.radius, weapon.damage);
    }
  };

  /**
   * Ein Geschoss fliegen lassen. `onApex` → am höchsten Punkt aufrufen (Konfetti) statt
   * weiterzufliegen. `bounces` → so oft vom Boden abprallen (Hüpfball).
   */
  const fly = (
    t0: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    opts: { onApex?: (t: number, x: number, y: number, vx: number) => void; bounces?: number } = {},
  ) => {
    const pts = [R(x), R(y)];
    tracks.push({ t0, pts });
    const ax = input.wind * WIND_SCALE * weapon.windK;
    const g = GRAVITY * weapon.grav;
    let bounces = opts.bounces ?? 0;
    let t = 0;
    let step = 0;
    let lastBounce = -1;
    while (t < MAX_FLIGHT_S) {
      const prevVy = vy;
      vx += ax * SIM_DT;
      vy -= g * SIM_DT;
      x += vx * SIM_DT;
      y += vy * SIM_DT;
      t += SIM_DT;
      step++;
      if (step % PATH_EVERY === 0) pts.push(R(x), R(y));

      if (x < -50 || x > WORLD_W + 50) return; // seitlich aus der Welt
      if (opts.onApex && prevVy > 0 && vy <= 0) {
        pts.push(R(x), R(y));
        opts.onApex(t0 + t, x, y, vx);
        return;
      }
      // Panzer getroffen? (Schütze ist kurz nach dem Abschuss geschützt)
      for (const tank of tanks) {
        if (!tank.alive) continue;
        if (tank.id === input.shooter && t0 === 0 && t < 0.25) continue;
        if (Math.hypot(tank.x - x, tankCenterY(tank) - y) < TANK_R) {
          pts.push(R(x), R(y));
          impact(t0 + t, x, y);
          return;
        }
      }
      // Boden getroffen?
      const inside = x >= 0 && x <= WORLD_W;
      const gy = inside ? groundAt(terrain, x) : 0;
      if (y <= 0 || (inside && y <= gy)) {
        if (bounces > 0 && inside && t - lastBounce > 0.05) {
          // Abprallen an der Oberfläche (Normale aus der Steigung)
          const slope = (groundAt(terrain, x + 2) - groundAt(terrain, x - 2)) / 4;
          const nl = Math.hypot(slope, 1);
          const nx = -slope / nl;
          const ny = 1 / nl;
          const dot = vx * nx + vy * ny;
          vx = (vx - 2 * dot * nx) * 0.68;
          vy = (vy - 2 * dot * ny) * 0.68;
          y = gy + 1;
          bounces--;
          lastBounce = t;
          pts.push(R(x), R(y));
          events.push({ t: t0 + t, type: "bounce", x: R(x), y: R(y), hits: [] });
          if (Math.hypot(vx, vy) > 45) continue;
        }
        y = Math.max(0, Math.min(y, inside ? gy : y));
        pts.push(R(x), R(y));
        impact(t0 + t, x, y);
        return;
      }
    }
  };

  const launch = (deg: number, extra: Parameters<typeof fly>[5] = {}) =>
    fly(0, start.x, start.y, Math.cos(rad(deg)) * speed, Math.sin(rad(deg)) * speed, extra);

  switch (weapon.id) {
    case "dreier":
      for (const d of [-6, 0, 6]) launch(input.angle + d);
      break;
    case "konfetti":
      launch(input.angle, {
        onApex: (t, x, y, vx) => {
          for (const spread of [-90, -45, 0, 45, 90]) fly(t, x, y, vx + spread, 20);
        },
      });
      break;
    case "huepfball":
      launch(input.angle, { bounces: 3 });
      break;
    case "laser": {
      const dx = Math.cos(rad(input.angle));
      const dy = Math.sin(rad(input.angle));
      // Länge bis zum Weltrand
      let len = 2000;
      if (dx > 1e-6) len = Math.min(len, (WORLD_W - start.x) / dx);
      if (dx < -1e-6) len = Math.min(len, -start.x / dx);
      if (dy > 1e-6) len = Math.min(len, (WORLD_H + 100 - start.y) / dy);
      if (dy < -1e-6) len = Math.min(len, -start.y / dy);
      const hits: Hit[] = [];
      for (const tank of tanks) {
        if (!tank.alive || tank.id === input.shooter) continue;
        // Abstand Panzer-Mittelpunkt zur Strecke
        const px = tank.x - start.x;
        const py = tankCenterY(tank) - start.y;
        const along = px * dx + py * dy;
        if (along < 0 || along > len) continue;
        if (Math.abs(px * dy - py * dx) < TANK_R) hits.push({ id: tank.id, dmg: weapon.damage });
      }
      events.push({
        t: 0.1,
        type: "laser",
        x1: R(start.x),
        y1: R(start.y),
        x2: R(start.x + dx * len),
        y2: R(start.y + dy * len),
        hits,
      });
      break;
    }
    default:
      launch(input.angle);
  }

  events.sort((a, b) => a.t - b.t);
  const trackEnd = tracks.reduce((m, tr) => Math.max(m, tr.t0 + (tr.pts.length / 2 - 1) * PATH_DT), 0);
  const lastEvent = events.reduce((m, e) => Math.max(m, e.t), 0);
  const tail = weapon.id === "laser" ? 1.2 : weapon.id === "atombombe" ? 2.2 : weapon.id === "napalm" ? 1.3 : 0.8;
  const duration = Math.max(trackEnd, lastEvent) + tail;
  return { tracks, events, duration: Math.round(duration * 100) / 100 };
}

/**
 * Zielhilfe: Anfang der Flugbahn OHNE Wind (Punkte x,y abwechselnd, alle PATH_DT).
 * Zeigt nur `fraction` der Flugzeit bis zur Landehöhe des Startpunkts – der Rest bleibt
 * Gefühlssache. Stoppt am Gelände und am Weltrand.
 */
export function previewPath(
  terrain: number[],
  start: { x: number; y: number },
  angle: number,
  power: number,
  weapon: WeaponId = "erbse",
  fraction = 0.4,
): number[] {
  const a = (angle * Math.PI) / 180;
  const g = GRAVITY * Math.max(0.2, WEAPON_BY_ID[weapon].grav);
  let vx = Math.cos(a) * power * POWER_SCALE;
  let vy = Math.sin(a) * power * POWER_SCALE;
  // Flugzeit bis zur Starthöhe (mind. 0,35 s, damit flache Schüsse auch etwas zeigen)
  const flight = Math.max(0.35, (2 * Math.max(vy, 0)) / g);
  const maxT = Math.min(flight * fraction, 1.6);
  let x = start.x;
  let y = start.y;
  const pts = [x, y];
  let t = 0;
  let step = 0;
  while (t < maxT) {
    vy -= g * SIM_DT;
    x += vx * SIM_DT;
    y += vy * SIM_DT;
    t += SIM_DT;
    step++;
    if (x < 0 || x > WORLD_W || y <= 0) break;
    if (y <= groundAt(terrain, x)) break;
    if (step % PATH_EVERY === 0) pts.push(x, y);
  }
  return pts;
}

// ------------------------------------------------------------------ Computer-Gegner: Zielen

/**
 * Schnelle Vorhersage, wo ein Schuss landet (ohne Gelände zu verändern, gröberer Takt).
 * Liefert den Aufschlagpunkt und ggf. den getroffenen Panzer.
 */
export function predictImpact(
  terrain: number[],
  tanks: SimTank[],
  shooter: SimTank,
  weapon: WeaponId,
  angle: number,
  power: number,
  wind: number,
): { x: number; y: number; tank: string | null } | null {
  const w = WEAPON_BY_ID[weapon];
  const start = muzzle(shooter, angle);
  const a = (angle * Math.PI) / 180;
  let vx = Math.cos(a) * power * POWER_SCALE;
  let vy = Math.sin(a) * power * POWER_SCALE;
  const ax = wind * WIND_SCALE * w.windK;
  const g = GRAVITY * w.grav;
  const dt = 1 / 60;
  let x = start.x;
  let y = start.y;
  for (let t = 0; t < MAX_FLIGHT_S; t += dt) {
    vx += ax * dt;
    vy -= g * dt;
    x += vx * dt;
    y += vy * dt;
    if (x < -50 || x > WORLD_W + 50) return null;
    for (const tank of tanks) {
      if (!tank.alive || (tank.id === shooter.id && t < 0.25)) continue;
      if (Math.hypot(tank.x - x, tankCenterY(tank) - y) < TANK_R) return { x, y, tank: tank.id };
    }
    if (y <= 0 || (x >= 0 && x <= WORLD_W && y <= groundAt(terrain, x))) return { x, y, tank: null };
  }
  return null;
}

/**
 * Beste Einstellung (Winkel/Kraft) suchen, um `target` zu treffen. `avoid` = Panzer, die
 * nicht in der Explosion stehen dürfen (man selbst, Teamkollegen). Grob rastern, dann
 * verfeinern. Liefert null, wenn nichts Brauchbares gefunden wurde.
 */
export function solveAim(
  terrain: number[],
  tanks: SimTank[],
  shooter: SimTank,
  target: SimTank,
  weapon: WeaponId,
  wind: number,
  avoid: string[],
): { angle: number; power: number; miss: number } | null {
  const w = WEAPON_BY_ID[weapon];
  const tx = target.x;
  const ty = tankCenterY(target);
  const right = tx >= shooter.x;
  const safe = Math.max(w.radius, 20) + TANK_R + 4;
  const score = (angle: number, power: number): number => {
    const hit = predictImpact(terrain, tanks, shooter, weapon, angle, power, wind);
    if (!hit) return Infinity;
    for (const id of avoid) {
      const t = tanks.find((k) => k.id === id);
      if (t && t.alive && (hit.tank === id || Math.hypot(t.x - hit.x, tankCenterY(t) - hit.y) < safe)) return Infinity;
    }
    if (hit.tank === target.id) return 0;
    return Math.hypot(hit.x - tx, (hit.y - ty) * 0.6);
  };
  let best = { angle: right ? 45 : 135, power: 60, miss: Infinity };
  for (let a = 10; a <= 85; a += 7.5) {
    const angle = right ? a : 180 - a;
    for (let power = 15; power <= 100; power += 5) {
      const m = score(angle, power);
      if (m < best.miss) best = { angle, power, miss: m };
    }
  }
  if (!Number.isFinite(best.miss)) return null;
  // Verfeinern rund um den besten Treffer
  const base = { ...best };
  for (let da = -4; da <= 4; da += 1) {
    for (let dp = -4; dp <= 4; dp += 1) {
      const angle = clamp(Math.round(base.angle + da), 0, 180);
      const power = clamp(Math.round(base.power + dp), 1, 100);
      const m = score(angle, power);
      if (m < best.miss) best = { angle, power, miss: m };
    }
  }
  return { angle: Math.round(best.angle), power: Math.round(best.power), miss: best.miss };
}
