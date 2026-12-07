/**
 * KRATERKRAWALL – rundenbasiertes Artillerie-Spiel (Server-Logik).
 *
 * Phasen:
 *   prep – Vorbereitung: Host wählt Karte, Zugzeit, Modus (Jeder gegen jeden / Teams),
 *          Übungsmodus und Computer-Gegner 🤖. Jeder wählt Team und Aussehen (Farbe, Hut,
 *          Fähnchen). Einstellungen wandern per carryOver in die nächste Partie.
 *   play – Ablauf eines Zugs: (optional) fahren mit begrenztem Treibstoff (klebt am Boden,
 *          auch an Wänden), (optional) EIN Item, dann schießen – der Schuss beendet den Zug
 *          (außer mit Doppelschuss). Reihenfolge am Anfang zufällig (Teams abwechselnd),
 *          danach reihum. Jeder Zug hat ein Zeitlimit; Computer-Gegner ziehen ebenfalls
 *          über nextDeadline/onTimeout.
 *
 * Ausrüstung: kleines Startset, der Rest liegt in Kisten 📦, die zufällig vom Himmel fallen
 * und durch Berühren eingesammelt werden. Der Inhalt einer Kiste ist geheim, bis jemand sie
 * aufsammelt (steht deshalb nicht in der View). Sonst ist alles öffentlich.
 * Die Physik steckt in ./logic.ts (auch vom Client genutzt), die Computer-Gegner in ./bot.ts.
 */
import { defineGame, type GameContext } from "../types";
import {
  CRATE_REACH,
  FUEL_PER_TURN,
  HEAL_HP,
  ITEMS,
  ITEM_BY_ID,
  JETPACK_RANGE,
  LOOT,
  MAPS,
  MAP_BY_ID,
  MAX_HP,
  MAX_WIND,
  MAX_X,
  MIN_X,
  SHIELD_HP,
  START_AMMO,
  START_ITEMS,
  WEAPONS,
  WEAPON_BY_ID,
  WORLD_W,
  flattenAt,
  generateMap,
  groundAt,
  pathLen,
  rollLoot,
  simulateShot,
  type ItemId,
  type MapId,
  type ShotEvent,
  type Track,
  type WeaponId,
} from "./logic";
import {
  BOT_LEVEL_IDS,
  BOT_NAMES,
  COLOR_COUNT,
  FLAG_IDS,
  HAT_IDS,
  MAX_TANKS,
  TEAM_NAMES,
  TURN_SECS,
  type BotLevel,
  type Style,
} from "./rules";
import { botStep } from "./bot";

/** So viele verpasste Züge in Folge → Panzer „schläft ein“ und scheidet aus */
const MAX_MISSED = 3;
/** Höchstens so viele Kisten gleichzeitig */
const MAX_CRATES = 3;

export type Team = 0 | 1;
export type MapChoice = MapId | "zufall";

export interface BotSlot {
  name: string;
  level: BotLevel;
  team: Team;
  style: Style;
}

/** Einstellungen der Vorbereitung (wandern in die nächste Partie) */
export interface Prep {
  map: MapChoice;
  turnSec: number;
  teams: boolean;
  /** Übung: alle Waffen unbegrenzt */
  practice: boolean;
  bots: BotSlot[];
  /** Team je Spieler-ID */
  teamOf: Record<string, Team>;
  /** Aussehen je Spieler-ID */
  style: Record<string, Style>;
}

export interface Stats {
  shots: number;
  /** Treffer an Gegnern */
  hits: number;
  /** Schaden an Gegnern */
  dmg: number;
  /** Schaden an sich selbst und am eigenen Team */
  self: number;
  kills: number;
  /** Bewegte Erde (Krater + Hügel) */
  dug: number;
  crates: number;
}

export interface Tank {
  id: string;
  name: string;
  /** Computer-Gegner: Stufe, sonst null */
  bot: BotLevel | null;
  /** Team (nur im Team-Modus), sonst -1 */
  team: Team | -1;
  style: Style;
  x: number;
  y: number;
  hp: number;
  shield: number;
  /** Letzter Schusswinkel/-kraft (für das Rohr und als Startwert) */
  angle: number;
  power: number;
  /** Rest-Treibstoff in diesem Zug (Weglänge) */
  fuel: number;
  /** Munition pro Waffe; -1 = unbegrenzt */
  ammo: Record<WeaponId, number>;
  items: Record<ItemId, number>;
  alive: boolean;
  /** Item in diesem Zug schon benutzt? */
  itemUsed: boolean;
  /** Doppelschuss aktiv (noch ein Schuss in diesem Zug) */
  double: boolean;
  /** Verpasste Züge in Folge */
  missed: number;
  stats: Stats;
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

export interface Crate {
  id: number;
  x: number;
  y: number;
  /** Inhalt (Index in LOOT) – GEHEIM, nicht in der View */
  loot: number;
}
export type PublicCrate = Omit<Crate, "loot">;

/** Kurzlebige Effekte für die Anzeige (laufende Nummer, der Client spielt nur neue ab) */
export type Fx =
  | { seq: number; kind: "teleport" | "jetpack"; id: string; x0: number; y0: number; x1: number; y1: number }
  | { seq: number; kind: "pickup"; id: string; x: number; y: number; text: string }
  | { seq: number; kind: "crate"; crate: number; x: number; y: number }
  | { seq: number; kind: "heal" | "shield" | "double"; id: string };

export interface State {
  phase: "prep" | "play";
  prep: Prep;
  map: MapId;
  terrain: number[];
  /** Reihenfolge = Zugreihenfolge */
  tanks: Tank[];
  /** Index in `tanks` des Panzers, der dran ist */
  turn: number;
  round: number;
  wind: number;
  turnMs: number;
  /** Bis hierhin läuft noch die Schuss-Animation (keine Züge möglich) */
  busyUntil: number;
  turnDeadline: number;
  /** Computer-Gegner: nächster Schritt um … (null = kein Bot dran) */
  botAt: number | null;
  /** 0 = vorbereiten (fahren/Item), 1 = schießen */
  botStage: number;
  shot: LastShot | null;
  shotCount: number;
  crates: Crate[];
  crateSeq: number;
  fx: Fx[];
  fxSeq: number;
  /** Kurzer Kommentar zum letzten Geschehen */
  message: string;
}

export type Move =
  // Vorbereitung
  | { type: "config"; map?: MapChoice; turnSec?: number; teams?: boolean; practice?: boolean }
  | { type: "addBot" }
  | { type: "removeBot"; index: number }
  | { type: "botLevel"; index: number; level: BotLevel }
  | { type: "botTeam"; index: number }
  | { type: "team"; team: Team; player?: string }
  | { type: "style"; color?: number; hat?: Style["hat"]; flag?: Style["flag"] }
  | { type: "start" }
  // Partie
  | { type: "fire"; weapon: WeaponId; angle: number; power: number }
  | { type: "drive"; x: number }
  | { type: "item"; item: "schild" | "heilung" | "doppelschuss" }
  | { type: "item"; item: "teleport" | "jetpack"; x: number }
  | { type: "surrender" };

/** Sicht eines Spielers: alles öffentlich (außer Kisten-Inhalt), plus „wer bin ich“ und die Serverzeit. */
export interface View extends Omit<State, "crates"> {
  crates: PublicCrate[];
  you: string;
  hostId: string | null;
  /** Spieler im Raum (für die Vorbereitung) */
  lineup: { id: string; name: string }[];
  /** Serverzeit beim Senden – der Client gleicht damit seine Uhr ab (Countdown). */
  now: number;
}

// ------------------------------------------------------------------ Hilfen

const pick = <T>(list: readonly T[], ctx: GameContext): T => list[Math.floor(ctx.random() * list.length)];

function shuffle<T>(list: T[], ctx: GameContext): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const current = (s: State) => s.tanks[s.turn];
const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const isHost = (id: string, ctx: GameContext) => (ctx.hostId ? ctx.hostId === id : ctx.players[0]?.id === id);
const emptyStats = (): Stats => ({ shots: 0, hits: 0, dmg: 0, self: 0, kills: 0, dug: 0, crates: 0 });

/** Gehören zwei Panzer zum selben Team (oder sind derselbe)? */
export const sameSide = (a: Tank, b: Tank) => a.id === b.id || (a.team >= 0 && a.team === b.team);

/** Neuer Wind: oft windstill, sonst -MAX…+MAX */
function rollWind(ctx: GameContext): number {
  if (ctx.random() < 0.35) return 0;
  return Math.round((ctx.random() * 2 - 1) * MAX_WIND);
}

/** Alle Panzer und Kisten auf die (evtl. veränderte) Oberfläche setzen – kein Fallschaden. */
function settle(s: State): void {
  for (const t of s.tanks) t.y = Math.round(groundAt(s.terrain, t.x) * 10) / 10;
  for (const c of s.crates) c.y = Math.round(groundAt(s.terrain, c.x) * 10) / 10;
}

export function aliveTanks(s: State): Tank[] {
  return s.tanks.filter((t) => t.alive);
}

/** Wie viele „Seiten“ sind noch im Spiel? (Teams oder Einzelne) */
function sidesLeft(s: State): number {
  const alive = aliveTanks(s);
  if (!s.prep.teams) return alive.length;
  return new Set(alive.map((t) => t.team)).size;
}

function addFx(s: State, fx: Omit<Fx, "seq"> & Record<string, unknown>): void {
  s.fxSeq++;
  s.fx.push({ ...fx, seq: s.fxSeq } as Fx);
  if (s.fx.length > 10) s.fx.splice(0, s.fx.length - 10);
}

// ------------------------------------------------------------------ Vorbereitung

const defaultStyle = (color: number): Style => ({ color, hat: "keiner", flag: "keine" });

/** Alle bereits vergebenen Farben (außer `except`) */
function usedColors(prep: Prep, ctx: GameContext, except?: string): Set<number> {
  const used = new Set<number>();
  for (const p of ctx.players) if (p.id !== except && prep.style[p.id]) used.add(prep.style[p.id].color);
  prep.bots.forEach((b, i) => `bot${i}` !== except && used.add(b.style.color));
  return used;
}
const freeColor = (used: Set<number>) => {
  for (let c = 0; c < COLOR_COUNT; c++) if (!used.has(c)) return c;
  return 0;
};

/** Vorbereitung aus der letzten Partie übernehmen und für die aktuellen Spieler ergänzen. */
function readPrep(raw: unknown, ctx: GameContext): Prep {
  const c = (raw ?? {}) as Partial<Prep>;
  const okStyle = (v: unknown): v is Style =>
    !!v &&
    typeof v === "object" &&
    isInt((v as Style).color, 0, COLOR_COUNT - 1) &&
    HAT_IDS.includes((v as Style).hat) &&
    FLAG_IDS.includes((v as Style).flag);
  const prep: Prep = {
    map: c.map && (c.map === "zufall" || c.map in MAP_BY_ID) ? c.map : "zufall",
    turnSec: TURN_SECS.includes(c.turnSec as (typeof TURN_SECS)[number]) ? (c.turnSec as number) : 45,
    teams: c.teams === true,
    practice: c.practice === true,
    bots: [],
    teamOf: {},
    style: {},
  };
  const players = ctx.players.slice(0, MAX_TANKS);
  const bots = Array.isArray(c.bots) ? c.bots : [];
  // Spieler zuerst (behalten ihre Farbe), dann Bots
  const used = new Set<number>();
  for (const p of players) {
    const st = c.style?.[p.id];
    if (okStyle(st) && !used.has(st.color)) prep.style[p.id] = { ...st };
    else prep.style[p.id] = { ...(okStyle(st) ? st : defaultStyle(0)), color: -1 };
    if (prep.style[p.id].color >= 0) used.add(prep.style[p.id].color);
  }
  for (const p of players) if (prep.style[p.id].color < 0) used.add((prep.style[p.id].color = freeColor(used)));
  for (const b of bots.slice(0, Math.max(0, MAX_TANKS - players.length))) {
    if (!b || !BOT_LEVEL_IDS.includes(b.level) || typeof b.name !== "string") continue;
    const color = okStyle(b.style) && !used.has(b.style.color) ? b.style.color : freeColor(used);
    used.add(color);
    prep.bots.push({
      name: b.name.slice(0, 20),
      level: b.level,
      team: b.team === 1 ? 1 : 0,
      style: { ...(okStyle(b.style) ? b.style : defaultStyle(color)), color },
    });
  }
  // Teams: bekannte Zuordnung behalten, Rest auffüllen (immer ins kleinere Team)
  const count = [0, 0];
  for (const b of prep.bots) count[b.team]++;
  for (const p of players) {
    const t = c.teamOf?.[p.id];
    if (t === 0 || t === 1) {
      prep.teamOf[p.id] = t;
      count[t]++;
    }
  }
  for (const p of players) {
    if (prep.teamOf[p.id] !== undefined) continue;
    const t: Team = count[0] <= count[1] ? 0 : 1;
    prep.teamOf[p.id] = t;
    count[t]++;
  }
  // Allein im Raum? Dann gleich einen Computer-Gegner dazu – sonst wäre es langweilig.
  if (players.length === 1 && prep.bots.length === 0) addBot(prep, "mittel", ctx);
  return prep;
}

function addBot(prep: Prep, level: BotLevel, ctx: GameContext): void {
  const taken = new Set(prep.bots.map((b) => b.name));
  const name = BOT_NAMES.find((n) => !taken.has(n)) ?? `Bot ${prep.bots.length + 1}`;
  const count = [0, 0];
  for (const b of prep.bots) count[b.team]++;
  for (const p of ctx.players) count[prep.teamOf[p.id] ?? 0]++;
  const color = freeColor(usedColors(prep, ctx));
  prep.bots.push({ name, level, team: count[1] < count[0] ? 1 : 0, style: { ...defaultStyle(color), hat: "cap" } });
}

/** Vorbereitung → Partie: Karte bauen, Panzer aufstellen. */
function startMatch(s: State, ctx: GameContext): void {
  const prep = s.prep;
  const teams = prep.teams;
  const choices = MAPS.filter((m) => (teams ? true : !m.team));
  // Zufall: bei Teams bevorzugt Team-Karten
  let map: MapId;
  if (prep.map !== "zufall") map = prep.map;
  else if (teams && ctx.random() < 0.6) map = pick(MAPS.filter((m) => m.team), ctx).id;
  else map = pick(choices, ctx).id;
  const gen = generateMap(map, ctx.random);
  const terrain = gen.terrain;

  type Entry = { id: string; name: string; bot: BotLevel | null; team: Team; style: Style };
  const entries: Entry[] = [
    ...ctx.players.slice(0, MAX_TANKS).map((p) => ({
      id: p.id,
      name: p.name,
      bot: null,
      team: prep.teamOf[p.id] ?? 0,
      style: prep.style[p.id] ?? defaultStyle(0),
    })),
    ...prep.bots.map((b, i) => ({ id: `bot${i}`, name: b.name, bot: b.level, team: b.team, style: b.style })),
  ];

  // Startplätze
  const xs = new Map<string, number>();
  const spread = (list: Entry[], lo: number, hi: number) => {
    const slot = (hi - lo) / list.length;
    const order = shuffle(list, ctx);
    order.forEach((e, i) => xs.set(e.id, Math.round(lo + (i + 0.5) * slot + (ctx.random() - 0.5) * slot * 0.35)));
  };
  if (teams) {
    spread(entries.filter((e) => e.team === 0), gen.sides[0][0], gen.sides[0][1]);
    spread(entries.filter((e) => e.team === 1), gen.sides[1][0], gen.sides[1][1]);
  } else spread(entries, 40, WORLD_W - 40);

  // Zugreihenfolge: zufällig; bei Teams abwechselnd
  let order: Entry[];
  if (teams) {
    const a = shuffle(entries.filter((e) => e.team === 0), ctx);
    const b = shuffle(entries.filter((e) => e.team === 1), ctx);
    const [first, second] = ctx.random() < 0.5 ? [a, b] : [b, a];
    order = [];
    for (let i = 0; i < Math.max(first.length, second.length); i++) {
      if (first[i]) order.push(first[i]);
      if (second[i]) order.push(second[i]);
    }
  } else order = shuffle(entries, ctx);

  const ammo = Object.fromEntries(
    WEAPONS.map((w) => [w.id, prep.practice ? -1 : (START_AMMO[w.id] ?? 0)]),
  ) as Tank["ammo"];
  const items = Object.fromEntries(
    ITEMS.map((it) => [it.id, prep.practice ? 9 : (START_ITEMS[it.id] ?? 0)]),
  ) as Tank["items"];

  const normalAmmo = Object.fromEntries(WEAPONS.map((w) => [w.id, START_AMMO[w.id] ?? 0])) as Tank["ammo"];
  const normalItems = Object.fromEntries(ITEMS.map((it) => [it.id, START_ITEMS[it.id] ?? 0])) as Tank["items"];
  s.tanks = order.map((e) => {
    const x = Math.min(Math.max(xs.get(e.id) ?? WORLD_W / 2, 40), WORLD_W - 40);
    const y = flattenAt(terrain, x);
    return {
      id: e.id,
      name: e.name,
      bot: e.bot,
      team: teams ? e.team : -1,
      style: { ...e.style },
      x,
      y,
      hp: MAX_HP,
      shield: 0,
      angle: x < WORLD_W / 2 ? 60 : 120,
      power: 60,
      fuel: FUEL_PER_TURN,
      // Übung: nur Menschen bekommen alles unbegrenzt, Computer-Gegner das normale Startset
      ammo: e.bot ? { ...normalAmmo } : { ...ammo },
      items: e.bot ? { ...normalItems } : { ...items },
      alive: true,
      itemUsed: false,
      double: false,
      missed: 0,
      stats: emptyStats(),
    };
  });
  // Nach dem Einebnen stehen frühere Panzer evtl. etwas anders → alle neu setzen
  s.terrain = terrain;
  settle(s);

  const now = ctx.now();
  s.phase = "play";
  s.map = map;
  s.turn = 0;
  s.round = 1;
  s.wind = ctx.random() < 0.4 ? 0 : rollWind(ctx);
  s.turnMs = prep.turnSec * 1000;
  s.busyUntil = now;
  s.turnDeadline = now + s.turnMs;
  s.shot = null;
  s.shotCount = 0;
  s.crates = [];
  s.fx = [];
  for (let i = 0; i < 2; i++) spawnCrate(s, ctx);
  s.message = `${MAP_BY_ID[map].icon} ${MAP_BY_ID[map].name} – ${s.tanks[0].name} fängt an!`;
  scheduleBot(s, ctx);
}

// ------------------------------------------------------------------ Kisten

function spawnCrate(s: State, ctx: GameContext): void {
  if (s.crates.length >= MAX_CRATES) return;
  for (let tries = 0; tries < 12; tries++) {
    const x = Math.round(40 + ctx.random() * (WORLD_W - 80));
    if (s.tanks.some((t) => t.alive && Math.abs(t.x - x) < 45)) continue;
    if (s.crates.some((c) => Math.abs(c.x - x) < 40)) continue;
    const loot = LOOT.indexOf(rollLoot(ctx.random));
    s.crateSeq++;
    const crate: Crate = { id: s.crateSeq, x, y: Math.round(groundAt(s.terrain, x) * 10) / 10, loot };
    s.crates.push(crate);
    addFx(s, { kind: "crate", crate: crate.id, x, y: crate.y });
    return;
  }
}

/** Kiste öffnen: Inhalt gutschreiben, Meldung + Effekt. */
function openCrate(s: State, t: Tank, c: Crate): string {
  const l = LOOT[c.loot] ?? LOOT[0];
  let label: string;
  if (l.kind === "weapon") {
    const w = WEAPON_BY_ID[l.id as WeaponId];
    if (t.ammo[w.id] >= 0) t.ammo[w.id] += l.n;
    label = `${w.icon} ${w.name}${l.n > 1 ? ` ×${l.n}` : ""}`;
  } else {
    const it = ITEM_BY_ID[l.id as ItemId];
    t.items[it.id] += l.n;
    label = `${it.icon} ${it.name}${l.n > 1 ? ` ×${l.n}` : ""}`;
  }
  t.stats.crates++;
  s.crates = s.crates.filter((x) => x !== c);
  addFx(s, { kind: "pickup", id: t.id, x: c.x, y: c.y, text: label });
  return label;
}

/**
 * Kisten einsammeln: Berührt ein lebender Panzer eine Kiste (oder ist beim Fahren darüber
 * gerollt: `sweep` = überfahrener x-Bereich), gehört sie ihm.
 */
function collectCrates(s: State, sweep?: { id: string; from: number; to: number }): string[] {
  const found: string[] = [];
  for (const t of s.tanks) {
    if (!t.alive) continue;
    let lo = t.x;
    let hi = t.x;
    if (sweep && sweep.id === t.id) {
      lo = Math.min(sweep.from, sweep.to);
      hi = Math.max(sweep.from, sweep.to);
    }
    for (const c of [...s.crates]) {
      if (c.x < lo - CRATE_REACH || c.x > hi + CRATE_REACH) continue;
      if (lo === hi && Math.abs(c.y - t.y) > 26) continue;
      found.push(`📦 ${t.name} findet ${openCrate(s, t, c)}!`);
    }
  }
  return found;
}

// ------------------------------------------------------------------ Zugwechsel

/** Computer-Gegner dran? Dann seinen ersten Schritt planen. */
function scheduleBot(s: State, ctx: GameContext): void {
  const t = current(s);
  if (t?.bot && t.alive && sidesLeft(s) > 1) {
    s.botAt = Math.max(ctx.now(), s.busyUntil) + 1100;
    s.botStage = 0;
  } else s.botAt = null;
}

/** Zug an den nächsten lebenden Panzer geben. */
export function nextTurn(s: State, ctx: GameContext): void {
  for (const t of s.tanks) t.double = false;
  if (sidesLeft(s) <= 1) {
    s.botAt = null;
    return;
  }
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
  // Ab und zu fällt eine Kiste vom Himmel
  if (ctx.random() < 0.4) spawnCrate(s, ctx);
  s.turnDeadline = Math.max(ctx.now(), s.busyUntil) + s.turnMs;
  scheduleBot(s, ctx);
}

const MISS_QUIPS = [
  "Daneben! Die Regenwürmer bedanken sich.",
  "Knapp vorbei ist auch vorbei.",
  "Der Boden hat’s abbekommen.",
  "Das war … Landschaftsgestaltung.",
  "Wind? Schwerkraft? Pech!",
];
const SELF_QUIPS = ["hat sich selbst erwischt 🤦", "zielt gern auf sich selbst", "– Eigentor!"];

// ------------------------------------------------------------------ Züge der Partie (auch für Bots)

/** Schuss ausführen (Spieler oder Bot). */
export function doFire(s: State, me: Tank, move: { weapon: WeaponId; angle: number; power: number }, ctx: GameContext): void {
  me.angle = move.angle;
  me.power = move.power;
  if (me.ammo[move.weapon] > 0) me.ammo[move.weapon]--;
  me.stats.shots++;
  const before = s.terrain.slice();
  const result = simulateShot(s.terrain, s.tanks, {
    shooter: me.id,
    weapon: move.weapon,
    angle: move.angle,
    power: move.power,
    wind: s.wind,
  });
  let moved = 0;
  for (let i = 0; i < before.length; i++) moved += Math.abs(s.terrain[i] - before[i]);
  me.stats.dug += Math.round(moved / 50); // ≈ Schubkarren (Fläche / 100)

  // Schaden in zeitlicher Reihenfolge anwenden (Schild zuerst)
  const killed: Tank[] = [];
  let hitSomeone = false;
  for (const ev of result.events) {
    for (const hit of ev.hits) {
      const t = s.tanks.find((x) => x.id === hit.id);
      if (!t || !t.alive) continue;
      let dmg = hit.dmg;
      const absorbed = Math.min(t.shield, dmg);
      t.shield -= absorbed;
      dmg -= absorbed;
      t.hp = Math.max(0, t.hp - dmg);
      if (sameSide(t, me)) me.stats.self += dmg;
      else {
        hitSomeone = true;
        me.stats.dmg += dmg;
        me.stats.hits++;
      }
      if (t.hp === 0) {
        t.alive = false;
        killed.push(t);
        if (!sameSide(t, me)) me.stats.kills++;
      }
    }
  }
  // Explosionen zerstören Kisten
  let cratesLost = 0;
  for (const ev of result.events) {
    if (ev.type !== "boom" || ev.dirt) continue;
    const before = s.crates.length;
    s.crates = s.crates.filter((c) => Math.hypot(c.x - ev.x, c.y + 6 - ev.y) > ev.r + 8);
    cratesLost += before - s.crates.length;
  }
  settle(s);

  s.shotCount++;
  s.shot = {
    id: s.shotCount,
    by: me.id,
    weapon: move.weapon,
    tracks: result.tracks,
    events: result.events,
    duration: result.duration,
  };
  s.busyUntil = ctx.now() + result.duration * 1000;

  const w = WEAPON_BY_ID[move.weapon];
  if (killed.length) {
    const others = killed.filter((t) => t.id !== me.id).map((t) => t.name);
    const self = killed.includes(me);
    s.message =
      (others.length ? `💥 ${me.name} zerlegt ${others.join(" und ")}!` : "") +
      (self ? `${others.length ? " " : ""}🤦 ${me.name} ${pick(SELF_QUIPS, ctx)}` : "");
  } else if (hitSomeone) {
    s.message = `${w.icon} ${me.name}: Treffer mit ${w.name}!`;
  } else if (move.weapon === "erdklumpen") {
    s.message = `🟫 ${me.name} baut einen Hügel.`;
  } else {
    s.message = `${w.icon} ${pick(MISS_QUIPS, ctx)}`;
  }
  if (cratesLost) s.message += cratesLost > 1 ? " 📦💥 Kisten zerstört!" : " 📦💥 Kiste zerstört!";
  // Durch Krater nach unten gerutscht und dabei auf einer Kiste gelandet?
  const found = collectCrates(s);
  if (found.length) s.message += " " + found.join(" ");

  if (me.double && me.alive && sidesLeft(s) > 1) {
    me.double = false;
    me.fuel = 0;
    s.message += ` ✌️ ${me.name} darf nochmal!`;
    s.turnDeadline = s.busyUntil + s.turnMs;
    if (me.bot) {
      s.botAt = s.busyUntil + 900;
      s.botStage = 1;
    }
    return;
  }
  nextTurn(s, ctx);
}

/** Fahren bis x (Weg vorher geprüft). */
export function doDrive(s: State, me: Tank, x: number): void {
  const from = me.x;
  me.fuel = Math.max(0, me.fuel - pathLen(s.terrain, from, x));
  me.x = Math.round(x * 10) / 10;
  settle(s);
  const found = collectCrates(s, { id: me.id, from, to: me.x });
  if (found.length) s.message = found.join(" ");
}

export function doItem(s: State, me: Tank, item: ItemId, x: number | undefined): void {
  me.items[item]--;
  me.itemUsed = true;
  switch (item) {
    case "schild":
      me.shield = SHIELD_HP;
      s.message = `🛡️ ${me.name} versteckt sich hinter einem Schild.`;
      addFx(s, { kind: "shield", id: me.id });
      break;
    case "heilung":
      me.hp = Math.min(MAX_HP, me.hp + HEAL_HP);
      s.message = `🩹 ${me.name} klebt ein Pflaster drauf.`;
      addFx(s, { kind: "heal", id: me.id });
      break;
    case "doppelschuss":
      me.double = true;
      s.message = `✌️ ${me.name} lädt doppelt nach!`;
      addFx(s, { kind: "double", id: me.id });
      break;
    case "teleport":
    case "jetpack": {
      const x0 = me.x;
      const y0 = me.y;
      me.x = Math.round(x ?? me.x);
      settle(s);
      addFx(s, { kind: item, id: me.id, x0, y0, x1: me.x, y1: me.y });
      s.message = item === "teleport" ? `✨ ${me.name} teleportiert sich weg!` : `🎒 ${me.name} düst mit dem Jetpack davon!`;
      const found = collectCrates(s);
      if (found.length) s.message += " " + found.join(" ");
      break;
    }
  }
}

// ------------------------------------------------------------------ Spiel

function validatePrep(state: State, playerId: string, m: Record<string, unknown>, ctx: GameContext): string | null {
  const prep = state.prep;
  const host = isHost(playerId, ctx);
  const botIndex = () => (isInt(m.index, 0, prep.bots.length - 1) ? null : "Unbekannter Computer-Gegner");
  switch (m.type) {
    case "style": {
      if (m.color !== undefined) {
        if (!isInt(m.color, 0, COLOR_COUNT - 1)) return "Unbekannte Farbe";
        if (usedColors(prep, ctx, playerId).has(m.color)) return "Die Farbe hat schon jemand";
      }
      if (m.hat !== undefined && !HAT_IDS.includes(m.hat as Style["hat"])) return "Unbekannter Hut";
      if (m.flag !== undefined && !FLAG_IDS.includes(m.flag as Style["flag"])) return "Unbekanntes Fähnchen";
      return null;
    }
    case "team": {
      if (m.team !== 0 && m.team !== 1) return "Unbekanntes Team";
      const target = m.player === undefined ? playerId : m.player;
      if (typeof target !== "string" || !ctx.players.some((p) => p.id === target)) return "Unbekannter Spieler";
      if (target !== playerId && !host) return "Nur der Host kann andere einteilen";
      return null;
    }
    case "config":
    case "addBot":
    case "removeBot":
    case "botLevel":
    case "botTeam":
    case "start":
      if (!host) return "Das darf nur der Host";
      break;
    default:
      return "Das Spiel hat noch nicht begonnen";
  }
  switch (m.type) {
    case "config":
      if (m.map !== undefined && m.map !== "zufall" && !(typeof m.map === "string" && m.map in MAP_BY_ID)) return "Unbekannte Karte";
      if (m.turnSec !== undefined && !TURN_SECS.includes(m.turnSec as (typeof TURN_SECS)[number])) return "Ungültige Zugzeit";
      if (m.teams !== undefined && typeof m.teams !== "boolean") return "Ungültiger Modus";
      if (m.practice !== undefined && typeof m.practice !== "boolean") return "Ungültiger Modus";
      return null;
    case "addBot":
      return ctx.players.length + prep.bots.length >= MAX_TANKS ? `Höchstens ${MAX_TANKS} Panzer` : null;
    case "removeBot":
    case "botTeam":
      return botIndex();
    case "botLevel":
      return botIndex() ?? (BOT_LEVEL_IDS.includes(m.level as BotLevel) ? null : "Unbekannte Stufe");
    case "start": {
      const total = Math.min(ctx.players.length, MAX_TANKS) + prep.bots.length;
      if (total < 2) return "Mindestens 2 Panzer – füg einen Computer-Gegner hinzu!";
      if (prep.teams) {
        const count = [0, 0];
        for (const p of ctx.players.slice(0, MAX_TANKS)) count[prep.teamOf[p.id] ?? 0]++;
        for (const b of prep.bots) count[b.team]++;
        if (!count[0] || !count[1]) return "Beide Teams brauchen mindestens einen Panzer";
      }
      return null;
    }
  }
  return null;
}

function applyPrep(state: State, playerId: string, move: Move, ctx: GameContext): void {
  const prep = state.prep;
  switch (move.type) {
    case "config":
      if (move.map !== undefined) prep.map = move.map;
      if (move.turnSec !== undefined) prep.turnSec = move.turnSec;
      if (move.teams !== undefined) prep.teams = move.teams;
      if (move.practice !== undefined) {
        prep.practice = move.practice;
        // Übung: Computer-Gegner werden zu Zielscheiben (Stufe lässt sich danach wieder ändern);
        // ist niemand zum Draufschießen da, kommt eine dazu
        if (move.practice) {
          for (const b of prep.bots) b.level = "ziel";
          if (prep.bots.length === 0 && ctx.players.length < MAX_TANKS) addBot(prep, "ziel", ctx);
        }
      }
      break;
    case "addBot":
      addBot(prep, prep.practice ? "ziel" : "mittel", ctx);
      break;
    case "removeBot":
      prep.bots.splice(move.index, 1);
      break;
    case "botLevel":
      prep.bots[move.index].level = move.level;
      break;
    case "botTeam":
      prep.bots[move.index].team = prep.bots[move.index].team === 0 ? 1 : 0;
      break;
    case "team":
      prep.teamOf[move.player ?? playerId] = move.team;
      break;
    case "start":
      startMatch(state, ctx);
      break;
  }
}

/** Aussehen ändern (Vorbereitung UND Partie) */
function applyStyle(state: State, playerId: string, m: { color?: number; hat?: Style["hat"]; flag?: Style["flag"] }) {
  const st = state.prep.style[playerId] ?? defaultStyle(0);
  if (m.color !== undefined) st.color = m.color;
  if (m.hat !== undefined) st.hat = m.hat;
  if (m.flag !== undefined) st.flag = m.flag;
  state.prep.style[playerId] = st;
  const tank = state.tanks.find((t) => t.id === playerId);
  if (tank) tank.style = { ...st };
}

export default defineGame<State, Move, View>({
  meta: {
    id: "krater",
    name: "Kraterkrawall",
    description: "Panzer-Artillerie: Winkel, Kraft, Wind – Kisten sammeln, Krater sprengen.",
    icon: "💥",
    thumbnail: "/krater/thumb.svg",
    minPlayers: 1,
    maxPlayers: MAX_TANKS,
    rules: [
      "Reihum: fahren (klebt an jeder Wand), ein Item benutzen, dann schießen.",
      "Zielen: auf der Karte nach hinten ziehen wie mit einer Schleuder.",
      "Du startest mit wenig – 📦 Kisten fallen vom Himmel: drüberfahren und einsammeln.",
      "Wer zuletzt noch fährt (bzw. dessen Team), gewinnt. Allein? Spiel gegen Computer 🤖.",
    ],
  },

  setup(ctx) {
    const now = ctx.now();
    return {
      phase: "prep",
      prep: readPrep(ctx.carry, ctx),
      map: "huegel",
      terrain: [],
      tanks: [],
      turn: 0,
      round: 1,
      wind: 0,
      turnMs: 45_000,
      busyUntil: now,
      turnDeadline: now,
      botAt: null,
      botStage: 0,
      shot: null,
      shotCount: 0,
      crates: [],
      crateSeq: 0,
      fx: [],
      fxSeq: 0,
      message: "",
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Unbekannter Zug";
    const m = move as Record<string, unknown>;
    if (state.phase === "prep") return validatePrep(state, playerId, m, ctx);

    const me = state.tanks.find((t) => t.id === playerId);
    if (!me) return "Du spielst nicht mit";
    if (m.type === "style") {
      if (m.color !== undefined) {
        if (!isInt(m.color, 0, COLOR_COUNT - 1)) return "Unbekannte Farbe";
        if (state.tanks.some((t) => t.id !== playerId && t.style.color === m.color)) return "Die Farbe hat schon jemand";
      }
      if (m.hat !== undefined && !HAT_IDS.includes(m.hat as Style["hat"])) return "Unbekannter Hut";
      if (m.flag !== undefined && !FLAG_IDS.includes(m.flag as Style["flag"])) return "Unbekanntes Fähnchen";
      return null;
    }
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
        if (typeof m.x !== "number" || !Number.isFinite(m.x)) return "Ungültiges Ziel";
        if (m.x < MIN_X || m.x > MAX_X) return "Da geht’s nicht weiter";
        if (Math.abs(m.x - me.x) < 0.05) return "Da geht’s nicht weiter";
        if (me.fuel <= 0) return "Kein Treibstoff mehr in diesem Zug";
        if (pathLen(state.terrain, me.x, m.x) > me.fuel + 1) return "So weit reicht der Treibstoff nicht";
        return null;
      }
      case "item": {
        if (typeof m.item !== "string" || !(m.item in ITEM_BY_ID)) return "Unbekanntes Item";
        if (me.itemUsed) return "Nur ein Item pro Zug";
        if (me.items[m.item as ItemId] <= 0) return "Davon hast du keins mehr";
        if (m.item === "heilung" && me.hp >= MAX_HP) return "Du bist schon kerngesund";
        if (m.item === "schild" && me.shield > 0) return "Dein Schild hält noch";
        if (m.item === "teleport" || m.item === "jetpack") {
          if (typeof m.x !== "number" || !Number.isFinite(m.x)) return "Ungültiges Ziel";
          if (m.x < MIN_X || m.x > MAX_X) return "Ziel liegt außerhalb der Karte";
          if (m.item === "jetpack" && Math.abs(m.x - me.x) > JETPACK_RANGE + 1) return "So weit fliegt das Jetpack nicht";
        }
        return null;
      }
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    if (move.type === "style") {
      applyStyle(state, playerId, move);
      return state;
    }
    if (state.phase === "prep") {
      applyPrep(state, playerId, move, ctx);
      return state;
    }
    const me = state.tanks.find((t) => t.id === playerId)!;
    me.missed = 0;

    switch (move.type) {
      case "surrender": {
        const wasMyTurn = current(state).id === playerId;
        me.alive = false;
        me.hp = 0;
        state.message = `🏳️ ${me.name} gibt auf.`;
        if (wasMyTurn) nextTurn(state, ctx);
        else if (sidesLeft(state) <= 1) state.botAt = null;
        return state;
      }
      case "drive":
        doDrive(state, me, move.x);
        return state;
      case "item":
        doItem(state, me, move.item, "x" in move ? move.x : undefined);
        return state;
      case "fire":
        doFire(state, me, move, ctx);
        return state;
    }
    return state;
  },

  getView(state, playerId, ctx) {
    return {
      ...state,
      crates: state.crates.map(({ id, x, y }) => ({ id, x, y })),
      you: playerId,
      hostId: ctx.hostId ?? ctx.players[0]?.id ?? null,
      lineup: ctx.players.map((p) => ({ id: p.id, name: p.name })),
      now: ctx.now(),
    };
  },

  getResult(state) {
    if (state.phase !== "play") return null;
    if (sidesLeft(state) > 1) return null;
    const alive = aliveTanks(state);
    if (alive.length === 0) return { winners: [], message: "Alle Panzer sind Schrott – Unentschieden!" };
    const humans = (list: Tank[]) => list.filter((t) => !t.bot).map((t) => t.id);
    if (state.prep.teams) {
      const team = alive[0].team as Team;
      const members = state.tanks.filter((t) => t.team === team);
      return { winners: humans(members), message: `${team === 0 ? "🔴" : "🔵"} ${TEAM_NAMES[team]} gewinnt! 🏆` };
    }
    const w = alive[0];
    return {
      winners: humans([w]),
      message: w.bot ? `🤖 ${w.name} fährt als Letzte(r) noch – die Maschinen siegen!` : `${w.name} fährt als Letzte(r) noch! 🏆`,
    };
  },

  nextDeadline(state) {
    if (state.phase !== "play" || sidesLeft(state) <= 1) return null;
    return state.botAt ?? state.turnDeadline;
  },

  onTimeout(state, ctx) {
    if (state.phase !== "play") return state;
    const t = current(state);
    if (state.botAt !== null && t.bot) {
      if (ctx.now() >= state.botAt) botStep(state, t, ctx);
      return state;
    }
    if (ctx.now() < state.turnDeadline) return state;
    t.missed++;
    if (t.missed >= MAX_MISSED) {
      t.alive = false;
      t.hp = 0;
      state.message = `💤 ${t.name} ist eingeschlafen und scheidet aus.`;
    } else {
      state.message = `⏰ ${t.name} war zu langsam.`;
    }
    nextTurn(state, ctx);
    return state;
  },

  carryOver(state): Prep {
    return state.prep;
  },
});
