/**
 * KRATERKRAWALL – rundenbasiertes Artillerie-Spiel (Server-Logik).
 *
 * Ablauf eines Zugs: (optional) fahren mit begrenztem Treibstoff, (optional) EIN Item
 * benutzen, dann schießen – der Schuss beendet den Zug. Reihenfolge am Anfang zufällig,
 * danach immer reihum. Jeder Zug hat ein Zeitlimit (nextDeadline/onTimeout).
 * Wer zuletzt noch fährt, gewinnt.
 *
 * Alles auf dem Spielfeld ist für alle sichtbar – es gibt keine geheimen Infos.
 * Die Physik steckt in ./logic.ts (auch vom Client für die Animation genutzt).
 */
import { defineGame, type GameContext } from "../types";
import {
  DRIVE_STEP,
  FUEL_PER_TURN,
  HEAL_HP,
  ITEMS,
  ITEM_BY_ID,
  MAX_HP,
  MAX_WIND,
  SHIELD_HP,
  TANK_W,
  WEAPONS,
  WEAPON_BY_ID,
  WORLD_W,
  COL_W,
  driveTo,
  generateTerrain,
  groundAt,
  simulateShot,
  type ItemId,
  type ShotEvent,
  type Track,
  type WeaponId,
} from "./logic";

/** Zeit pro Zug (nach Ende der Schuss-Animation) */
export const TURN_MS = 45_000;
/** So viele verpasste Züge in Folge → Panzer „schläft ein“ und scheidet aus */
const MAX_MISSED = 3;

export interface Tank {
  id: string;
  x: number;
  y: number;
  hp: number;
  shield: number;
  /** Letzter Schusswinkel/-kraft (für das Rohr und als Startwert) */
  angle: number;
  power: number;
  /** Rest-Treibstoff in diesem Zug */
  fuel: number;
  /** Munition pro Waffe; -1 = unbegrenzt */
  ammo: Record<WeaponId, number>;
  items: Record<ItemId, number>;
  alive: boolean;
  /** Item in diesem Zug schon benutzt? */
  itemUsed: boolean;
  /** Verpasste Züge in Folge */
  missed: number;
}

export interface LastShot {
  /** Laufende Nummer – der Client animiert nur neue Schüsse */
  id: number;
  by: string;
  weapon: WeaponId;
  tracks: Track[];
  events: ShotEvent[];
  /** Dauer der Animation in Sekunden */
  duration: number;
}

export interface State {
  terrain: number[];
  /** Reihenfolge = Zugreihenfolge */
  tanks: Tank[];
  /** Index in `tanks` des Spielers, der dran ist */
  turn: number;
  round: number;
  wind: number;
  /** Bis hierhin läuft noch die Schuss-Animation (keine Züge möglich) */
  busyUntil: number;
  turnDeadline: number;
  shot: LastShot | null;
  shotCount: number;
  /** Kurzer Kommentar zum letzten Geschehen */
  message: string;
}

export type Move =
  | { type: "fire"; weapon: WeaponId; angle: number; power: number }
  | { type: "drive"; dir: -1 | 1 }
  | { type: "item"; item: "schild" | "heilung" }
  | { type: "item"; item: "teleport"; x: number }
  | { type: "surrender" };

/** Sicht eines Spielers: alles öffentlich, plus „wer bin ich“ und die Serverzeit. */
export interface View extends State {
  you: string;
  /** Serverzeit beim Senden – der Client gleicht damit seine Uhr ab (Countdown). */
  now: number;
}

// ------------------------------------------------------------------ Hilfen

const pick = <T>(list: T[], ctx: GameContext): T => list[Math.floor(ctx.random() * list.length)];

function shuffle<T>(list: T[], ctx: GameContext): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const nameOf = (ctx: GameContext, id: string) => ctx.players.find((p) => p.id === id)?.name ?? "?";
const current = (s: State) => s.tanks[s.turn];
const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** Neuer Wind: oft windstill, sonst -MAX…+MAX */
function rollWind(ctx: GameContext): number {
  if (ctx.random() < 0.35) return 0;
  return Math.round((ctx.random() * 2 - 1) * MAX_WIND);
}

/** Alle Panzer auf die (evtl. veränderte) Oberfläche setzen – kein Fallschaden. */
function settle(s: State): void {
  for (const t of s.tanks) t.y = Math.round(groundAt(s.terrain, t.x) * 10) / 10;
}

function aliveTanks(s: State): Tank[] {
  return s.tanks.filter((t) => t.alive);
}

/** Zug an den nächsten lebenden Panzer geben. */
function nextTurn(s: State, ctx: GameContext): void {
  if (aliveTanks(s).length <= 1) return;
  let i = s.turn;
  for (let n = 0; n < s.tanks.length; n++) {
    i = (i + 1) % s.tanks.length;
    if (i === 0) s.round++;
    if (s.tanks[i].alive) break;
  }
  s.turn = i;
  const t = s.tanks[i];
  t.fuel = FUEL_PER_TURN;
  t.itemUsed = false;
  // Wind ändert sich nur ab und zu
  if (ctx.random() < 0.15) s.wind = rollWind(ctx);
  s.turnDeadline = Math.max(ctx.now(), s.busyUntil) + TURN_MS;
}

const MISS_QUIPS = [
  "Daneben! Die Regenwürmer bedanken sich.",
  "Knapp vorbei ist auch vorbei.",
  "Der Boden hat’s abbekommen.",
  "Das war … Landschaftsgestaltung.",
  "Wind? Schwerkraft? Pech!",
];
const SELF_QUIPS = ["hat sich selbst erwischt 🤦", "zielt gern auf sich selbst", "– Eigentor!"];

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "krater",
    name: "Kraterkrawall",
    description: "Panzer-Artillerie: Winkel, Kraft, Wind – und viele Krater.",
    icon: "💥",
    minPlayers: 2,
    maxPlayers: 6,
  },

  setup(ctx) {
    const terrain = generateTerrain(ctx.random);
    const n = ctx.players.length;
    const slot = WORLD_W / n;
    // Startplätze gleichmäßig verteilt (mit etwas Zufall), Plätze und Reihenfolge zufällig
    const xs = shuffle(
      Array.from({ length: n }, (_, i) => Math.round((i + 0.5) * slot + (ctx.random() - 0.5) * slot * 0.4)),
      ctx,
    );
    const order = shuffle(ctx.players, ctx);
    const tanks: Tank[] = order.map((p, i) => {
      const x = Math.min(Math.max(xs[i], 40), WORLD_W - 40);
      // Untergrund unter dem Panzer einebnen, damit er nicht schief am Hang klebt
      // (innen ganz flach, nach außen weich in den Hang übergehend – keine Steilwände)
      const flat = Math.round(groundAt(terrain, x) * 10) / 10;
      for (let c = 0; c < terrain.length; c++) {
        const d = Math.abs((c + 0.5) * COL_W - x);
        if (d >= TANK_W * 2.5) continue;
        const k = d <= TANK_W ? 1 : 1 - (d - TANK_W) / (TANK_W * 1.5);
        terrain[c] = Math.round((flat * k + terrain[c] * (1 - k)) * 10) / 10;
      }
      return {
        id: p.id,
        x,
        y: flat,
        hp: MAX_HP,
        shield: 0,
        angle: x < WORLD_W / 2 ? 60 : 120,
        power: 60,
        fuel: FUEL_PER_TURN,
        ammo: Object.fromEntries(WEAPONS.map((w) => [w.id, Number.isFinite(w.ammo) ? w.ammo : -1])) as Tank["ammo"],
        items: Object.fromEntries(ITEMS.map((it) => [it.id, it.ammo])) as Tank["items"],
        alive: true,
        itemUsed: false,
        missed: 0,
      };
    });
    const now = ctx.now();
    return {
      terrain,
      tanks,
      turn: 0,
      round: 1,
      wind: ctx.random() < 0.4 ? 0 : rollWind(ctx),
      busyUntil: now,
      turnDeadline: now + TURN_MS,
      shot: null,
      shotCount: 0,
      message: `${nameOf(ctx, tanks[0].id)} fängt an!`,
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Unbekannter Zug";
    const m = move as Record<string, unknown>;
    const me = state.tanks.find((t) => t.id === playerId);
    if (!me) return "Du spielst nicht mit";
    if (!me.alive) return "Dein Panzer ist schon Schrott";

    if (m.type === "surrender") return null;

    if (current(state).id !== playerId) return "Du bist nicht dran";
    if (ctx.now() < state.busyUntil - 300) return "Warte, bis der Schuss vorbei ist";

    switch (m.type) {
      case "fire": {
        if (typeof m.weapon !== "string" || !(m.weapon in WEAPON_BY_ID)) return "Unbekannte Waffe";
        if (!isInt(m.angle, 0, 180)) return "Winkel muss zwischen 0 und 180 liegen";
        if (!isInt(m.power, 1, 100)) return "Kraft muss zwischen 1 und 100 liegen";
        if (me.ammo[m.weapon as WeaponId] === 0) return "Keine Munition mehr für diese Waffe";
        return null;
      }
      case "drive": {
        if (m.dir !== -1 && m.dir !== 1) return "Ungültige Richtung";
        if (me.fuel <= 0) return "Kein Treibstoff mehr in diesem Zug";
        if (driveTo(state.terrain, me.x, m.dir, Math.min(DRIVE_STEP, me.fuel)) === me.x) return "Da geht’s nicht weiter";
        return null;
      }
      case "item": {
        if (typeof m.item !== "string" || !(m.item in ITEM_BY_ID)) return "Unbekanntes Item";
        if (me.itemUsed) return "Nur ein Item pro Zug";
        if (me.items[m.item as ItemId] <= 0) return "Davon hast du keins mehr";
        if (m.item === "heilung" && me.hp >= MAX_HP) return "Du bist schon kerngesund";
        if (m.item === "schild" && me.shield > 0) return "Dein Schild hält noch";
        if (m.item === "teleport") {
          if (typeof m.x !== "number" || !Number.isFinite(m.x)) return "Ungültiges Ziel";
          if (m.x < TANK_W / 2 || m.x > WORLD_W - TANK_W / 2) return "Ziel liegt außerhalb der Karte";
        }
        return null;
      }
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const me = state.tanks.find((t) => t.id === playerId)!;
    const myName = nameOf(ctx, playerId);
    me.missed = 0;

    switch (move.type) {
      case "surrender": {
        const wasMyTurn = current(state).id === playerId;
        me.alive = false;
        me.hp = 0;
        state.message = `🏳️ ${myName} gibt auf.`;
        if (wasMyTurn) nextTurn(state, ctx);
        return state;
      }

      case "drive": {
        const nx = driveTo(state.terrain, me.x, move.dir, Math.min(DRIVE_STEP, me.fuel));
        me.fuel = Math.max(0, me.fuel - Math.abs(nx - me.x));
        me.x = nx;
        settle(state);
        return state;
      }

      case "item": {
        me.items[move.item]--;
        me.itemUsed = true;
        if (move.item === "schild") {
          me.shield = SHIELD_HP;
          state.message = `🛡️ ${myName} versteckt sich hinter einem Schild.`;
        } else if (move.item === "heilung") {
          me.hp = Math.min(MAX_HP, me.hp + HEAL_HP);
          state.message = `🩹 ${myName} klebt ein Pflaster drauf.`;
        } else if (move.item === "teleport") {
          me.x = Math.round(move.x);
          settle(state);
          state.message = `✨ ${myName} teleportiert sich weg!`;
        }
        return state;
      }

      case "fire": {
        me.angle = move.angle;
        me.power = move.power;
        if (me.ammo[move.weapon] > 0) me.ammo[move.weapon]--;
        const result = simulateShot(state.terrain, state.tanks, {
          shooter: playerId,
          weapon: move.weapon,
          angle: move.angle,
          power: move.power,
          wind: state.wind,
        });

        // Schaden in zeitlicher Reihenfolge anwenden (Schild zuerst)
        const killed: string[] = [];
        let hitSomeone = false;
        for (const ev of result.events) {
          for (const hit of ev.hits) {
            const t = state.tanks.find((x) => x.id === hit.id);
            if (!t || !t.alive) continue;
            hitSomeone = true;
            let dmg = hit.dmg;
            const absorbed = Math.min(t.shield, dmg);
            t.shield -= absorbed;
            dmg -= absorbed;
            t.hp = Math.max(0, t.hp - dmg);
            if (t.hp === 0) {
              t.alive = false;
              killed.push(t.id);
            }
          }
        }
        settle(state);

        state.shotCount++;
        state.shot = {
          id: state.shotCount,
          by: playerId,
          weapon: move.weapon,
          tracks: result.tracks,
          events: result.events,
          duration: result.duration,
        };
        state.busyUntil = ctx.now() + result.duration * 1000;

        const w = WEAPON_BY_ID[move.weapon];
        if (killed.length) {
          const others = killed.filter((id) => id !== playerId).map((id) => nameOf(ctx, id));
          const self = killed.includes(playerId);
          state.message =
            (others.length ? `💥 ${myName} zerlegt ${others.join(" und ")}!` : "") +
            (self ? `${others.length ? " " : ""}🤦 ${myName} ${pick(SELF_QUIPS, ctx)}` : "");
        } else if (hitSomeone) {
          state.message = `${w.icon} ${myName}: Treffer mit ${w.name}!`;
        } else if (move.weapon === "erdklumpen") {
          state.message = `🟫 ${myName} baut einen Hügel.`;
        } else {
          state.message = `${w.icon} ${pick(MISS_QUIPS, ctx)}`;
        }
        nextTurn(state, ctx);
        return state;
      }
    }
  },

  getView(state, playerId, ctx) {
    return { ...state, you: playerId, now: ctx.now() };
  },

  getResult(state, ctx) {
    const alive = aliveTanks(state);
    if (alive.length > 1) return null;
    if (alive.length === 0) return { winners: [], message: "Alle Panzer sind Schrott – Unentschieden!" };
    return { winners: [alive[0].id], message: `${nameOf(ctx, alive[0].id)} fährt als Letzte(r) noch! 🏆` };
  },

  nextDeadline(state) {
    return aliveTanks(state).length > 1 ? state.turnDeadline : null;
  },

  onTimeout(state, ctx) {
    if (ctx.now() < state.turnDeadline) return state;
    const t = current(state);
    t.missed++;
    if (t.missed >= MAX_MISSED) {
      t.alive = false;
      t.hp = 0;
      state.message = `💤 ${nameOf(ctx, t.id)} ist eingeschlafen und scheidet aus.`;
    } else {
      state.message = `⏰ ${nameOf(ctx, t.id)} war zu langsam.`;
    }
    nextTurn(state, ctx);
    return state;
  },
});
