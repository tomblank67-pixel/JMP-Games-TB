/**
 * Stadtbaron – Zustands-Typen und reine Regel-Helfer.
 *
 * Wird vom Server (Prüfen/Ausführen), von den Bots und von der UI (Knöpfe
 * freischalten, Mieten anzeigen) benutzt. Rein: kein DOM, kein Zufall, keine Zeit.
 */
import {
  BUYABLE,
  CLUB_RENT,
  CLUBS,
  FIELDS,
  GROUPS,
  HOTEL_SUPPLY,
  HOUSE_SUPPLY,
  POWER_FACTOR,
  POWERS,
  type DeckId,
  type GroupId,
} from "./board";

// ------------------------------------------------------------------ Typen (Zustand)

export interface Seat {
  /** Sitzplatz-Index (= Position in `seats`) */
  id: number;
  /** player = Gerät im Raum, local = Pass-&-Play-Platz eines Geräts, bot = KI */
  kind: "player" | "local" | "bot";
  name: string;
  /** Figur (TOKENS[].id) */
  token: string;
  /** Raum-Spieler-ID des Geräts, das diesen Platz steuert (Pass & Play: mehrere Plätze pro Gerät) */
  ctrl: string | null;
  /** Ursprüngliches Gerät (zum Zurückholen, wenn ein Bot übernommen hat) */
  home: string | null;
  /** Gesteuert von der KI */
  bot: boolean;
  /** Bot-Persönlichkeit 0 (Sparfuchs) … 1 (Zocker) */
  style: number;
  cash: number;
  pos: number;
  inJail: boolean;
  jailTries: number;
  /** Raus-aus-der-Zelle-Karten (aus welchem Stapel – kommen dorthin zurück) */
  jailCards: DeckId[];
  out: boolean;
  /** Platzierung beim Ausscheiden (höher = später ausgeschieden) */
  outOrder: number;
}

export interface Prop {
  /** Sitzplatz des Besitzers oder -1 (Bank) */
  owner: number;
  /** 0–4 Häuser, 5 = Hotel */
  houses: number;
  mortgaged: boolean;
}

export interface Options {
  /** Abgelehnte Grundstücke werden versteigert */
  auction: boolean;
  /** Steuern & Strafen landen in einem Topf auf „Frei Parken“ */
  jackpot: boolean;
  /** 0 = bis zur letzten Pleite, sonst Rundenlimit (reichster gewinnt) */
  maxRounds: number;
  startCash: number;
  /** Bauen nur auf der Straße, auf der die eigene Figur gerade steht (langsameres Spiel). Fehlt in alten Räumen → aus. */
  buildOnSite?: boolean;
}

export interface Debt {
  seat: number;
  amount: number;
  /** Gläubiger: Sitzplatz, -1 = Bank, -2 = Frei-Parken-Topf */
  to: number;
  reason: string;
}

export interface Auction {
  field: number;
  high: number;
  /** Höchstbietender oder -1 */
  highSeat: number;
  /** Noch bietende Plätze in Reihenfolge */
  bidders: number[];
  /** Index in `bidders`, wer gerade dran ist */
  turn: number;
  /** Bedenkzeit für Menschen (Serverzeit) */
  deadline: number;
}

export interface TradeSide {
  cash: number;
  fields: number[];
  cards: number;
}

export interface Trade {
  from: number;
  to: number;
  /** was `from` hergibt */
  give: TradeSide;
  /** was `from` dafür bekommt */
  get: TradeSide;
  deadline: number;
}

export type Stage = "roll" | "buy" | "done";

export type GameEvent =
  | { k: "dice"; seat: number; d: [number, number] }
  | { k: "move"; seat: number; from: number; to: number; dir: 1 | -1 | 0 }
  | { k: "money"; seat: number; delta: number }
  | { k: "rent"; from: number; to: number; amount: number }
  | { k: "card"; deck: DeckId; text: string; seat: number }
  | { k: "jail"; seat: number }
  | { k: "free"; seat: number }
  | { k: "buy"; seat: number; field: number }
  | { k: "build"; field: number; houses: number; up: boolean }
  | { k: "mortgage"; field: number; on: boolean }
  | { k: "auction"; field: number }
  | { k: "trade"; ok: boolean }
  | { k: "bankrupt"; seat: number }
  | { k: "pot"; seat: number; amount: number }
  | { k: "turn"; seat: number };

export interface LastCard {
  deck: DeckId;
  text: string;
  seat: number;
  /** seq beim Ziehen (Client erkennt neue Karten) */
  n: number;
}

/** Vollständiger Server-Zustand. Fast alles ist öffentlich – geheim ist nur die Kartenreihenfolge. */
export interface State {
  phase: "setup" | "play" | "over";
  seats: Seat[];
  /** 40 Einträge, null = nicht kaufbares Feld */
  props: (Prop | null)[];
  options: Options;
  /** Wer ist am Zug (Sitzplatz) */
  turn: number;
  stage: Stage;
  dice: [number, number] | null;
  /** Pasch-Zähler im aktuellen Zug */
  doubles: number;
  /** Nach dem Landen nochmal würfeln (Pasch) */
  again: boolean;
  round: number;
  auction: Auction | null;
  trade: Trade | null;
  /** Offene Zahlungen – blockieren alles, bis bezahlt oder pleite */
  debts: Debt[];
  /** Frei-Parken-Topf */
  pot: number;
  /** GEHEIM: Reihenfolge der Kartenstapel (Indizes in CARDS[deck]) */
  decks: Record<DeckId, number[]>;
  lastCard: LastCard | null;
  log: string[];
  /** Zähler pro Aktion – der Client erkennt daran neue Ereignisse */
  seq: number;
  /** Ereignisse der letzten Aktion (Würfel, Schritte, Geld …) für Animation & Ton */
  events: GameEvent[];
  /** Wann der nächste Bot-Zug fällig ist (Serverzeit) */
  botAt: number | null;
  outCount: number;
  winner: number | null;
  endMsg: string;
  /** Bots: schon versuchte Handelsangebote (keine Endlosschleifen) */
  tradeTries: string[];
}

export type ActorKind = "debt" | "trade" | "auction" | "buy" | "turn";

/** Wer muss gerade etwas tun? (Schulden > Handel > Auktion > normaler Zug) */
export function actor(s: Pick<State, "phase" | "debts" | "trade" | "auction" | "turn" | "stage">): { seat: number; kind: ActorKind } | null {
  if (s.phase !== "play") return null;
  if (s.debts.length) return { seat: s.debts[0]!.seat, kind: "debt" };
  if (s.trade) return { seat: s.trade.to, kind: "trade" };
  if (s.auction) return { seat: s.auction.bidders[s.auction.turn]!, kind: "auction" };
  return { seat: s.turn, kind: s.stage === "buy" ? "buy" : "turn" };
}

/** Wer darf gerade bauen/beleihen? (Schuldner bzw. der Spieler am Zug, wenn nichts anderes offen ist) */
export function managerSeat(s: Pick<State, "phase" | "debts" | "trade" | "auction" | "turn">): number | null {
  if (s.phase !== "play") return null;
  if (s.debts.length) return s.debts[0]!.seat;
  if (s.trade || s.auction) return null;
  return s.turn;
}

// ------------------------------------------------------------------ Helfer

export const field = (i: number) => FIELDS[i]!;

export function ownerOf(props: (Prop | null)[], i: number): number {
  return props[i]?.owner ?? -1;
}

/** Besitzt `seat` alle Straßen der Gruppe? */
export function ownsGroup(props: (Prop | null)[], seat: number, g: GroupId): boolean {
  return GROUPS[g].fields.every((f) => props[f]?.owner === seat);
}

export function groupHasBuildings(props: (Prop | null)[], g: GroupId): boolean {
  return GROUPS[g].fields.some((f) => (props[f]?.houses ?? 0) > 0);
}

export function housesLeft(props: (Prop | null)[]): number {
  let used = 0;
  for (const p of props) if (p && p.houses > 0 && p.houses < 5) used += p.houses;
  return HOUSE_SUPPLY - used;
}

export function hotelsLeft(props: (Prop | null)[]): number {
  let used = 0;
  for (const p of props) if (p && p.houses === 5) used++;
  return HOTEL_SUPPLY - used;
}

export function countOwned(props: (Prop | null)[], seat: number, list: number[]): number {
  return list.filter((f) => props[f]?.owner === seat).length;
}

export const mortgageValue = (i: number) => Math.floor((field(i).price ?? 0) / 2);
export const unmortgageCost = (i: number) => Math.ceil(mortgageValue(i) * 1.1);

/**
 * Miete für Feld `i` (ohne Rücksicht darauf, wer drauf steht).
 * `dice` = Augensumme (Kraftwerke), `card` = Sonderregel der Ereigniskarten
 * (Club doppelt, Kraftwerk ×10).
 */
export function rentFor(props: (Prop | null)[], i: number, dice: number, card = false): number {
  const f = field(i);
  const p = props[i];
  if (!p || p.owner < 0 || p.mortgaged) return 0;
  if (f.kind === "street") {
    if (p.houses > 0) return f.rent![p.houses]!;
    return ownsGroup(props, p.owner, f.group!) ? f.rent![0] * 2 : f.rent![0];
  }
  if (f.kind === "club") {
    const n = countOwned(props, p.owner, CLUBS);
    return CLUB_RENT[n]! * (card ? 2 : 1);
  }
  if (f.kind === "power") {
    const n = countOwned(props, p.owner, POWERS);
    return dice * (card ? 10 : POWER_FACTOR[n]!);
  }
  return 0;
}

/**
 * Wo darf `seat` bauen? Mit der Option „Nur bauen, wo du stehst“ nur auf dem Feld seiner
 * Figur (Rückgabe: Feldnummer), sonst überall (undefined).
 */
export function buildSite(s: { options: Options; seats: Seat[] }, seat: number): number | undefined {
  return s.options.buildOnSite ? s.seats[seat]?.pos : undefined;
}

/**
 * Warum `seat` auf Feld `i` (noch) nicht bauen darf – oder null. Ohne Geldprüfung.
 * `site` (aus buildSite): Feld, auf dem gebaut werden muss, oder undefined = überall.
 */
export function buildError(props: (Prop | null)[], seat: number, i: number, site?: number): string | null {
  const f = field(i);
  const p = props[i];
  if (f.kind !== "street" || !p) return "Hier kann man nicht bauen";
  if (p.owner !== seat) return "Das gehört dir nicht";
  if (site !== undefined && site !== i) return "Bauen geht nur auf der Straße, auf der du gerade stehst";
  const g = f.group!;
  if (!ownsGroup(props, seat, g)) return `Dir fehlt noch die komplette Farbgruppe ${GROUPS[g].name}`;
  if (GROUPS[g].fields.some((x) => props[x]!.mortgaged)) return "Erst alle Hypotheken der Gruppe auslösen";
  if (p.houses >= 5) return "Hier steht schon ein Hotel";
  const min = Math.min(...GROUPS[g].fields.map((x) => props[x]!.houses));
  if (p.houses > min) return "Gleichmäßig bauen: erst die anderen Straßen der Gruppe";
  if (p.houses === 4 ? hotelsLeft(props) <= 0 : housesLeft(props) <= 0) return "Die Bank hat keine Gebäude mehr";
  return null;
}

export function sellError(props: (Prop | null)[], seat: number, i: number): string | null {
  const f = field(i);
  const p = props[i];
  if (f.kind !== "street" || !p || p.owner !== seat) return "Das gehört dir nicht";
  if (p.houses === 0) return "Hier steht nichts";
  const max = Math.max(...GROUPS[f.group!].fields.map((x) => props[x]!.houses));
  if (p.houses < max) return "Gleichmäßig abreißen: erst die höher bebauten Straßen";
  if (p.houses === 5 && housesLeft(props) < 4) return "Die Bank hat keine 4 Häuser zum Tauschen";
  return null;
}

export function mortgageError(props: (Prop | null)[], seat: number, i: number): string | null {
  const f = field(i);
  const p = props[i];
  if (!p || p.owner !== seat) return "Das gehört dir nicht";
  if (p.mortgaged) return "Ist schon beliehen";
  if (f.kind === "street" && groupHasBuildings(props, f.group!)) return "Erst die Häuser der Gruppe verkaufen";
  return null;
}

/** Was ein Platz durch Verkaufen/Beleihen maximal flüssig machen kann (inkl. Bargeld). */
export function liquidValue(seat: Seat, props: (Prop | null)[]): number {
  let v = seat.cash;
  for (const i of BUYABLE) {
    const p = props[i]!;
    if (p.owner !== seat.id) continue;
    if (p.houses > 0) v += Math.floor((p.houses * (field(i).house ?? 0)) / 2);
    if (!p.mortgaged) v += mortgageValue(i);
  }
  return v;
}

/** Gesamtvermögen (für Rundenlimit / Rangliste) */
export function netWorth(seat: Seat, props: (Prop | null)[]): number {
  let v = seat.cash;
  for (const i of BUYABLE) {
    const p = props[i]!;
    if (p.owner !== seat.id) continue;
    v += p.mortgaged ? mortgageValue(i) : field(i).price ?? 0;
    v += p.houses * (field(i).house ?? 0);
  }
  return v;
}

/** Felder eines Platzes, nach Brett-Reihenfolge */
export function fieldsOf(props: (Prop | null)[], seat: number): number[] {
  return BUYABLE.filter((i) => props[i]?.owner === seat);
}

/** Darf dieses Feld gehandelt werden? (keine Häuser in der Gruppe) */
export function tradeable(props: (Prop | null)[], i: number): boolean {
  const f = field(i);
  return f.kind !== "street" || !groupHasBuildings(props, f.group!);
}

export const euro = (n: number) => `${n.toLocaleString("de-DE")} €`;
