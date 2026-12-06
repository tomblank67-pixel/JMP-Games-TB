/**
 * KRATERKRAWALL – reine Spielphysik (Gelände, Waffen, Flugbahnen).
 *
 * Wird vom Server (Berechnung) UND vom Client (Animation, Krater live zeigen)
 * genutzt. Deshalb: kein DOM, keine Cloudflare-APIs, kein Zufall, keine Zeit.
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

/** Fahren: Strecke pro Tipp und Budget pro Zug */
export const DRIVE_STEP = 10;
export const FUEL_PER_TURN = 100;
/** Maximale Steigung beim Fahren (Höhe pro Einheit) */
export const MAX_CLIMB = 1.6;

/** Simulations-Schritt und Abstand der aufgezeichneten Bahnpunkte */
const SIM_DT = 1 / 120;
export const PATH_DT = 1 / 30;
const PATH_EVERY = Math.round(PATH_DT / SIM_DT);
const MAX_FLIGHT_S = 12;

// ------------------------------------------------------------------ Waffen & Items

export type WeaponId = "erbse" | "brummer" | "dreier" | "konfetti" | "laser" | "erdklumpen";
export type ItemId = "schild" | "heilung" | "teleport";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  icon: string;
  /** Kurzbeschreibung für die Auswahl */
  desc: string;
  /** Munition pro Partie (Infinity = unbegrenzt; im Zustand als -1 gespeichert) */
  ammo: number;
  /** Explosionsradius */
  radius: number;
  /** Schaden im Zentrum */
  damage: number;
}

export const WEAPONS: WeaponDef[] = [
  { id: "erbse", name: "Knallerbse", icon: "🟢", desc: "Der Klassiker. Unbegrenzt.", ammo: Infinity, radius: 30, damage: 35 },
  { id: "brummer", name: "Dicker Brummer", icon: "💣", desc: "Großer Rums, großer Krater.", ammo: 3, radius: 55, damage: 50 },
  { id: "dreier", name: "Dreierpack", icon: "🔱", desc: "Drei Geschosse im Fächer.", ammo: 4, radius: 24, damage: 22 },
  { id: "konfetti", name: "Konfettibombe", icon: "🎉", desc: "Platzt am höchsten Punkt in 5 Teile.", ammo: 3, radius: 22, damage: 20 },
  { id: "laser", name: "Laser", icon: "🔦", desc: "Schnurgerade, durch alles durch. Keine Schwerkraft.", ammo: 2, radius: 0, damage: 30 },
  { id: "erdklumpen", name: "Erdklumpen", icon: "🟫", desc: "Baut einen Hügel statt eines Kraters.", ammo: 3, radius: 50, damage: 0 },
];

export interface ItemDef {
  id: ItemId;
  name: string;
  icon: string;
  desc: string;
  ammo: number;
}

export const ITEMS: ItemDef[] = [
  { id: "schild", name: "Schild", icon: "🛡️", desc: "Schluckt die nächsten 50 Schaden.", ammo: 1 },
  { id: "heilung", name: "Heilung", icon: "🩹", desc: "+35 Lebenspunkte.", ammo: 2 },
  { id: "teleport", name: "Teleport", icon: "✨", desc: "Tippe auf die Karte – zack, da bist du.", ammo: 2 },
];

export const SHIELD_HP = 50;
export const HEAL_HP = 35;

export const WEAPON_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w])) as Record<WeaponId, WeaponDef>;
export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<ItemId, ItemDef>;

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

/** Startgelände aus Zufallszahlen (in [0,1)) – Summe von Sinuswellen. */
export function generateTerrain(rand: () => number): number[] {
  const base = 160 + rand() * 120;
  const waves = [
    { amp: 60 + rand() * 60, freq: 1 + rand() * 1.5, phase: rand() * Math.PI * 2 },
    { amp: 25 + rand() * 35, freq: 3 + rand() * 3, phase: rand() * Math.PI * 2 },
    { amp: 6 + rand() * 10, freq: 9 + rand() * 8, phase: rand() * Math.PI * 2 },
  ];
  const terrain: number[] = [];
  for (let i = 0; i < COLS; i++) {
    const u = i / COLS;
    let v = base;
    for (const w of waves) v += w.amp * Math.sin(u * w.freq * Math.PI * 2 + w.phase);
    terrain.push(r1(clamp(v, 40, MAX_GROUND - 120)));
  }
  return terrain;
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
  | { t: number; type: "laser"; x1: number; y1: number; x2: number; y2: number; hits: Hit[] };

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

  /** Explosion an (x,y): Gelände ändern, Schaden berechnen. */
  const explode = (t: number, x: number, y: number) => {
    const hits: Hit[] = [];
    if (weapon.damage > 0) {
      for (const tank of tanks) {
        if (!tank.alive) continue;
        const d = Math.hypot(tank.x - x, tankCenterY(tank) - y);
        const reach = weapon.radius + TANK_R;
        if (d >= reach) continue;
        const dmg = Math.round(weapon.damage * (1 - (d / reach) * 0.7));
        if (dmg > 0) hits.push({ id: tank.id, dmg });
      }
    }
    if (weapon.id === "erdklumpen") addDirt(terrain, x, y, weapon.radius);
    else digCrater(terrain, x, y, weapon.radius);
    events.push({ t, type: "boom", x: Math.round(x), y: Math.round(y), r: weapon.radius, dirt: weapon.id === "erdklumpen", hits });
  };

  /**
   * Ein Geschoss fliegen lassen. `splitAtApex` → ruft die Funktion am höchsten Punkt auf
   * (Konfetti) statt weiterzufliegen.
   */
  const fly = (
    t0: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    onApex?: (t: number, x: number, y: number, vx: number) => void,
  ) => {
    const pts = [Math.round(x), Math.round(y)];
    const track: Track = { t0, pts };
    tracks.push(track);
    const ax = input.wind * WIND_SCALE;
    let t = 0;
    let step = 0;
    while (t < MAX_FLIGHT_S) {
      const prevVy = vy;
      vx += ax * SIM_DT;
      vy -= GRAVITY * SIM_DT;
      x += vx * SIM_DT;
      y += vy * SIM_DT;
      t += SIM_DT;
      step++;
      if (step % PATH_EVERY === 0) pts.push(Math.round(x), Math.round(y));

      if (x < -50 || x > WORLD_W + 50) return; // seitlich aus der Welt
      if (onApex && prevVy > 0 && vy <= 0) {
        pts.push(Math.round(x), Math.round(y));
        onApex(t0 + t, x, y, vx);
        return;
      }
      // Panzer getroffen? (Schütze ist kurz nach dem Abschuss geschützt)
      for (const tank of tanks) {
        if (!tank.alive) continue;
        if (tank.id === input.shooter && t0 === 0 && t < 0.25) continue;
        if (Math.hypot(tank.x - x, tankCenterY(tank) - y) < TANK_R) {
          pts.push(Math.round(x), Math.round(y));
          explode(t0 + t, x, y);
          return;
        }
      }
      // Boden getroffen?
      if (y <= 0 || (x >= 0 && x <= WORLD_W && y <= groundAt(terrain, x))) {
        y = Math.max(0, Math.min(y, x >= 0 && x <= WORLD_W ? groundAt(terrain, x) : y));
        pts.push(Math.round(x), Math.round(y));
        explode(t0 + t, x, y);
        return;
      }
    }
  };

  const launch = (deg: number, t0 = 0) => fly(t0, start.x, start.y, Math.cos(rad(deg)) * speed, Math.sin(rad(deg)) * speed);

  switch (weapon.id) {
    case "dreier":
      for (const d of [-6, 0, 6]) launch(input.angle + d);
      break;
    case "konfetti":
      fly(0, start.x, start.y, Math.cos(rad(input.angle)) * speed, Math.sin(rad(input.angle)) * speed, (t, x, y, vx) => {
        for (const spread of [-90, -45, 0, 45, 90]) fly(t, x, y, vx + spread, 20);
      });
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
        x1: Math.round(start.x),
        y1: Math.round(start.y),
        x2: Math.round(start.x + dx * len),
        y2: Math.round(start.y + dy * len),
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
  const duration = Math.max(trackEnd, lastEvent) + (weapon.id === "laser" ? 1.2 : 0.8);
  return { tracks, events, duration: Math.round(duration * 100) / 100 };
}

/**
 * Fahren: so weit wie möglich (bis `dist`) in Richtung `dir` – stoppt an steilen Hängen
 * und am Weltrand. Liefert die neue x-Position.
 */
export function driveTo(terrain: number[], x: number, dir: -1 | 1, dist: number): number {
  let cur = x;
  for (let s = 0; s < dist; s++) {
    const next = cur + dir;
    if (next < TANK_W / 2 || next > WORLD_W - TANK_W / 2) break;
    if (groundAt(terrain, next) - groundAt(terrain, cur) > MAX_CLIMB) break;
    cur = next;
  }
  return cur;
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
  fraction = 0.4,
): number[] {
  const a = (angle * Math.PI) / 180;
  let vx = Math.cos(a) * power * POWER_SCALE;
  let vy = Math.sin(a) * power * POWER_SCALE;
  // Flugzeit bis zur Starthöhe (mind. 0,35 s, damit flache Schüsse auch etwas zeigen)
  const flight = Math.max(0.35, (2 * Math.max(vy, 0)) / GRAVITY);
  const maxT = Math.min(flight * fraction, 1.6);
  let x = start.x;
  let y = start.y;
  const pts = [x, y];
  let t = 0;
  let step = 0;
  while (t < maxT) {
    vy -= GRAVITY * SIM_DT;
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
