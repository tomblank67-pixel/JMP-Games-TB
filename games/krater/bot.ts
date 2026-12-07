/**
 * Kraterkrawall – Computer-Gegner 🤖 (läuft nur auf dem Server, über nextDeadline/onTimeout).
 *
 * Ein Bot-Zug hat zwei Schritte mit kleiner Pause dazwischen, damit man zuschauen kann:
 *   Stufe 0: vorbereiten – heilen, Schild, Doppelschuss oder zu einer Kiste fahren
 *   Stufe 1: zielen (Flugbahn-Suche in logic.ts) + Ungenauigkeit je Stufe, dann schießen
 * Die Zielscheibe 🎯 schießt nie (Übungsmodus).
 */
import type { GameContext } from "../types";
import {
  WEAPON_BY_ID,
  driveAlong,
  muzzle,
  pathLen,
  solveAim,
  tankCenterY,
  type WeaponId,
} from "./logic";
import { doDrive, doFire, doItem, nextTurn, sameSide, type State, type Tank } from "./server";

/** Streuung je Stufe: Winkel (Grad) und Kraft */
const NOISE: Record<string, [number, number]> = {
  leicht: [7, 10],
  mittel: [2.5, 4],
  schwer: [0.7, 1.2],
};

/** Ungefähr normalverteilte Zahl in [-1, 1] */
const wobble = (ctx: GameContext) => ctx.random() + ctx.random() - 1;

export function botStep(s: State, me: Tank, ctx: GameContext): void {
  if (me.bot === "ziel") {
    s.message = `🎯 ${me.name} steht still und wartet geduldig.`;
    nextTurn(s, ctx);
    return;
  }
  if (s.botStage === 0) {
    s.botStage = 1;
    const acted = prepare(s, me, ctx);
    s.botAt = ctx.now() + (acted ? 1300 : 300);
    return;
  }
  s.botAt = null;
  fire(s, me, ctx);
}

/** Vorbereitung: liefert true, wenn etwas Sichtbares passiert ist. */
function prepare(s: State, me: Tank, ctx: GameContext): boolean {
  let acted = false;
  if (!me.itemUsed) {
    if (me.hp <= 55 && me.items.heilung > 0) {
      doItem(s, me, "heilung", undefined);
      acted = true;
    } else if (me.shield === 0 && me.items.schild > 0 && me.hp <= 80 && ctx.random() < 0.6) {
      doItem(s, me, "schild", undefined);
      acted = true;
    } else if (me.items.doppelschuss > 0 && ctx.random() < 0.5) {
      doItem(s, me, "doppelschuss", undefined);
      acted = true;
    }
  }
  // Kiste in Reichweite? Hinfahren!
  let best: { x: number; cost: number } | null = null;
  for (const c of s.crates) {
    const cost = pathLen(s.terrain, me.x, c.x);
    if (cost <= me.fuel && (!best || cost < best.cost)) best = { x: c.x, cost };
  }
  if (best && Math.abs(best.x - me.x) > 1) {
    doDrive(s, me, best.x);
    return true;
  }
  // Schwere Bots weichen manchmal ein Stück aus
  if (me.bot === "schwer" && ctx.random() < 0.3 && me.fuel > 30) {
    const r = driveAlong(s.terrain, me.x, ctx.random() < 0.5 ? -1 : 1, 25 + ctx.random() * 40);
    if (Math.abs(r.x - me.x) > 2) {
      doDrive(s, me, r.x);
      return true;
    }
  }
  return acted;
}

/** Waffen in Vorliebe-Reihenfolge, die der Bot gerade hat */
function weaponChoices(me: Tank, target: Tank, ctx: GameContext): WeaponId[] {
  const has = (w: WeaponId) => me.ammo[w] !== 0;
  const dist = Math.abs(target.x - me.x);
  const list: WeaponId[] = [];
  if (has("atombombe") && dist > 200) list.push("atombombe");
  if (has("laser") && me.bot === "schwer") list.push("laser");
  for (const w of ["brummer", "rakete", "napalm", "dreier"] as WeaponId[]) if (has(w)) list.push(w);
  // Leichte Bots nehmen oft einfach die Knallerbse
  if (me.bot === "leicht" && ctx.random() < 0.6) list.unshift("erbse");
  list.push("erbse");
  return list;
}

function fire(s: State, me: Tank, ctx: GameContext): void {
  const enemies = s.tanks.filter((t) => t.alive && !sameSide(t, me));
  if (!enemies.length) {
    nextTurn(s, ctx);
    return;
  }
  // Ziel: Schwer → der Schwächste, sonst der Nächste
  const target =
    me.bot === "schwer"
      ? enemies.reduce((a, b) => (b.hp < a.hp ? b : a))
      : enemies.reduce((a, b) => (Math.abs(b.x - me.x) < Math.abs(a.x - me.x) ? b : a));
  const avoid = s.tanks.filter((t) => t.alive && sameSide(t, me)).map((t) => t.id);

  let shot: { weapon: WeaponId; angle: number; power: number } | null = null;
  // Höchstens 3 Flugbahn-Suchen pro Zug (CPU-Grenze des Servers)
  let searches = 0;
  for (const weapon of weaponChoices(me, target, ctx)) {
    if (searches >= 3 && weapon !== "erbse") continue;
    if (weapon === "laser") {
      // Laser: direkt aufs Ziel – nur wenn kein Teamkollege in der Linie steht
      const m = muzzle(me, target.x >= me.x ? 30 : 150);
      const a = Math.round((Math.atan2(tankCenterY(target) - m.y, target.x - m.x) * 180) / Math.PI);
      if (a >= 0 && a <= 180 && !avoid.some((id) => id !== me.id && blocksLine(s, me, a, id))) {
        shot = { weapon, angle: a, power: 50 };
        break;
      }
      continue;
    }
    searches++;
    const aim = solveAim(s.terrain, s.tanks, me, target, weapon, s.wind, avoid);
    // Große Waffen nur, wenn sie auch ungefähr treffen
    if (aim && (aim.miss < 40 || weapon === "erbse")) {
      shot = { weapon, angle: aim.angle, power: aim.power };
      break;
    }
  }
  if (!shot) shot = { weapon: "erbse", angle: target.x >= me.x ? 55 : 125, power: 55 + Math.round(ctx.random() * 30) };

  const [na, np] = NOISE[me.bot ?? "mittel"] ?? NOISE.mittel;
  if (shot.weapon !== "laser") {
    shot.angle = Math.round(Math.min(180, Math.max(0, shot.angle + wobble(ctx) * na)));
    shot.power = Math.round(Math.min(100, Math.max(1, shot.power + wobble(ctx) * np)));
  } else if (me.bot !== "schwer") shot.angle = Math.round(shot.angle + wobble(ctx) * na);
  if (me.ammo[shot.weapon] === 0 || !WEAPON_BY_ID[shot.weapon]) shot.weapon = "erbse";
  doFire(s, me, shot, ctx);
}

/** Steht Panzer `id` auf der Laserlinie? */
function blocksLine(s: State, me: Tank, angle: number, id: string): boolean {
  const t = s.tanks.find((x) => x.id === id);
  if (!t) return false;
  const a = (angle * Math.PI) / 180;
  const m = muzzle(me, angle);
  const px = t.x - m.x;
  const py = tankCenterY(t) - m.y;
  const along = px * Math.cos(a) + py * Math.sin(a);
  return along > 0 && Math.abs(px * Math.sin(a) - py * Math.cos(a)) < 16;
}
